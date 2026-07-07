import type { EstimationFormData, PropertyCategory, RevenueProjection, SeasonData, EstimationResult } from '../types/estimation'

// ═══════════════════════════════════════════════════════════════════
// BENCHMARKS — calibrés marché Côte d'Azur 2025-2026
// (P50, P70, P85 en €/nuit haute saison · CONSERVATEURS intentionnellement)
// ═══════════════════════════════════════════════════════════════════
const BENCHMARKS: Record<PropertyCategory, {
  prices: [number, number, number]   // [P50, P70, P85]
  midRatio: number   // prix moyenne saison / prix haute saison
  lowRatio: number   // prix basse saison / prix haute saison
  occ: { low: [number,number], mid: [number,number], high: [number,number] }
  avgStay: number
  weekendPremium: number
}> = {
  studio:               { prices:[85,115,155],  midRatio:.60,lowRatio:.40, occ:{low:[32,45],mid:[50,65],high:[68,84]}, avgStay:3.5, weekendPremium:1.18 },
  appartement_standard: { prices:[130,190,280],  midRatio:.58,lowRatio:.38, occ:{low:[30,42],mid:[47,62],high:[65,82]}, avgStay:4.2, weekendPremium:1.20 },
  appartement_premium:  { prices:[190,300,440],  midRatio:.56,lowRatio:.36, occ:{low:[28,40],mid:[45,60],high:[62,80]}, avgStay:4.8, weekendPremium:1.22 },
  maison:               { prices:[260,420,640],  midRatio:.53,lowRatio:.34, occ:{low:[26,38],mid:[42,57],high:[58,76]}, avgStay:5.5, weekendPremium:1.25 },
  villa:                { prices:[520,820,1250], midRatio:.50,lowRatio:.30, occ:{low:[22,35],mid:[38,52],high:[54,72]}, avgStay:6.0, weekendPremium:1.28 },
  villa_luxe:           { prices:[1200,2000,3800],midRatio:.45,lowRatio:.27,occ:{low:[18,30],mid:[32,46],high:[46,65]}, avgStay:6.5, weekendPremium:1.32 },
}

const NIGHTS = { low: 150, mid: 120, high: 90 }

const CAT_LABELS: Record<PropertyCategory, string> = {
  studio:'Studio', appartement_standard:'Appartement Standard',
  appartement_premium:'Appartement Premium', maison:'Maison',
  villa:'Villa', villa_luxe:'Villa Luxe',
}

// ── Catégorisation ─────────────────────────────────────────────────
export function classify(d: EstimationFormData): PropertyCategory {
  const { bedrooms: b, capacity: c, surface: s, standing_level: sl, pool_type: pt } = d
  const luxe = sl === 'Luxe' || sl === 'Premium'
  const premium = sl === 'Haut de gamme'
  // Partie de villa (haut/rez, entrée partagée) : jamais villa/villa_luxe.
  // Le voyageur ne loue pas une villa entière → benchmark maison au maximum.
  const partOfVilla = d.property_kind === 'Partie de villa'
  // villa_luxe = standing Luxe/Premium uniquement. La piscine seule ne suffit pas
  // (elle est déjà valorisée par le score et le multiplicateur ×1.25).
  if (b >= 5 || c >= 10) {
    if (partOfVilla) return 'maison'
    return luxe ? 'villa_luxe' : 'villa'
  }
  if (b >= 3 || c >= 6) {
    if (luxe) return partOfVilla ? 'maison' : 'villa'
    if (s >= 150 || pt === 'Privée') return 'maison'
    return premium ? 'appartement_premium' : 'appartement_standard'
  }
  if (b >= 2 || c >= 4) return (luxe || premium) ? 'appartement_premium' : 'appartement_standard'
  return 'studio'
}

