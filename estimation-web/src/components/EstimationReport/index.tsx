import { useEffect, useRef, useState } from 'react'
import type { EstimationResult, EstimationFormData } from '../../types/estimation'
import { Snowflake, CloudSun, Sun, Printer, AlertTriangle, FileDown, SlidersHorizontal, RotateCcw, X } from 'lucide-react'
import logoIconWhite from '../../assets/logo-icon-white.svg'
import Recommendations from '../Recommendations'
import ComparablesMap from '../ComparablesMap'
import { paginate } from '../../lib/paginate'
import type { PdfUnit } from '../../lib/paginate'

// Espace fine insécable (U+202F) → espace insécable classique : Playfair
// Display n'a pas le glyphe U+202F et affichait "17339" collé.
const fmt = (n: number) => n.toLocaleString('fr-FR').replace(/[  ]/g, ' ')

function SeasonCard({ label, icon, price, priceWE, nights, revenue, color, editable, nightsPot, onEdit }: {
  label: string; icon: React.ReactNode; price: number; priceWE?: number
  nights?: number; revenue?: number; color: string
  editable?: boolean; nightsPot?: number
  onEdit?: (field: 'price' | 'nights', value: number) => void
}) {
  const editInput = (value: number, field: 'price' | 'nights', max?: number) => (
    <input type="number" value={value || ''} min={0} max={max}
      onChange={e => onEdit?.(field, Math.max(0, Math.min(max ?? 99999, Number(e.target.value) || 0)))}
      style={{
        width: '90px', background: 'transparent', color: 'white',
        border: 'none', borderBottom: '1px solid rgba(255,255,255,0.4)',
        fontSize: '24px', fontFamily: "'Playfair Display', serif",
        outline: 'none', padding: '0 0 2px',
      }} />
  )
  return (
    <div className={`${color} text-white flex flex-col gap-3`} style={{ padding: '28px 24px' }}>
      <span style={{ fontSize: '9px', letterSpacing: '0.3em', textTransform: 'uppercase', opacity: 0.55, display: 'flex', alignItems: 'center', gap: '6px' }}>
        {icon} {label}
      </span>
      <div>
        {editable
          ? <div style={{ display: 'flex', alignItems: 'baseline', gap: '4px' }}>{editInput(price, 'price')}<span style={{ fontSize: '14px', opacity: 0.6 }}>€</span></div>
          : <p className="font-playfair" style={{ fontSize: '28px', margin: 0 }}>{price} €</p>}
        <p style={{ fontSize: '10px', opacity: 0.45, marginTop: '2px' }}>prix moyen / nuit</p>
      </div>
      {priceWE ? (
        <p style={{ fontSize: '11px', opacity: 0.65 }}>Week-end : {priceWE} €</p>
      ) : null}
      {nights !== undefined && revenue !== undefined ? (
        <div style={{ borderTop: '1px solid rgba(255,255,255,0.15)', paddingTop: '12px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', fontSize: '11px' }}>
          {editable
            ? <span style={{ opacity: 0.75, display: 'flex', alignItems: 'center', gap: '5px' }}>
                <input type="number" value={nights || ''} min={0} max={nightsPot}
                  onChange={e => onEdit?.('nights', Math.max(0, Math.min(nightsPot ?? 150, Number(e.target.value) || 0)))}
                  style={{ width: '48px', background: 'transparent', color: 'white', border: 'none', borderBottom: '1px solid rgba(255,255,255,0.4)', fontSize: '13px', outline: 'none', textAlign: 'right' }} />
                nuits{nightsPot ? ` / ${nightsPot}` : ''}
              </span>
            : <span style={{ opacity: 0.55 }}>{nights} nuits estimées</span>}
          <span style={{ fontWeight: 600 }}>{fmt(revenue)} €</span>
        </div>
      ) : null}
    </div>
  )
}

