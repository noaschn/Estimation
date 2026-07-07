/**
 * Moteur de pagination PDF — cœur logique, indépendant du DOM.
 *
 * Principe : le rapport est une suite ordonnée de blocs logiques insécables
 * (présentation, tarification, stratégie, projections, comparables, carte,
 * optimisations, galerie, score, pied). Le moteur connaît la hauteur réelle
 * de chaque bloc et la capacité d'une page A4, puis choisit les sauts de
 * page par optimisation globale (programmation dynamique) :
 *
 *   - un bloc qui ne tient pas passe ENTIER à la page suivante ;
 *   - le vide de chaque page est minimisé sur l'ensemble du document
 *     (pas de décision locale au hasard : l'optimum est global) ;
 *   - une page quasi vide coûte très cher → le moteur l'évite ;
 *   - le pied ne peut JAMAIS ouvrir une page : il est soudé au dernier bloc ;
 *   - la dernière page reçoit une cale calculée pour ancrer le pied
 *     exactement à la marge basse.
 *
 * Aucune règle CSS hasardeuse : le CSS ne fait qu'exécuter ces décisions.
 */

export const MM_TO_PX = 96 / 25.4          // définition CSS du pixel (96 dpi)
export const PAGE_HEIGHT_MM = 297           // A4 portrait
export const BOTTOM_MARGIN_MM = 12          // marge basse cible
export const BOTTOM_MARGIN_MIN_MM = 5       // marge basse minimale (compression maquettiste)
/** Hauteur exploitable cible d'une page de contenu, en px CSS */
export const PAGE_CAPACITY_PX = (PAGE_HEIGHT_MM - BOTTOM_MARGIN_MM) * MM_TO_PX
/** Capacité maximale : le moteur peut serrer la marge basse jusqu'à 5mm
 *  si cela évite de repousser un bloc et de laisser une page à moitié vide */
export const PAGE_CAPACITY_MAX_PX = (PAGE_HEIGHT_MM - BOTTOM_MARGIN_MIN_MM) * MM_TO_PX
/** D1 — Espacement élastique : l'écart entre deux blocs d'une même page
 *  peut être compressé jusqu'à 4mm par jonction si cela fait tenir un
 *  couplage (ex : tableau des comparables + carte de positionnement). */
export const GAP_ELASTIC_PX = 4 * MM_TO_PX
/** Tolérance d'arrondi de mesure (bruit sub-millimétrique) */
export const FIT_EPSILON_PX = 1 * MM_TO_PX

export interface PdfUnit {
  id: string
  /** Hauteur du bloc (bordures et padding inclus), px */
  height: number
  /** Espace naturel entre ce bloc et le précédent dans le flux, px */
  gapBefore: number
  /** Compensation ajoutée si ce bloc ouvre une page (0 = bloc autonome) */
  topComp: number
  /** false = ce bloc ne peut pas ouvrir une page (score, pied : ils sont
   *  soudés à la galerie sur la page de clôture) */
  canStartPage?: boolean
}

export interface PageLayout {
  ids: string[]
  /** Hauteur occupée, px */
  used: number
}

export interface PaginationResult {
  /** Blocs qui doivent ouvrir une nouvelle page */
  pageStartIds: string[]
  /** Blocs nécessitant la compensation de marge haute (sous-blocs) */
  topCompIds: string[]
  /** Justification verticale (px) par bloc ouvrant une page : sur les pages
   *  aérées, une part du vide est remontée au-dessus du contenu pour
   *  composer la page (équilibre visuel façon InDesign) */
  spreadPxById: Record<string, number>
  /** Cale (px) à insérer avant le pied pour l'ancrer à la marge basse */
  footerSpacerPx: number
  pages: PageLayout[]
}

/** Hauteur occupée si les unités i..j partagent une page. */
function usedHeight(units: PdfUnit[], i: number, j: number): number {
  let s = units[i].topComp + units[i].height
  for (let k = i + 1; k <= j; k++) s += units[k].gapBefore + units[k].height
  return s
}

/**
 * Coût d'une page non finale :
 *  - remplissage ≤ capacité cible : carré du vide relatif (pages équilibrées)
 *    + forte pénalité sous 30% (page quasi vide interdite) ;
 *  - au-delà : légère pénalité de compression (marge basse serrée et/ou
 *    espacement élastique) — serrer coûte bien moins cher que laisser une
 *    page à moitié vide.
 */
function pageCost(used: number, capacity: number, capacityMax: number): number {
  if (used > capacity) {
    return 0.02 + 0.02 * ((used - capacity) / (capacityMax - capacity))
  }
  const emptiness = (capacity - used) / capacity
  let cost = emptiness * emptiness
  if (used < 0.3 * capacity) cost += 4
  return cost
}