// ── Score d'optimisation (0-100) ──────────────────────────────────
export function score(d: EstimationFormData): number {
  let s = 45
  s += ({Luxe:18,Premium:12,'Haut de gamme':6,Standard:0,Daté:-8,Basique:-18}[d.standing_level]??0)
  s += ({Professionnelles:10,'Semi-pro':4,Amateur:-5}[d.photo_quality]??0)
  s += (d.pool_type === 'Privée' ? 11 : d.pool_type === 'Collective' ? 4 : 0)
  s += ({'Mer panoramique':13,Mer:9,Montagne:4,Jardin:2,Aucune:0}[d.view_type]??0)
  const db = d.distance_beach
  s += db<=100?10 : db<=200?8 : db<=500?5 : db<=1000?2 : 0
  if (d.has_ac)   s += 3
  if (d.has_wifi) s += 2
  if (d.parking_type === 'Privé' || d.parking_type === 'Garage') s += 3
  if (d.exterior_type !== 'Aucun') s += 3
  if (d.kitchen_level === 'Haut de gamme') s += 3
  const age = new Date().getFullYear() - (d.renovation_year || 2000)
  s += age<=2?6 : age<=5?4 : age<=10?2 : 0
  if (d.capacity >= 8) s += 3
  else if (d.capacity >= 6) s += 1
  return Math.max(10, Math.min(100, Math.round(s)))
}

// ── Prix haute saison ──────────────────────────────────────────────
function highPrice(d: EstimationFormData, cat: PropertyCategory, sc: number, airdnaADR?: number): number {
  const bm = BENCHMARKS[cat]
  const sn = (sc - 10) / 90

  // Base : interpolation P50→P85
  const base = sn < 0.40 ? bm.prices[0] : sn < 0.70 ? bm.prices[1] : bm.prices[2]

  // ── Multiplicateurs (accumulés séparément puis plafonnés) ──
  // Les attributs sont déjà comptés dans le score → la base percentile en tient
  // compte. Sans plafond, l'empilement produit des prix hors marché (crédibilité).
  let mult = 1
  if (d.bedrooms >= 4) mult *= 1 + Math.max(0, (d.bedrooms - 3) * 0.07)
  if (d.surface > 200)      mult *= 1.10
  else if (d.surface > 150) mult *= 1.05
  if (d.capacity > d.bedrooms * 2.5) mult *= 1.03

  const standMult: Record<string,number> = {Luxe:1.45,Premium:1.28,'Haut de gamme':1.10,Standard:1.0,Daté:0.87,Basique:0.80}
  mult *= standMult[d.standing_level] ?? 1.0

  const vueMult: Record<string,number> = {'Mer panoramique':1.38,Mer:1.20,Montagne:1.06,Jardin:1.03,Aucune:1.0}
  mult *= vueMult[d.view_type] ?? 1.0

  if (d.pool_type === 'Privée')    mult *= 1.25
  else if (d.pool_type === 'Collective') mult *= 1.08

  // Localisation
  const city = d.city.toLowerCase()
  if (['cannes','saint-tropez','monaco'].some(c=>city.includes(c))) mult *= 1.18
  else if (['nice','antibes','villefranche'].some(c=>city.includes(c))) mult *= 1.10
  else if (['menton','juan-les-pins','cap'].some(c=>city.includes(c))) mult *= 1.06

  const db = d.distance_beach
  if (db<=100)      mult *= 1.40
  else if (db<=200) mult *= 1.22
  else if (db<=500) mult *= 1.08
  else if (db<=1000)mult *= 1.03

  // Combo premium
  let premium = 0
  if (d.standing_level==='Luxe') premium++
  if (d.view_type==='Mer' || d.view_type==='Mer panoramique') premium++
  if (d.pool_type==='Privée') premium++
  if (d.distance_beach<=200) premium++
  if (premium>=4) mult *= 1.20
  else if (premium>=3) mult *= 1.12
  else if (premium>=2) mult *= 1.06

  // Plafond d'empilement : ×1.60 max au-dessus de la base (réalisme marché).
  // Les biens dévalorisés (Daté/Basique) ne sont pas plafonnés vers le bas.
  let price = base * Math.min(mult, 1.60)

  // Blend AirDNA/marché APRÈS multiplicateurs : l'ADR observé reflète déjà
  // les attributs réels du bien, il ne doit pas être amplifié par nos coefficients.
  if (airdnaADR && airdnaADR > 0) {
    const airdnaHigh = airdnaADR * 1.40
    price = price * 0.60 + airdnaHigh * 0.40
  }

  // Garde-fous : plancher par catégorie, plafond P85 × 1.30
  const floors: Record<PropertyCategory,number> = {
    studio:70, appartement_standard:110, appartement_premium:180, maison:240, villa:500, villa_luxe:1100,
  }
  price = Math.max(price, floors[cat])
  price = Math.min(price, bm.prices[2] * 1.30)

  // Décote partie de villa (après plafonds) : entrée/extérieurs partagés,
  // indépendance partielle. Calibrée terrain Azurkeys :
  // haut de villa Balet (score 100) ≈ 540 € → haut de la fourchette 400-550 €/nuit.
  if (d.property_kind === 'Partie de villa') price *= 0.65

  return Math.round(price)
}