export default function EstimationReport({
  result, formData, onBack, onPitch, onSimulate,
}: {
  result: EstimationResult
  formData: EstimationFormData
  onBack: () => void
  onPitch?: () => void
  onSimulate?: () => void
}) {
  const reportRef = useRef<HTMLDivElement>(null)
  const { projection, propertyType, score } = result
  const { current, optimized } = projection
  const coverPhoto = formData.photos?.[0] ?? null
  const hasAirdna = projection.dataSource === 'airdna+engine'

  // ── Mode "Ajuster les chiffres" : édition manuelle prix/nuits par saison ──
  const NIGHTS_POT: Record<string, number> = { basse: 150, moyenne: 120, haute: 90 }
  const [adjustMode, setAdjustMode] = useState(false)
  const [overrides, setOverrides] = useState<Record<string, { price?: number; nights?: number }>>({})
  const [pdfHint, setPdfHint] = useState(false)
  const footSpacerRef = useRef<HTMLDivElement>(null)

  // ── MOTEUR DE PAGINATION PDF ─────────────────────────────────────
  // 1. mesure la hauteur réelle de chaque bloc logique [data-pdf-block]
  // 2. calcule le plan de pages optimal (lib/paginate — aucun hasard CSS)
  // 3. applique : sauts de page, marge haute des sous-blocs, cale du pied.
  // Recalcule quand un bloc change (carte, reco IA, mode ajustement) et
  // juste avant chaque impression.
  useEffect(() => {
    const root = reportRef.current
    if (!root) return
    let raf = 0
    // Blocs interdits d'ouverture de page : la page de clôture est toujours
    // galerie → score → espace flexible → pied ancré en bas.
    const NO_PAGE_START = new Set(['score', 'pied'])
    const run = () => {
      const els = Array.from(root.querySelectorAll<HTMLElement>('[data-pdf-block]'))
      if (els.length === 0) return
      const units: PdfUnit[] = []
      let prevBottom: number | null = null
      for (const el of els) {
        const r = el.getBoundingClientRect()
        const id = el.dataset.pdfBlock as string
        units.push({
          id,
          height: r.height,
          gapBefore: prevBottom === null ? 0 : Math.max(0, r.top - prevBottom),
          topComp: 0,
          canStartPage: !NO_PAGE_START.has(id),
        })
        prevBottom = r.bottom
      }
      const plan = paginate(units)
      for (const el of els) {
        const id = el.dataset.pdfBlock as string
        el.classList.toggle('pdf-page-start', plan.pageStartIds.includes(id))
        // Justification verticale calculée (équilibre des pages aérées)
        el.style.setProperty('--pdf-mt', `${plan.spreadPxById[id] ?? 0}px`)
      }
      if (footSpacerRef.current) footSpacerRef.current.style.height = `${plan.footerSpacerPx}px`
    }
    const schedule = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(run) }
    // Première mesure : après chargement complet des polices et des images
    const imgs = Array.from(root.querySelectorAll('img'))
    Promise.allSettled([
      (document.fonts?.ready ?? Promise.resolve()) as Promise<unknown>,
      ...imgs.map((img) => img.complete
        ? Promise.resolve()
        : new Promise((res) => { img.addEventListener('load', res, { once: true }); img.addEventListener('error', res, { once: true }) })),
    ]).then(schedule)
    const ro = new ResizeObserver(schedule)
    root.querySelectorAll<HTMLElement>('[data-pdf-block]').forEach((el) => ro.observe(el))
    window.addEventListener('beforeprint', run)
    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener('beforeprint', run)
    }
  })

  const baseSeasons = current.seasons ?? []
  const seasons = baseSeasons.map(s => {
    const o = overrides[s.label] ?? {}
    const price = o.price ?? s.price
    const nights = o.nights ?? s.nights
    const weRatio = s.price > 0 ? s.priceWE / s.price : 1.25
    const priceWE = Math.round(price * weRatio)
    const mixed = Math.round(price * 0.70 + priceWE * 0.30)
    return { ...s, price, priceWE, nights, revenue: mixed * nights }
  })
  const hasOverrides = Object.values(overrides).some(o => o.price !== undefined || o.nights !== undefined)
  const origSum = baseSeasons.reduce((t, s) => t + s.revenue, 0)
  const adjSum  = seasons.reduce((t, s) => t + s.revenue, 0)
  // Le revenu affiché (blendé AirDNA/marché) est mis à l'échelle du même facteur
  const factor = hasOverrides && origSum > 0 ? adjSum / origSum : 1
  const revenue    = Math.round(current.revenue * factor)
  const optRevenue = Math.round(optimized.revenue * factor)
  const totalNights = seasons.reduce((t, s) => t + s.nights, 0)
  const avgPrice  = hasOverrides && totalNights > 0 ? Math.round(revenue / totalNights) : current.averagePrice
  const peakPrice = seasons.find(s => s.label === 'haute')?.price ?? current.peakPrice
  const occupancy = hasOverrides ? totalNights / 360 : current.occupancy
  const priceFactor  = current.peakPrice > 0 ? peakPrice / current.peakPrice : 1
  const optPeakPrice = Math.round(optimized.peakPrice * priceFactor)
  const optAvgPrice  = Math.round(optimized.averagePrice * priceFactor)
  const uplift = revenue > 0 ? Math.round((optRevenue / revenue - 1) * 100) : 0

  function setOverride(label: string, field: 'price' | 'nights', value: number) {
    setOverrides(p => ({ ...p, [label]: { ...p[label], [field]: value } }))
  }

  function handlePrint() {
    window.print()
  }

  function handlePdf() {
    setPdfHint(true)
    setTimeout(() => window.print(), 120)
  }
  const labelMap: Record<string, string> = { basse: 'Basse saison', moyenne: 'Moyenne saison', haute: 'Haute saison' }
  const iconMap: Record<string, React.ReactNode> = {
    basse: <Snowflake size={11} strokeWidth={1.5} />,
    moyenne: <CloudSun size={11} strokeWidth={1.5} />,
    haute: <Sun size={11} strokeWidth={1.5} />,
  }
  const colorMap: Record<string, string> = { basse: 'bg-[#2A2A2A]', moyenne: 'bg-[#1A1A1A]', haute: 'bg-[#0A0A0A]' }
  const comparables = projection.comparables ?? formData.airdna?.comparables ?? []

  const date = new Date().toLocaleDateString('fr-FR', { year: 'numeric', month: 'long', day: 'numeric' })

  return (
    <div className="report-outer" style={{ minHeight: '100vh', background: '#F5F5F0' }}>

      {/* ── Barre actions (masquée à l'impression) ── */}
      <div className="no-print" style={{
        position: 'sticky', top: 0, zIndex: 50,
        background: 'white', borderBottom: '1px solid #E8E8E8',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '12px 32px', boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
      }}>
        <button onClick={onBack} style={{ fontSize: '13px', color: '#666', background: 'none', border: 'none', cursor: 'pointer' }}>
          ← Nouvelle estimation
        </button>
        <div style={{ display: 'flex', alignItems: 'center', gap: '10px', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
          <span style={{ fontSize: '12px', color: '#999' }}>{formData.city} · {formData.name}</span>
          {onSimulate && (
            <button onClick={onSimulate} style={{ fontSize: '12px', color: '#0A0A0A', background: 'none', border: '1px solid #DDD', padding: '9px 14px', cursor: 'pointer' }}>
              Simulateur
            </button>
          )}
          {onPitch && (
            <button onClick={onPitch} style={{ fontSize: '12px', color: '#0A0A0A', background: 'none', border: '1px solid #DDD', padding: '9px 14px', cursor: 'pointer' }}>
              Pitch 1 page
            </button>
          )}
          <button onClick={() => setAdjustMode(m => !m)} style={{
            fontSize: '12px', padding: '9px 14px', cursor: 'pointer',
            display: 'flex', alignItems: 'center', gap: '6px',
            background: adjustMode ? '#0A0A0A' : 'none',
            color: adjustMode ? 'white' : '#0A0A0A',
            border: adjustMode ? '1px solid #0A0A0A' : '1px solid #DDD',
          }}>
            <SlidersHorizontal size={12} strokeWidth={1.5} />
            {adjustMode ? 'Terminer l\'ajustement' : 'Ajuster les chiffres'}
          </button>
          {hasOverrides && (
            <button onClick={() => setOverrides({})} title="Revenir aux chiffres calculés" style={{
              fontSize: '12px', color: '#888', background: 'none', border: 'none',
              padding: '9px 4px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px',
            }}>
              <RotateCcw size={12} /> Réinitialiser
            </button>
          )}
          <button onClick={handlePrint} style={{
            fontSize: '12px', color: '#0A0A0A', background: 'none', border: '1px solid #0A0A0A',
            padding: '9px 16px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '7px',
          }}>
            <Printer size={13} strokeWidth={1.5} /> Imprimer
          </button>
          <button onClick={handlePdf} style={{
            background: '#0A0A0A', color: 'white', border: 'none',
            padding: '10px 18px', fontSize: '12px', cursor: 'pointer',
            letterSpacing: '0.05em', display: 'flex', alignItems: 'center', gap: '7px',
          }}>
            <FileDown size={13} strokeWidth={1.5} /> Télécharger en PDF
          </button>
        </div>
      </div>

      {/* Aide PDF (écran uniquement) */}
      {pdfHint && (
        <div className="no-print" style={{
          maxWidth: '860px', margin: '12px auto 0',
          background: '#0A0A0A', color: 'white', padding: '12px 20px',
          display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: '16px',
        }}>
          <p style={{ fontSize: '12px', margin: 0, lineHeight: 1.5 }}>
            Dans la fenêtre qui s'ouvre : <strong>Destination → « Enregistrer au format PDF »</strong>,
            marges « Aucune », et cochez « Graphiques d'arrière-plan » dans Plus de paramètres.
          </p>
          <button onClick={() => setPdfHint(false)} aria-label="Fermer" style={{ background: 'none', border: 'none', color: 'white', cursor: 'pointer', flexShrink: 0 }}>
            <X size={14} />
          </button>
        </div>
      )}

      {/* Bandeau mode ajustement (écran uniquement) */}
      {adjustMode && (
        <div className="no-print" style={{
          maxWidth: '860px', margin: '12px auto 0',
          border: '1px solid #0A0A0A', background: '#F9F9F7', padding: '12px 20px',
        }}>
          <p style={{ fontSize: '12px', margin: 0, color: '#0A0A0A', lineHeight: 1.5 }}>
            <strong>Mode ajustement.</strong> Modifiez les prix et les nuits directement dans les cartes saisons ci-dessous —
            tout le rapport se recalcule (revenu annuel, potentiel optimisé, stratégie de lancement).
            Vos ajustements n'apparaissent pas comme tels à l'impression.
          </p>
        </div>
      )}

      {/* ── Alerte "hors marché" (écran uniquement, jamais imprimée) ── */}
      {projection.deviationPercent !== undefined && (
        <div className="no-print" style={{
          maxWidth: '860px', margin: '16px auto 0',
          border: '1px solid #0A0A0A', background: '#F9F9F7',
          padding: '14px 24px', display: 'flex', alignItems: 'center', gap: '12px',
        }}>
          <AlertTriangle size={16} strokeWidth={1.5} style={{ flexShrink: 0 }} />
          <p style={{ fontSize: '12px', color: '#0A0A0A', margin: 0, lineHeight: 1.5 }}>
            <strong>Écart de {projection.deviationPercent}% entre le moteur et les données marché.</strong>{' '}
            Les chiffres affichés sont déjà pondérés, mais validez-les avant de remettre ce rapport au propriétaire.
          </p>
        </div>
      )}

      {/* ══ RAPPORT A4 ════════════════════════════════════════════════ */}
      {/* Largeur = exactement une page A4 (210mm) : l'écran EST le PDF,
          les hauteurs mesurées par le moteur de pagination sont exactes. */}
      <div ref={reportRef} className="report-wrapper" style={{ width: '210mm', maxWidth: '100%', margin: '0 auto' }}>

        {/* ── PAGE 1 : COUVERTURE ── */}
        <div className="report-cover bg-[#0A0A0A] text-white" style={{ position: 'relative', overflow: 'hidden', minHeight: '520px' }}>
          {/* Motif géométrique */}
          <div style={{
            position: 'absolute', inset: 0, opacity: 0.03,
            backgroundImage: 'repeating-linear-gradient(45deg,#fff 0,#fff 1px,transparent 0,transparent 50%)',
            backgroundSize: '30px 30px',
          }} />

          <div className="cover-head" style={{ position: 'relative', zIndex: 1, padding: '56px 56px 0' }}>
            {/* Logo / marque */}
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
              <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
                <img src={logoIconWhite} alt="" style={{ height: '52px', width: 'auto', opacity: 0.95 }} />
                <div>
                  <p style={{ fontSize: '11px', letterSpacing: '0.4em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.75)', margin: 0 }}>
                    Azurkeys Properties
                  </p>
                  <p className="font-cormorant" style={{ fontSize: '13px', color: 'rgba(255,255,255,0.4)', margin: '3px 0 0', fontStyle: 'italic' }}>
                    Conciergerie premium · Côte d'Azur
                  </p>
                </div>
              </div>
              <p style={{ fontSize: '10px', color: 'rgba(255,255,255,0.25)', letterSpacing: '0.1em' }}>{date}</p>
            </div>
          </div>

          {/* Titre + photo — centré verticalement à l'impression */}
          <div className="cover-main" style={{ position: 'relative', zIndex: 1, padding: '40px 56px 0' }}>
            <div style={{ display: 'flex', gap: '48px', alignItems: 'flex-start' }}>
              <div style={{ flex: 1 }}>
                <p style={{ fontSize: '9px', letterSpacing: '0.35em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.3)', marginBottom: '12px' }}>
                  Estimation locative exclusive
                </p>
                <h1 className="font-playfair" style={{ fontSize: '44px', lineHeight: 1.1, margin: '0 0 12px' }}>
                  {formData.property_kind === 'Partie de villa' ? 'Partie de villa' : propertyType}
                </h1>
                <p className="font-playfair" style={{ fontSize: '22px', color: 'rgba(255,255,255,0.55)', margin: '0 0 6px' }}>
                  {formData.surface} m² · {formData.capacity} voyageurs · {formData.bedrooms} ch.
                </p>
                <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.6)', fontStyle: 'italic', margin: 0 }}>
                  {formData.neighborhood ? `${formData.neighborhood} · ` : ''}{formData.city}
                  {formData.address ? ` · ${formData.address}` : ''}
                </p>

                {/* KPIs */}
                <div style={{ display: 'flex', gap: 0, marginTop: '40px', paddingTop: '32px', borderTop: '1px solid rgba(255,255,255,0.12)' }}>
                  {[
                    { v: `${fmt(revenue)} €`, l: 'Revenu estimé / an' },
                    { v: `${fmt(optRevenue)} €`, l: 'Potentiel optimisé' },
                    { v: `${peakPrice} €`, l: 'Prix haute saison / nuit' },
                  ].map((k, i) => (
                    <div key={i} style={{ flex: 1, paddingLeft: i > 0 ? '24px' : 0, borderLeft: i > 0 ? '1px solid rgba(255,255,255,0.1)' : 'none', marginLeft: i > 0 ? '24px' : 0 }}>
                      <p className="font-playfair" style={{ fontSize: '26px', margin: '0 0 4px' }}>{k.v}</p>
                      <p style={{ fontSize: '8px', letterSpacing: '0.2em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.35)', margin: 0 }}>{k.l}</p>
                    </div>
                  ))}
                </div>
              </div>

              {/* Photo de couverture */}
              {coverPhoto && (
                <div style={{
                  width: '220px', height: '280px', flexShrink: 0, overflow: 'hidden',
                  clipPath: 'polygon(0 0,100% 0,100% 82%,82% 100%,0 100%)',
                }}>
                  <img src={coverPhoto} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover', opacity: 0.88 }} />
                </div>
              )}
            </div>
          </div>

          {/* Pied couverture */}
          <div className="cover-foot" style={{
            position: 'relative', zIndex: 1,
            padding: '16px 56px', marginTop: '32px',
            borderTop: '1px solid rgba(255,255,255,0.1)',
            display: 'flex', justifyContent: 'space-between',
          }}>
            <p style={{ fontSize: '9px', letterSpacing: '0.15em', color: 'rgba(255,255,255,0.25)', margin: 0 }}>
              Score d'optimisation : {score}/100
            </p>
            <p style={{ fontSize: '9px', letterSpacing: '0.15em', color: 'rgba(255,255,255,0.25)', margin: 0 }}>
              Document confidentiel · Usage propriétaire
            </p>
          </div>
        </div>

        {/* ── CORPS DU RAPPORT (pages de contenu : marges d'impression dédiées) ── */}
        <div className="report-body">

        {/* ── SECTION : AZURKEYS PRÉSENTATION ── */}
        <div data-pdf-block="presentation" className="report-section" style={{ padding: '48px 56px 0', background: '#F5F5F0' }}>
          <div style={{ display: 'flex', gap: '48px', alignItems: 'flex-start' }}>
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: '9px', letterSpacing: '0.3em', textTransform: 'uppercase', color: '#AAA', marginBottom: '8px' }}>
                Qui sommes-nous
              </p>
              <h2 className="font-playfair" style={{ fontSize: '26px', color: '#0A0A0A', margin: '0 0 16px' }}>
                Azurkeys Properties
              </h2>
              <p style={{ fontSize: '13px', lineHeight: 1.75, color: '#444', margin: 0 }}>
                Azurkeys Properties est une conciergerie premium spécialisée dans la location courte durée sur la Côte d'Azur.
                Nous accompagnons les propriétaires de Saint-Raphaël à Nice en prenant en charge l'intégralité de la gestion
                de leur bien — de la création des annonces à la remise des clés, en passant par la tarification dynamique,
                l'accueil des voyageurs et l'entretien du logement.
              </p>
              <p style={{ fontSize: '13px', lineHeight: 1.75, color: '#444', margin: '12px 0 0' }}>
                Notre approche repose sur une tarification calibrée aux données réelles du marché, un réseau de prestataires
                sélectionnés et un suivi personnalisé pour maximiser vos revenus sans compromis sur la qualité.
              </p>
            </div>
            <div style={{ width: '200px', flexShrink: 0 }}>
              <div style={{ background: '#0A0A0A', color: 'white', padding: '24px 20px' }}>
                {[
                  ['Gestion complète', '100%'],
                  ['Annonces optimisées', 'Airbnb + Booking'],
                  ['Tarification dynamique', 'Quotidienne'],
                  ['Accueil voyageurs', '7j/7'],
                  ['Reversement propriétaire', 'Mensuel'],
                ].map(([l, v]) => (
                  <div key={l} style={{ borderBottom: '1px solid rgba(255,255,255,0.1)', paddingBottom: '10px', marginBottom: '10px' }}>
                    <p style={{ fontSize: '9px', color: 'rgba(255,255,255,0.4)', letterSpacing: '0.1em', textTransform: 'uppercase', margin: '0 0 2px' }}>{l}</p>
                    <p style={{ fontSize: '12px', fontWeight: 600, margin: 0 }}>{v}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* ── SECTION : TARIFICATION SAISONNIÈRE ── */}
        <div data-pdf-block="tarification" className="report-section avoid-break" style={{ padding: '48px 56px 0' }}>
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', marginBottom: '24px' }}>
            <h2 className="font-playfair" style={{ fontSize: '26px', color: '#0A0A0A', margin: 0 }}>Tarification saisonnière</h2>
            <span style={{ fontSize: '11px', color: '#AAA' }}>estimée · Côte d'Azur 2025-2026</span>
          </div>
          <div className="avoid-break" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
            {seasons.map(s => (
              <SeasonCard key={s.label}
                label={labelMap[s.label] ?? s.label}
                icon={iconMap[s.label] ?? ''}
                price={s.price}
                priceWE={s.priceWE}
                nights={s.nights}
                revenue={s.revenue}
                color={colorMap[s.label] ?? 'bg-[#333]'}
                editable={adjustMode}
                nightsPot={NIGHTS_POT[s.label]}
                onEdit={(field, value) => setOverride(s.label, field, value)}
              />
            ))}
          </div>
        </div>

        {/* ── SECTION : STRATÉGIE DE LANCEMENT ── */}
        <div data-pdf-block="strategie" className="report-section" style={{ padding: '48px 56px 0' }}>
          <div className="avoid-break">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', marginBottom: '16px' }}>
            <h2 className="font-playfair" style={{ fontSize: '26px', color: '#0A0A0A', margin: 0 }}>Stratégie de lancement</h2>
            <span style={{ fontSize: '11px', color: '#AAA' }}>pourquoi démarrer sous le prix cible</span>
          </div>
          <p style={{ fontSize: '13px', lineHeight: 1.75, color: '#444', margin: '0 0 20px', maxWidth: '640px' }}>
            Une annonce sans commentaires ne convertit pas, quel que soit le bien. Les algorithmes d'Airbnb
            et de Booking favorisent les annonces qui réservent vite : chaque réservation précoce génère un avis,
            chaque avis améliore le classement, et un meilleur classement amène plus de réservations. Nous démarrons
            donc volontairement <strong>20&nbsp;% sous le prix cible</strong> pour déclencher ce cercle vertueux,
            puis remontons les tarifs par paliers à mesure que les avis s'accumulent.
          </p>
          </div>
          <div className="avoid-break" style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '12px' }}>
            {[
              {
                phase: 'Phase 1 · Lancement', period: 'Mois 1 à 2', delta: '−20 %',
                price: Math.round(peakPrice * 0.80),
                goal: 'Déclencher les 5 à 8 premières réservations et récolter les premiers avis 5 étoiles.',
              },
              {
                phase: 'Phase 2 · Montée', period: 'Mois 3 à 4', delta: '−10 %',
                price: Math.round(peakPrice * 0.90),
                goal: 'Dépasser 10 avis, consolider le classement dans les recherches de la zone.',
              },
              {
                phase: 'Phase 3 · Prix cible', period: 'Mois 5 et suivants', delta: 'Plein tarif',
                price: peakPrice,
                goal: 'Annonce établie : les tarifs pleins présentés dans ce rapport s\'appliquent.',
              },
            ].map((p, i) => (
              <div key={p.phase} style={{
                border: '1px solid #E0E0E0', padding: '22px 20px',
                background: i === 2 ? '#0A0A0A' : 'white',
                color: i === 2 ? 'white' : '#0A0A0A',
              }}>
                <p style={{ fontSize: '9px', letterSpacing: '0.2em', textTransform: 'uppercase', opacity: 0.5, margin: '0 0 2px' }}>{p.phase}</p>
                <p style={{ fontSize: '10px', opacity: 0.45, margin: '0 0 12px' }}>{p.period}</p>
                <div style={{ display: 'flex', alignItems: 'baseline', gap: '8px' }}>
                  <p className="font-playfair" style={{ fontSize: '26px', margin: 0 }}>{p.price} €</p>
                  <span style={{ fontSize: '11px', opacity: 0.55 }}>{p.delta}</span>
                </div>
                <p style={{ fontSize: '10px', opacity: 0.45, margin: '2px 0 12px' }}>haute saison / nuit</p>
                <p style={{ fontSize: '11px', lineHeight: 1.6, opacity: 0.75, margin: 0, borderTop: i === 2 ? '1px solid rgba(255,255,255,0.15)' : '1px solid #F0F0F0', paddingTop: '10px' }}>
                  {p.goal}
                </p>
              </div>
            ))}
          </div>
        </div>

        {/* ── SECTION : PROJECTIONS ── */}
        <div data-pdf-block="projections" className="report-section" style={{ padding: '48px 56px 0' }}>
          <div className="avoid-break">
          <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', marginBottom: '24px' }}>
            <h2 className="font-playfair" style={{ fontSize: '26px', color: '#0A0A0A', margin: 0 }}>Projections de revenus</h2>
            {/* Badge AirDNA uniquement si données réelles disponibles */}
            {hasAirdna && (
              <span style={{
                fontSize: '9px', letterSpacing: '0.15em', textTransform: 'uppercase',
                background: '#0A0A0A', color: 'white', padding: '2px 8px',
              }}>
                Calibré AirDNA
              </span>
            )}
          </div>

          <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px', marginBottom: '12px' }}>
            {/* Actuelle */}
            <div style={{ border: '1px solid #E0E0E0', padding: '32px' }}>
              <p style={{ fontSize: '9px', letterSpacing: '0.25em', textTransform: 'uppercase', color: '#AAA', marginBottom: '16px' }}>
                Estimation actuelle
              </p>
              <p className="font-playfair" style={{ fontSize: '36px', color: '#0A0A0A', margin: '0 0 4px' }}>
                {fmt(revenue)} €
              </p>
              <p style={{ fontSize: '11px', color: '#888', marginBottom: '24px' }}>revenus annuels bruts estimés</p>
              <div style={{ borderTop: '1px solid #F0F0F0', paddingTop: '16px' }}>
                {[
                  ["Taux d'occupation moyen", `${Math.round(occupancy * 100)}%`],
                  ["Prix moyen / nuit", `${avgPrice} €`],
                  ["Prix haute saison", `${peakPrice} €`],
                ].map(([l, v]) => (
                  <div key={l} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: '#666', marginBottom: '8px' }}>
                    <span>{l}</span><span style={{ fontWeight: 600, color: '#333' }}>{v}</span>
                  </div>
                ))}
              </div>
            </div>

            {/* Optimisée */}
            <div style={{ background: '#0A0A0A', color: 'white', padding: '32px', position: 'relative', overflow: 'hidden' }}>
              <div style={{
                position: 'absolute', top: '16px', right: '16px',
                background: 'white', color: '#0A0A0A', fontSize: '12px', fontWeight: 700,
                padding: '4px 10px',
              }}>+{uplift}%</div>
              <p style={{ fontSize: '9px', letterSpacing: '0.25em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.4)', marginBottom: '16px' }}>
                Potentiel optimisé
              </p>
              <p className="font-playfair" style={{ fontSize: '36px', margin: '0 0 4px' }}>
                {fmt(optRevenue)} €
              </p>
              <p style={{ fontSize: '11px', color: 'rgba(255,255,255,0.45)', marginBottom: '24px' }}>avec accompagnement Azurkeys</p>
              <div style={{ borderTop: '1px solid rgba(255,255,255,0.1)', paddingTop: '16px' }}>
                {[
                  ["Taux d'occupation cible", `${Math.round(optimized.occupancy * 100)}%`],
                  ["Prix moyen optimisé", `${optAvgPrice} €`],
                  ["Prix haute saison", `${optPeakPrice} €`],
                ].map(([l, v]) => (
                  <div key={l} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '12px', color: 'rgba(255,255,255,0.6)', marginBottom: '8px' }}>
                    <span>{l}</span><span style={{ fontWeight: 600, color: 'white' }}>{v}</span>
                  </div>
                ))}
              </div>
            </div>
          </div>
          </div>

          {/* Fourchettes marché */}
          {current.percentiles && (
            <div className="avoid-break">
            <div style={{ background: '#F9F9F7', border: '1px solid #E8E8E8', padding: '24px 32px' }}>
              <p style={{ fontSize: '9px', letterSpacing: '0.25em', textTransform: 'uppercase', color: '#888', marginBottom: '20px' }}>
                Fourchettes de marché · biens similaires dans la zone
              </p>
              <div style={{ display: 'flex', gap: '0' }}>
                {Object.entries(current.percentiles).map(([k, v], i) => (
                  <div key={k} style={{
                    flex: 1, textAlign: 'center',
                    borderLeft: i > 0 ? '1px solid #E8E8E8' : 'none',
                  }}>
                    <p className="font-playfair" style={{ fontSize: '22px', color: '#0A0A0A', margin: '0 0 4px' }}>{fmt(v)} €</p>
                    <p style={{ fontSize: '9px', letterSpacing: '0.15em', textTransform: 'uppercase', color: '#AAA', margin: 0 }}>{k}</p>
                  </div>
                ))}
              </div>
            </div>
            </div>
          )}
        </div>

        {/* ── SECTION : COMPARABLES AIRDNA (si disponibles) ── */}
        {comparables.length > 0 && (
          <div data-pdf-block="comparables" className="report-section" style={{ padding: '48px 56px 0' }}>
            {/* Titre + tableau groupés : jamais de titre orphelin en bas de page */}
            <div className="avoid-break">
            <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', marginBottom: '20px' }}>
              <h2 className="font-playfair" style={{ fontSize: '26px', color: '#0A0A0A', margin: 0 }}>Biens comparables</h2>
              <span style={{ fontSize: '11px', color: '#AAA' }}>source AirDNA · {comparables.length} biens</span>
            </div>
            {/* Vrai <table> : l'en-tête se répète automatiquement à chaque page imprimée */}
            <table style={{ width: '100%', borderCollapse: 'collapse', border: '1px solid #E0E0E0' }}>
              <thead>
                <tr style={{ background: '#0A0A0A', color: 'white' }}>
                  {['Bien', 'ADR', 'Occ.', 'Revenus'].map((h, i) => (
                    <th key={h} style={{
                      padding: '10px 20px', fontSize: '9px', letterSpacing: '0.2em',
                      textTransform: 'uppercase', fontWeight: 400,
                      textAlign: i === 0 ? 'left' : 'right',
                      width: i === 0 ? '46%' : '18%',
                    }}>{h}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {comparables.map((c, i) => (
                  <tr key={i} style={{
                    borderBottom: i < comparables.length - 1 ? '1px solid #F0F0F0' : 'none',
                    background: i % 2 ? '#FAFAF8' : 'white',
                  }}>
                    <td style={{ padding: '10px 20px', fontSize: '12px', color: '#333', maxWidth: 0, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                      {c.name || `Comparable ${i + 1}`}
                    </td>
                    <td style={{ padding: '10px 20px', fontSize: '12px', textAlign: 'right', fontWeight: 600, color: '#0A0A0A' }}>{c.adr} €</td>
                    <td style={{ padding: '10px 20px', fontSize: '12px', textAlign: 'right', color: '#555' }}>{c.occ}%</td>
                    <td style={{ padding: '10px 20px', fontSize: '12px', textAlign: 'right', color: '#555' }}>{c.revenue ? `${fmt(c.revenue)} €` : '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </div>
        )}

        {/* ── SECTION : CARTE COMPARABLES (feature E) ── */}
        {comparables.length > 0 && typeof formData.lat === 'number' && typeof formData.lng === 'number' && (
          <div data-pdf-block="carte">
            <ComparablesMap
              lat={formData.lat}
              lng={formData.lng}
              comparables={comparables}
              propertyLabel={`${propertyType} · ${formData.city}`}
            />
          </div>
        )}

        {/* ── SECTION : PLAN D'ACTION IA (feature F) ── */}
        <div data-pdf-block="optimisations">
          <Recommendations formData={formData} result={result} />
        </div>

        {/* ── SECTION : GALERIE PHOTOS ── */}
        {formData.photos && formData.photos.length > 1 && (
          <div data-pdf-block="galerie" className="report-section" style={{ padding: '48px 56px 0' }}>
            <div className="avoid-break">
            <h2 className="font-playfair" style={{ fontSize: '26px', color: '#0A0A0A', margin: '0 0 20px' }}>Galerie du bien</h2>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: '8px' }}>
              {formData.photos.slice(1, 7).map((src, i) => (
                <div key={i} style={{ aspectRatio: '16/9', overflow: 'hidden', background: '#EEE' }}>
                  <img src={src} alt="" style={{ width: '100%', height: '100%', objectFit: 'cover' }} />
                </div>
              ))}
            </div>
            </div>
          </div>
        )}

        {/* ── SECTION : SCORE + GAIN ── */}
        <div data-pdf-block="score" className="report-section" style={{ padding: '48px 56px 0' }}>
          <div className="avoid-break">
          <div style={{ background: '#0A0A0A', color: 'white', padding: '40px 48px' }}>
            <div style={{ display: 'flex', alignItems: 'flex-start', justifyContent: 'space-between' }}>
              <div>
                <p style={{ fontSize: '9px', letterSpacing: '0.3em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.35)', marginBottom: '8px' }}>
                  Score d'optimisation du bien
                </p>
                <p className="font-playfair" style={{ fontSize: '56px', margin: '0 0 8px', lineHeight: 1 }}>
                  {score}<span style={{ fontSize: '22px', color: 'rgba(255,255,255,0.35)' }}>/100</span>
                </p>
                <p style={{ fontSize: '13px', color: 'rgba(255,255,255,0.55)', margin: 0 }}>
                  {score >= 80
                    ? 'Excellent potentiel · Optimisation mineure requise'
                    : score >= 60
                    ? "Bon potentiel · Axes d'amélioration identifiés"
                    : 'Potentiel significatif · Optimisation recommandée'}
                </p>
              </div>
              <div style={{ textAlign: 'right' }}>
                <p style={{ fontSize: '9px', letterSpacing: '0.2em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.3)', marginBottom: '8px' }}>
                  Gain potentiel annuel
                </p>
                <p className="font-playfair" style={{ fontSize: '32px', margin: 0 }}>
                  +{fmt(optRevenue - revenue)} €
                </p>
              </div>
            </div>
            {/* Barre score */}
            <div style={{ marginTop: '32px', height: '1px', background: 'rgba(255,255,255,0.1)' }}>
              <div style={{ height: '1px', background: 'white', width: `${score}%` }} />
            </div>
          </div>
          </div>
        </div>

        {/* ── PIED DE RAPPORT ── */}
        {/* Cale calculée par le moteur : ancre le pied à la marge basse */}
        <div ref={footSpacerRef} className="print-spacer" aria-hidden="true" />
        <div data-pdf-block="pied" className="report-foot" style={{ padding: '32px 56px 48px', borderTop: '1px solid #E0E0E0', marginTop: '48px', display: 'flex', justifyContent: 'space-between', alignItems: 'flex-end' }}>
          <div>
            <p style={{ fontSize: '13px', fontWeight: 600, color: '#0A0A0A', margin: '0 0 2px' }}>Azurkeys Properties</p>
            <p style={{ fontSize: '11px', color: '#AAA', margin: 0 }}>Conciergerie premium · Côte d'Azur</p>
            <p style={{ fontSize: '11px', color: '#AAA', margin: '2px 0 0' }}>contact@azurkeys.fr</p>
          </div>
          <div style={{ textAlign: 'right' }}>
            <p style={{ fontSize: '11px', color: '#AAA', margin: '0 0 2px' }}>Document confidentiel · Non contractuel</p>
            <p style={{ fontSize: '11px', color: '#AAA', margin: 0 }}>Estimation indicative basée sur les données du marché 2025-2026</p>
          </div>
        </div>

        </div>{/* fin .report-body */}

      </div>
    </div>
  )
}