export function paginate(
  units: PdfUnit[],
  capacity: number = PAGE_CAPACITY_PX,
  capacityMax: number = PAGE_CAPACITY_MAX_PX,
): PaginationResult {
  const n = units.length
  if (n === 0) return { pageStartIds: [], topCompIds: [], spreadPxById: {}, footerSpacerPx: 0, pages: [] }

  const INVALID = Number.POSITIVE_INFINITY
  // best[i] : coût minimal pour paginer les unités i..n-1 (i ouvre une page)
  const best = new Array<number>(n + 1).fill(INVALID)
  const next = new Array<number>(n + 1).fill(-1)
  best[n] = 0

  for (let i = n - 1; i >= 0; i--) {
    // Score et pied ne peuvent pas ouvrir une page : soudés à la galerie
    if (units[i].canStartPage === false && i > 0) { best[i] = INVALID; continue }
    for (let j = i; j < n; j++) {
      // D1 : capacité effective = capacité max + espacement élastique
      // disponible (4mm par jonction entre blocs de la page)
      const elastic = GAP_ELASTIC_PX * (j - i)
      const u = usedHeight(units, i, j)
      const uEff = Math.min(u, u - Math.min(elastic, Math.max(0, u - capacityMax)))
      // Bloc unique plus haut qu'une page : page dédiée tolérée (le CSS
      // fragmentera proprement, en-têtes de tableau répétés) — mais on
      // n'ajoute rien d'autre sur cette page.
      if (uEff > capacityMax + FIT_EPSILON_PX && j > i) break
      const isLast = j === n - 1
      const tail = best[j + 1]
      if (tail === INVALID) continue
      const cost = (isLast ? 0 : pageCost(Math.min(uEff, capacityMax), capacity, capacityMax)) + tail
      if (cost < best[i]) { best[i] = cost; next[i] = j + 1 }
      if (uEff > capacityMax + FIT_EPSILON_PX) break
    }
    // Filet de sécurité : si aucune découpe valide, on autorise la page
    // malgré tout pour ne jamais échouer.
    if (best[i] === INVALID) {
      for (let j = i; j < n; j++) {
        const u = usedHeight(units, i, j)
        if (u - GAP_ELASTIC_PX * (j - i) > capacityMax && j > i) break
        if (best[j + 1] !== INVALID) { best[i] = 1000 + best[j + 1]; next[i] = j + 1; break }
      }
    }
  }

  // Reconstruction des pages
  const pages: PageLayout[] = []
  let i = 0
  while (i < n) {
    const j = (next[i] === -1 ? n : next[i]) - 1
    pages.push({ ids: units.slice(i, j + 1).map((u) => u.id), used: usedHeight(units, i, j) })
    i = j + 1
  }

  const pageStartIds = pages.slice(1).map((p) => p.ids[0])
  const topCompIds = pageStartIds.filter((id) => {
    const u = units.find((x) => x.id === id)
    return !!u && u.topComp > 0
  })

  // ── Composition des pages (décisions de maquettiste) ──────────────
  // spreadPxById : marge haute ajoutée (positive) ou compression
  // d'espacement (négative) par bloc.
  const spreadPxById: Record<string, number> = {}
  const MIN_LEFTOVER = 15 * MM_TO_PX
  for (let p = 0; p < pages.length - 1; p++) {
    const page = pages[p]
    const joints = page.ids.length - 1
    const overflow = page.used - capacityMax
    if (overflow > 0 && joints > 0) {
      // D1 — espacement élastique : compression répartie sur les jonctions
      const per = -Math.min(GAP_ELASTIC_PX, overflow / joints)
      for (let k = 1; k <= joints; k++) spreadPxById[page.ids[k]] = Math.round(per)
      page.used += per * joints
      continue
    }
    const leftover = capacity - page.used
    if (leftover < MIN_LEFTOVER) continue
    if (joints === 0) {
      // D3 — centrage optique d'un bloc seul (≈40% du vide au-dessus)
      spreadPxById[page.ids[0]] = Math.round(Math.min(leftover * 0.4, 35 * MM_TO_PX))
    } else {
      // D2 — justification verticale : le vide est redistribué en haut de
      // page ET entre les blocs (façon InDesign), jamais tout en bas
      spreadPxById[page.ids[0]] = Math.round(Math.min(leftover * 0.3, 20 * MM_TO_PX))
      const per = Math.min((leftover * 0.3) / joints, 12 * MM_TO_PX)
      for (let k = 1; k <= joints; k++) spreadPxById[page.ids[k]] = Math.round(per)
    }
  }

  // Cale du pied : la dernière page est complétée pour que le pied finisse
  // exactement à la marge basse (jamais de pied flottant).
  const last = pages[pages.length - 1]
  const footerSpacerPx = Math.max(0, Math.round(capacity - last.used))

  return { pageStartIds, topCompIds, spreadPxById, footerSpacerPx, pages }
}