// ── Calcul d'une saison ───────────────────────────────────────────
function season(price: number, wp: number, occ: number, nightsPot: number): SeasonData {
  const weekendPrice = Math.round(price * wp)
  const mixed = Math.round(price * 0.70 + weekendPrice * 0.30)
  const nights = Math.round(nightsPot * occ / 100)
  return { price, weekendPrice, occupancy: Math.round(occ), nights, revenue: mixed * nights }
}

function lerp(range: [number,number], t: number) {
  return range[0] + t * (range[1] - range[0])
}

// ── MOTEUR PRINCIPAL ───────────────────────────────────────────────
export function runEngine(d: EstimationFormData): RevenueProjection {
  const cat = classify(d)
  const bm  = BENCHMARKS[cat]
  const sc  = score(d)
  const sn  = (sc - 10) / 90

  // Calibration AirDNA si disponible · sinon recherche marché IA (même logique de blend)
  // Des comparables saisis seuls (sans ADR/occ/revenu globaux) ne suffisent pas à calibrer.
  const airdnaRaw = d.airdna
  const airdna = airdnaRaw && (airdnaRaw.adr > 0 || airdnaRaw.taux_occ > 0 || airdnaRaw.rev_annuels > 0)
    ? airdnaRaw : undefined
  const mr = d.marketResearch
  const useMarket = !airdna && !!mr && mr.adr_haute > 0
  // L'ADR haute saison GPT ≈ ADR annuel × 1.40 → on reconvertit pour réutiliser le même blend
  const airdnaADR = airdna?.adr ?? (useMarket ? Math.round(mr.adr_haute / 1.40) : 0)

  const hp = highPrice(d, cat, sc, airdnaADR)
  const mp = Math.round(hp * bm.midRatio)
  const lp = Math.round(hp * bm.lowRatio)

  // Occupations — si AirDNA disponible, ancrer sur sa valeur globale
  let occHigh = Math.round(lerp(bm.occ.high, sn))
  let occMid  = Math.round(lerp(bm.occ.mid,  sn))
  let occLow  = Math.round(lerp(bm.occ.low,  sn))

  // Taux global externe (AirDNA prioritaire, sinon moyenne pondérée des occ. GPT)
  const externalOcc = airdna && airdna.taux_occ > 0
    ? airdna.taux_occ
    : useMarket && mr.occ_haute > 0
    ? (mr.occ_haute * NIGHTS.high + mr.occ_moyenne * NIGHTS.mid + mr.occ_basse * NIGHTS.low) /
      (NIGHTS.high + NIGHTS.mid + NIGHTS.low)
    : 0
  if (externalOcc > 0) {
    // Taux moyen annuel externe, redistribué par saison
    const currentGlobal = (occHigh * NIGHTS.high + occMid * NIGHTS.mid + occLow * NIGHTS.low) /
                          (NIGHTS.high + NIGHTS.mid + NIGHTS.low)
    const ratio = externalOcc / currentGlobal
    occHigh = Math.min(96, Math.round(occHigh * ratio))
    occMid  = Math.min(82, Math.round(occMid  * ratio))
    occLow  = Math.min(60, Math.round(occLow  * ratio))
  }

  const seasons = {
    high: season(hp, bm.weekendPremium, occHigh, NIGHTS.high),
    mid:  season(mp, bm.weekendPremium, occMid,  NIGHTS.mid),
    low:  season(lp, bm.weekendPremium, occLow,  NIGHTS.low),
  }

  // Si AirDNA a un revenu annuel, on l'utilise comme sanity check
  const engineRevenue = seasons.high.revenue + seasons.mid.revenue + seasons.low.revenue
  let totalRevenue = engineRevenue
  const externalRev = (airdna && airdna.rev_annuels > 0) ? airdna.rev_annuels
                    : (useMarket && mr.rev_annuel > 0) ? mr.rev_annuel : 0
  let deviationPercent: number | undefined
  if (externalRev > 0) {
    // Blend : 50% notre calcul, 50% données externes (AirDNA prioritaire)
    totalRevenue = Math.round(engineRevenue * 0.50 + externalRev * 0.50)
    // Alerte "hors marché" : écart moteur vs données externes > 40% (idée L)
    const dev = Math.round(Math.abs(engineRevenue - externalRev) / externalRev * 100)
    if (dev > 40) deviationPercent = dev
  }

  // Scénario optimisé (Azurkeys gestion pro)
  // Boosts CRÉDIBLES : +8-18% prix, +5-10 pts d'occupation selon le score.
  // (Les anciens boosts produisaient des uplifts de +70-100% — invendables.)
  const pBoost = 1.08 + (1 - sn) * 0.10
  const oBoost = 5 + (1 - sn) * 5
  const optSeasons = {
    high: season(Math.round(hp*pBoost), bm.weekendPremium, Math.min(95, occHigh+oBoost), NIGHTS.high),
    mid:  season(Math.round(mp*pBoost), bm.weekendPremium, Math.min(80, occMid+oBoost),  NIGHTS.mid),
    low:  season(Math.round(lp*pBoost), bm.weekendPremium, Math.min(58, occLow+oBoost),  NIGHTS.low),
  }
  // Le scénario optimisé subit la MÊME calibration externe (AirDNA/marché)
  // que le scénario actuel — sinon l'uplift explose artificiellement.
  const calib = engineRevenue > 0 ? totalRevenue / engineRevenue : 1
  const optSum = optSeasons.high.revenue + optSeasons.mid.revenue + optSeasons.low.revenue
  // Plafond de sécurité : jamais plus de +35% affiché (crédibilité commerciale)
  const optimizedRevenue = Math.min(Math.round(optSum * calib), Math.round(totalRevenue * 1.35))
  const upliftPercent = Math.round((optimizedRevenue - totalRevenue) / totalRevenue * 100)

  // Position marché P50/P70/P85
  const simRevenue = (priceIdx: number) => {
    const p = bm.prices[priceIdx]
    const pm = Math.round(p * bm.midRatio)
    const pl = Math.round(p * bm.lowRatio)
    const oh = (bm.occ.high[0]+bm.occ.high[1])/2
    const om = (bm.occ.mid[0]+bm.occ.mid[1])/2
    const ol = (bm.occ.low[0]+bm.occ.low[1])/2
    const wp = bm.weekendPremium
    return Math.round(
      (p*0.70+p*wp*0.30) * Math.round(NIGHTS.high*oh/100) +
      (pm*0.70+pm*wp*0.30) * Math.round(NIGHTS.mid*om/100) +
      (pl*0.70+pl*wp*0.30) * Math.round(NIGHTS.low*ol/100)
    )
  }

  const P50 = simRevenue(0), P70 = simRevenue(1), P85 = simRevenue(2)
  const position: 'above'|'at'|'below' =
    totalRevenue >= P85*0.93 ? 'above' : totalRevenue >= P70*0.88 ? 'at' : 'below'

  const totalNights = seasons.high.nights + seasons.mid.nights + seasons.low.nights
  const avgPricePerNight = totalNights > 0 ? Math.round(totalRevenue / totalNights) : 0

  return {
    category: cat, categoryLabel: CAT_LABELS[cat], score: sc,
    seasons: { low: seasons.low, mid: seasons.mid, high: seasons.high },
    totalRevenue, optimizedRevenue,
    optimizedSeasons: { low: optSeasons.low, mid: optSeasons.mid, high: optSeasons.high },
    upliftPercent, avgPricePerNight,
    market: { P50, P70, P85, position },
    lostRevenue: optimizedRevenue - totalRevenue,
    avgStayDuration: bm.avgStay,
    weekendPremiumRate: bm.weekendPremium,
    comparables: airdnaRaw?.comparables ?? [],
    dataSource: airdna ? 'airdna+engine' : useMarket ? 'market+engine' : 'engine-only',
    deviationPercent,
  }
}

