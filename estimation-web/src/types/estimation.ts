export type ExteriorType = 'Aucun' | 'Balcon' | 'Terrasse' | 'Jardin' | 'Rooftop'
export type ViewType = 'Aucune' | 'Jardin' | 'Montagne' | 'Mer' | 'Mer panoramique'
export type PoolType = 'Aucune' | 'Collective' | 'Privée'
export type KitchenLevel = 'Basique' | 'Standard' | 'Complet' | 'Haut de gamme'
export type StandingLevel = 'Basique' | 'Daté' | 'Standard' | 'Haut de gamme' | 'Premium' | 'Luxe'
export type PhotoQuality = 'Amateur' | 'Semi-pro' | 'Professionnelles'
export type ParkingType = 'Aucun' | 'Rue' | 'Privé' | 'Garage'
/** Bien entier ou partie de villa (haut/rez, entrée ou extérieurs partagés) */
export type PropertyKind = 'Bien entier' | 'Partie de villa'

export interface AirDNAComparable {
  name: string
  adr: number
  occ: number
  revenue: number
}

export interface AirDNAData {
  adr: number
  taux_occ: number
  rev_annuels: number
  prix_haute: number
  prix_moy: number
  prix_basse: number
  comparables: AirDNAComparable[]
}

export interface EstimationFormData {
  // Contact
  name: string
  email: string
  phone: string
  // Localisation
  address: string
  city: string
  postalCode: string
  neighborhood: string
  distance_beach: number
  distance_shops: number
  lat?: number
  lng?: number
  // Bien
  property_kind: PropertyKind
  surface: number
  capacity: number
  bedrooms: number
  bathrooms: number
  floor: number
  has_elevator: boolean
  // Extérieur
  exterior_type: ExteriorType
  exterior_surface: number
  view_type: ViewType
  pool_type: PoolType
  parking_type: ParkingType
  // Équipement
  has_ac: boolean
  has_wifi: boolean
  kitchen_level: KitchenLevel
  standing_level: StandingLevel
  renovation_year: number
  photo_quality: PhotoQuality
  // Stratégie
  target_clientele: string
  strengths: string
  weaknesses: string
  annual_revenue: number
  average_price: number
  occupancy_rate: number
  // AirDNA data (si importé)
  airdna?: AirDNAData
  // Recherche marché IA
  marketResearch?: MarketResearchData
  // Photos
  photos: string[]  // base64 data URLs
}

export interface MarketResearchData {
  adr_haute: number
  adr_moyenne: number
  adr_basse: number
  occ_haute: number
  occ_moyenne: number
  occ_basse: number
  rev_annuel: number
  positionnement: string
  concurrence: string
  notes: string
}

export type PropertyCategory =
  | 'studio'
  | 'appartement_standard'
  | 'appartement_premium'
  | 'maison'
  | 'villa'
  | 'villa_luxe'

export interface SeasonData {
  price: number
  weekendPrice: number
  occupancy: number
  nights: number
  revenue: number
}

export type DataSource = 'airdna+engine' | 'market+engine' | 'engine-only'

export interface RevenueProjection {
  category: PropertyCategory
  categoryLabel: string
  score: number
  seasons: { low: SeasonData; mid: SeasonData; high: SeasonData }
  totalRevenue: number
  optimizedSeasons: { low: SeasonData; mid: SeasonData; high: SeasonData }
  optimizedRevenue: number
  upliftPercent: number
  avgPricePerNight: number
  market: { P50: number; P70: number; P85: number; position: 'above' | 'at' | 'below' }
  lostRevenue: number
  avgStayDuration: number
  weekendPremiumRate: number
  comparables: AirDNAComparable[]
  dataSource: DataSource
  /** Écart moteur vs données externes en % — présent si > 40% (alerte "hors marché") */
  deviationPercent?: number
}

// ── Résultat final (format pour le rapport) ──────────────────────
export interface SeasonCard {
  label: 'basse' | 'moyenne' | 'haute'
  price: number
  priceWE: number
  nights: number
  revenue: number
}

export interface ScenarioData {
  revenue: number
  occupancy: number      // 0-1
  averagePrice: number
  peakPrice: number
  seasons: SeasonCard[]
  percentiles?: Record<string, number>
}

export interface EstimationResult {
  propertyType: string
  score: number
  projection: {
    current: ScenarioData
    optimized: ScenarioData
    comparables: AirDNAComparable[]
    dataSource: DataSource
    /** Alerte "hors marché" : écart moteur/données externes > 40% */
    deviationPercent?: number
  }
}

// ── Recommandations IA (feature F) ───────────────────────────────
export interface Recommendation {
  action: string
  gain_percent: number
  cost: string
  detail: string
}

// ── Historique localStorage (feature C) ──────────────────────────
export interface HistoryEntry {
  id: string
  savedAt: string           // ISO date
  clientName: string
  city: string
  propertyType: string
  revenue: number
  optimizedRevenue: number
  score: number
  formData: EstimationFormData   // photos exclues (poids localStorage)
}