// ── Adaptateur principal (pour App.tsx + EstimationReport) ─────────
export function computeEstimation(d: EstimationFormData): EstimationResult {
  const rp = runEngine(d)

  // Taux d'occupation global moyen pondéré (0-1)
  const totalNights = rp.seasons.high.nights + rp.seasons.mid.nights + rp.seasons.low.nights
  const optNights   = rp.optimizedSeasons.high.nights + rp.optimizedSeasons.mid.nights + rp.optimizedSeasons.low.nights
  const wOcc = totalNights > 0
    ? (rp.seasons.high.occupancy * rp.seasons.high.nights +
       rp.seasons.mid.occupancy  * rp.seasons.mid.nights  +
       rp.seasons.low.occupancy  * rp.seasons.low.nights) / totalNights
    : 0
  const wOccOpt = optNights > 0
    ? (rp.optimizedSeasons.high.occupancy * rp.optimizedSeasons.high.nights +
       rp.optimizedSeasons.mid.occupancy  * rp.optimizedSeasons.mid.nights  +
       rp.optimizedSeasons.low.occupancy  * rp.optimizedSeasons.low.nights) / optNights
    : 0
  // Cohérent avec le revenu optimisé calibré/plafonné (pas la somme brute des saisons)
  const avgPriceOpt = optNights > 0 ? Math.round(rp.optimizedRevenue / optNights) : 0

  return {
    propertyType: rp.categoryLabel,
    score: rp.score,
    projection: {
      current: {
        revenue:      rp.totalRevenue,
        occupancy:    Math.round(wOcc) / 100,
        averagePrice: rp.avgPricePerNight,
        peakPrice:    rp.seasons.high.price,
        seasons: [
          { label:'basse',   price:rp.seasons.low.price,  priceWE:rp.seasons.low.weekendPrice,  nights:rp.seasons.low.nights,  revenue:rp.seasons.low.revenue  },
          { label:'moyenne', price:rp.seasons.mid.price,  priceWE:rp.seasons.mid.weekendPrice,  nights:rp.seasons.mid.nights,  revenue:rp.seasons.mid.revenue  },
          { label:'haute',   price:rp.seasons.high.price, priceWE:rp.seasons.high.weekendPrice, nights:rp.seasons.high.nights, revenue:rp.seasons.high.revenue },
        ],
        percentiles: {
          'Médiane P50': rp.market.P50,
          'Quartile P70': rp.market.P70,
          'Top 15% P85':  rp.market.P85,
        },
      },
      optimized: {
        revenue:      rp.optimizedRevenue,
        occupancy:    Math.round(wOccOpt) / 100,
        averagePrice: avgPriceOpt,
        peakPrice:    rp.optimizedSeasons.high.price,
        seasons: [
          { label:'basse',   price:rp.optimizedSeasons.low.price,  priceWE:rp.optimizedSeasons.low.weekendPrice,  nights:rp.optimizedSeasons.low.nights,  revenue:rp.optimizedSeasons.low.revenue  },
          { label:'moyenne', price:rp.optimizedSeasons.mid.price,  priceWE:rp.optimizedSeasons.mid.weekendPrice,  nights:rp.optimizedSeasons.mid.nights,  revenue:rp.optimizedSeasons.mid.revenue  },
          { label:'haute',   price:rp.optimizedSeasons.high.price, priceWE:rp.optimizedSeasons.high.weekendPrice, nights:rp.optimizedSeasons.high.nights, revenue:rp.optimizedSeasons.high.revenue },
        ],
      },
      comparables: rp.comparables,
      dataSource:   rp.dataSource,
      deviationPercent: rp.deviationPercent,
    },
  }
}
