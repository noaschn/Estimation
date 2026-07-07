import { useState, useRef, useCallback, useEffect } from 'react'
import type { EstimationFormData, AirDNAData, MarketResearchData } from '../../types/estimation'
import { ChevronRight, ChevronLeft, Upload, X, CheckCircle2, AlertCircle, MapPin, Search, History, Check, Star, Sparkles } from 'lucide-react'
import logoIconWhite from '../../assets/logo-icon-white.svg'

// ── Bug fix #3 : helper pour éviter NaN sur inputs number ──────────
const num = (v: string | number, fallback = 0) => {
  const n = typeof v === 'number' ? v : parseFloat(v)
  return isNaN(n) ? fallback : n
}

const DEFAULTS: EstimationFormData = {
  name: '', email: '', phone: '',
  address: '', city: 'Saint-Raphaël', postalCode: '83700', neighborhood: '',
  distance_beach: 500, distance_shops: 300,
  property_kind: 'Bien entier',
  surface: 60, capacity: 4, bedrooms: 2, bathrooms: 1, floor: 1, has_elevator: false,
  exterior_type: 'Balcon', exterior_surface: 10,
  view_type: 'Aucune', pool_type: 'Aucune', parking_type: 'Aucun',
  has_ac: true, has_wifi: true, kitchen_level: 'Standard',
  standing_level: 'Standard', renovation_year: 2018, photo_quality: 'Amateur',
  target_clientele: 'Familles et couples', strengths: '', weaknesses: '',
  annual_revenue: 0, average_price: 0, occupancy_rate: 0,
  photos: [],
}

const STEPS = [
  { num: 1, label: 'Contact',      subtitle: 'Faisons connaissance' },
  { num: 2, label: 'Localisation', subtitle: 'Où se situe le bien ?' },
  { num: 3, label: 'Le bien',      subtitle: 'Parlez-nous du logement' },
  { num: 4, label: 'Prestations',  subtitle: 'Ce qui fait sa valeur' },
  { num: 5, label: 'AirDNA',       subtitle: 'Calibrage aux données réelles du marché' },
  { num: 6, label: 'Photos',       subtitle: 'Mettez-le en valeur' },
]

// ── Composants UI ──────────────────────────────────────────────────
function Label({ children }: { children: React.ReactNode }) {
  return <p className="text-[9px] font-semibold tracking-[0.18em] uppercase text-[#888] mb-2">{children}</p>
}
function Input(props: React.InputHTMLAttributes<HTMLInputElement>) {
  return <input {...props} className="field-input" />
}
function Select({ options, ...props }: React.SelectHTMLAttributes<HTMLSelectElement> & { options: string[] }) {
  return (
    <select {...props} className="field-input">
      {options.map(o => <option key={o}>{o}</option>)}
    </select>
  )
}
function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" onClick={() => onChange(!checked)} aria-pressed={checked}
      className={`flex items-center gap-2 px-4 py-3 min-h-[44px] text-xs border transition-all duration-150 ${checked
        ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
        : 'border-[#DDD] text-[#666] hover:border-[#999]'}`}>
      {checked
        ? <CheckCircle2 size={13} />
        : <span className="w-3.5 h-3.5 border border-current rounded-full inline-block" />}
      {label}
    </button>
  )
}
function Chip({ label, selected, onClick }: { label: string; selected: boolean; onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} aria-pressed={selected}
      className={`px-4 py-2.5 min-h-[40px] text-xs border transition-all duration-150 ${selected
        ? 'bg-[#0A0A0A] text-white border-[#0A0A0A]'
        : 'border-[#DDD] text-[#666] hover:border-[#0A0A0A]'}`}>
      {label}
    </button>
  )
}

// ── Étape 2 : Localisation avec géovalidation ──────────────────────
function LocationStep({ d, setD }: { d: EstimationFormData; setD: React.Dispatch<React.SetStateAction<EstimationFormData>> }) {
  const [geoStatus, setGeoStatus] = useState<'idle' | 'loading' | 'ok' | 'approx' | 'error'>('idle')
  const [geoLabel, setGeoLabel] = useState('')
  const debounceRef = useRef<ReturnType<typeof setTimeout> | null>(null)

  function set<K extends keyof EstimationFormData>(k: K, v: EstimationFormData[K]) {
    setD(p => ({ ...p, [k]: v }))
  }

  // Géovalidation dès que adresse + ville sont renseignées
  useEffect(() => {
    if (!d.address || !d.city) return
    if (debounceRef.current) clearTimeout(debounceRef.current)
    debounceRef.current = setTimeout(async () => {
      setGeoStatus('loading')
      try {
        const q = encodeURIComponent(`${d.address}, ${d.city}, ${d.postalCode}, France`)
        const r = await fetch(`/geocode?q=${q}`)
        const data = await r.json()
        if (data.ok && data.label) {
          // 'approx' = seule la ville a été reconnue (adresse introuvable au numéro près)
          setGeoStatus(data.approx ? 'approx' : 'ok')
          setGeoLabel(data.label)
          // Auto-remplir distance mer + coordonnées (carte comparables)
          setD(p => ({
            ...p,
            ...(data.distance_mer ? { distance_beach: data.distance_mer as number } : {}),
            ...(typeof data.lat === 'number' && typeof data.lon === 'number'
              ? { lat: data.lat as number, lng: data.lon as number } : {}),
          }))
        } else {
          setGeoStatus('error')
        }
      } catch {
        setGeoStatus('error')
      }
    }, 900)
  }, [d.address, d.city, d.postalCode])

  return (
    <div className="space-y-6">
      <div>
        <Label>Adresse du bien</Label>
        <Input value={d.address} onChange={e => set('address', e.target.value)} placeholder="12 avenue des Palmiers" />
        {/* Badges géovalidation */}
        {geoStatus === 'loading' && (
          <div className="mt-2 flex items-center gap-2 text-[11px] text-[#888]">
            <span className="inline-block w-3 h-3 border border-[#888] border-t-transparent rounded-full animate-spin" />
            Vérification de l'adresse…
          </div>
        )}
        {geoStatus === 'ok' && (
          <div className="mt-2 flex items-center gap-2 text-[11px] text-[#0A0A0A]">
            <MapPin size={13} className="text-[#0A0A0A]" />
            <span className="font-medium">Adresse reconnue · {geoLabel}</span>
          </div>
        )}
        {geoStatus === 'approx' && (
          <div className="mt-2 flex items-center gap-2 text-[11px] text-[#666]">
            <MapPin size={13} />
            <span>Ville reconnue ({geoLabel}) — adresse exacte non trouvée, la distance mer reste indicative</span>
          </div>
        )}
        {geoStatus === 'error' && (
          <div className="mt-2 flex items-center gap-2 text-[11px] text-[#888]">
            <AlertCircle size={13} />
            Adresse non trouvée — vérifiez la saisie ou continuez, la ville suffit pour l'estimation
          </div>
        )}
      </div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div><Label>Ville</Label><Input value={d.city} onChange={e => set('city', e.target.value)} /></div>
        <div><Label>Code postal</Label><Input value={d.postalCode} onChange={e => set('postalCode', e.target.value)} /></div>
      </div>
      <div><Label>Quartier / secteur</Label><Input value={d.neighborhood} onChange={e => set('neighborhood', e.target.value)} placeholder="Boulouris, Port, Centre..." /></div>
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
        <div>
          <Label>Distance mer (m)</Label>
          {/* Bug fix #3 : || 0 pour éviter NaN */}
          <Input type="number" value={d.distance_beach || ''} onChange={e => set('distance_beach', num(e.target.value, 500))} />
        </div>
        <div>
          <Label>Distance commerces (m)</Label>
          <Input type="number" value={d.distance_shops || ''} onChange={e => set('distance_shops', num(e.target.value, 300))} />
        </div>
      </div>
    </div>
  )
}

// ── Étape AirDNA ────────────────────────────────────────────────────
const EMPTY_AIRDNA: AirDNAData = { adr: 0, taux_occ: 0, rev_annuels: 0, prix_haute: 0, prix_moy: 0, prix_basse: 0, comparables: [] }

function AirDNAStep({ d, setD }: { d: EstimationFormData; setD: React.Dispatch<React.SetStateAction<EstimationFormData>> }) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle')
  const [msg, setMsg] = useState('')
  const fileRef = useRef<HTMLInputElement>(null)
  // Comparable saisi manuellement (annonce Airbnb repérée dans le quartier)
  const [newComp, setNewComp] = useState({ name: '', adr: '', occ: '', revenue: '' })

  function addComparable() {
    const adr = num(newComp.adr)
    if (!newComp.name.trim() || adr <= 0) return
    const comp = {
      name: newComp.name.trim(),
      adr,
      occ: num(newComp.occ),
      revenue: num(newComp.revenue),
    }
    setD(p => ({
      ...p,
      airdna: {
        ...(p.airdna ?? EMPTY_AIRDNA),
        comparables: [...(p.airdna?.comparables ?? []), comp],
      },
    }))
    setNewComp({ name: '', adr: '', occ: '', revenue: '' })
  }

  function removeComparable(idx: number) {
    setD(p => ({
      ...p,
      airdna: p.airdna
        ? { ...p.airdna, comparables: p.airdna.comparables.filter((_, i) => i !== idx) }
        : p.airdna,
    }))
  }

  async function handleFile(file: File) {
    setStatus('loading'); setMsg('Extraction en cours…')
    const fd = new FormData(); fd.append('pdf', file)
    try {
      const r = await fetch('/extract-airdna', { method: 'POST', body: fd })
      // Bug fix #5 : vérifier que la réponse est OK avant de parser
      if (!r.ok) { setStatus('error'); setMsg(`Erreur serveur ${r.status}`); return }
      const data: AirDNAData & { error?: string } = await r.json()
      if (data.error) { setStatus('error'); setMsg(data.error); return }
      setD(p => ({ ...p, airdna: data }))
      setStatus('ok')
      setMsg(`${data.comparables?.length ?? 0} biens · ADR ${data.adr}€ · Occ. ${data.taux_occ}% · ${(data.rev_annuels || 0).toLocaleString('fr-FR')}€/an`)
    } catch {
      setStatus('error'); setMsg('Flask non accessible sur le port 5050')
    }
  }

  return (
    <div className="space-y-6">
      <div>
        <Label>Rapport AirDNA (optionnel mais recommandé)</Label>
        <p className="text-xs text-[#888] mb-4 leading-relaxed">
          Importez votre rapport Rentalizer pour calibrer l'estimation sur les vrais chiffres du marché.
        </p>
        <div className="upload-zone" onClick={() => fileRef.current?.click()}>
          <input ref={fileRef} type="file" accept=".pdf" className="hidden"
            onChange={e => e.target.files?.[0] && handleFile(e.target.files[0])} />
          {status === 'loading'
            ? <p className="text-sm text-[#888]">{msg}</p>
            : <div>
              <Upload size={24} className="mx-auto mb-2 text-[#CCC]" />
              <p className="text-sm font-medium mb-1">Glissez votre PDF AirDNA ici</p>
              <p className="text-xs text-[#AAA]">ou cliquez pour sélectionner</p>
            </div>}
        </div>
        {status === 'ok' && (
          <div className="mt-3 flex items-start gap-2 p-3 bg-[#F5F5F0] border border-[#DDD]">
            <CheckCircle2 size={15} className="text-[#0A0A0A] mt-0.5 flex-shrink-0" />
            <p className="text-xs text-[#0A0A0A]">{msg}</p>
          </div>
        )}
        {status === 'error' && (
          <div role="alert" className="mt-3 flex items-start gap-2 p-3 bg-[#F9F9F7] border border-[#0A0A0A]">
            <AlertCircle size={15} className="text-[#0A0A0A] mt-0.5 flex-shrink-0" />
            <p className="text-xs text-[#0A0A0A]">{msg}</p>
          </div>
        )}
      </div>

      {/* Bug fix #6 : revenue affiché dans comparables */}
      {d.airdna?.comparables && d.airdna.comparables.length > 0 && (
        <div>
          <Label>Biens comparables ({d.airdna.comparables.length})</Label>
          <div className="border border-[#E8E8E8] overflow-hidden">
            <div className="grid grid-cols-5 bg-[#0A0A0A] text-white text-[9px] tracking-widest uppercase px-3 py-2">
              <span className="col-span-2">Bien</span><span className="text-right">ADR</span><span className="text-right">Occ.</span><span />
            </div>
            {d.airdna.comparables.map((c, i) => (
              <div key={i} className={`grid grid-cols-5 items-center text-xs px-3 py-2 border-b border-[#F0F0F0] last:border-0 ${i % 2 ? 'bg-[#FAFAF8]' : ''}`}>
                <span className="col-span-2 truncate pr-2 text-[#333]">{c.name || '—'}</span>
                <span className="text-right text-[#555]">{c.adr}€</span>
                <span className="text-right font-medium">{c.occ}%</span>
                <button type="button" onClick={() => removeComparable(i)} aria-label="Supprimer ce comparable"
                  className="justify-self-end text-[#BBB] hover:text-[#0A0A0A] transition-colors p-1">
                  <X size={12} />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Comparables manuels : annonces Airbnb réelles repérées dans le quartier */}
      <div className="pt-2">
        <Label>Ajouter un comparable manuellement</Label>
        <p className="text-xs text-[#888] mb-3 leading-relaxed">
          Pour un rapport ultra-précis : cherchez sur Airbnb 3-5 annonces similaires <strong>dans le même quartier</strong>
          (même capacité, même standing) et reportez leurs chiffres. Des comparables réels valent mieux que toutes les moyennes.
        </p>
        <div className="grid grid-cols-1 sm:grid-cols-[2fr_1fr_1fr_1fr_auto] gap-3 items-end">
          <div><Label>Nom de l'annonce</Label><Input value={newComp.name} onChange={e => setNewComp(p => ({ ...p, name: e.target.value }))} placeholder="Villa vue mer Boulouris…" /></div>
          <div><Label>Prix/nuit (€)</Label><Input type="number" value={newComp.adr} onChange={e => setNewComp(p => ({ ...p, adr: e.target.value }))} placeholder="450" /></div>
          <div><Label>Occ. (%)</Label><Input type="number" value={newComp.occ} onChange={e => setNewComp(p => ({ ...p, occ: e.target.value }))} placeholder="60" /></div>
          <div><Label>Rev./an (€)</Label><Input type="number" value={newComp.revenue} onChange={e => setNewComp(p => ({ ...p, revenue: e.target.value }))} placeholder="optionnel" /></div>
          <button type="button" onClick={addComparable}
            disabled={!newComp.name.trim() || num(newComp.adr) <= 0}
            className="bg-[#0A0A0A] text-white text-xs px-4 py-3 min-h-[40px] hover:bg-[#1A1A1A] transition-colors disabled:opacity-30 disabled:cursor-not-allowed">
            Ajouter
          </button>
        </div>
      </div>

      <div className="pt-2">
        <Label>Ou saisir manuellement</Label>
        <div className="grid grid-cols-3 gap-4">
          <div>
            <Label>ADR moyen (€)</Label>
            {/* Bug fix #5 : spread safe même si airdna undefined */}
            <Input type="number" placeholder="150"
              value={d.airdna?.adr || ''}
              onChange={e => setD(p => ({ ...p, airdna: { ...(p.airdna ?? {} as AirDNAData), adr: num(e.target.value) } }))} />
          </div>
          <div>
            <Label>Taux occupation (%)</Label>
            <Input type="number" placeholder="65"
              value={d.airdna?.taux_occ || ''}
              onChange={e => setD(p => ({ ...p, airdna: { ...(p.airdna ?? {} as AirDNAData), taux_occ: num(e.target.value) } }))} />
          </div>
          <div>
            <Label>Revenus annuels (€)</Label>
            <Input type="number" placeholder="28000"
              value={d.airdna?.rev_annuels || ''}
              onChange={e => setD(p => ({ ...p, airdna: { ...(p.airdna ?? {} as AirDNAData), rev_annuels: num(e.target.value) } }))} />
          </div>
        </div>
      </div>
    </div>
  )
}

// ── Étape Photos ────────────────────────────────────────────────────
function PhotoStep({ d, setD }: { d: EstimationFormData; setD: React.Dispatch<React.SetStateAction<EstimationFormData>> }) {
  const fileRef = useRef<HTMLInputElement>(null)

  const handleFiles = useCallback((files: FileList) => {
    Array.from(files).forEach(f => {
      if (!f.type.startsWith('image/')) return
      const reader = new FileReader()
      reader.onload = e => {
        const url = e.target?.result as string
        setD(p => ({ ...p, photos: [...p.photos, url].slice(0, 10) }))
      }
      reader.readAsDataURL(f)
    })
  }, [setD])

  function removePhoto(i: number) {
    setD(p => ({ ...p, photos: p.photos.filter((_, idx) => idx !== i) }))
  }

  function setCover(i: number) {
    if (i === 0) return
    setD(p => {
      const photos = [...p.photos]
      const [picked] = photos.splice(i, 1)
      return { ...p, photos: [picked, ...photos] }
    })
  }

  return (
    <div className="space-y-5">
      <div>
        <Label>Photos du bien (max 10)</Label>
        <p className="text-xs text-[#888] mb-4">
          Cliquez sur une photo pour la définir en couverture.
        </p>
        <div className="upload-zone" onClick={() => fileRef.current?.click()}
          onDragOver={e => e.preventDefault()}
          onDrop={e => { e.preventDefault(); handleFiles(e.dataTransfer.files) }}>
          <input ref={fileRef} type="file" accept="image/*" multiple className="hidden"
            onChange={e => e.target.files && handleFiles(e.target.files)} />
          <Upload size={24} className="mx-auto mb-2 text-[#CCC]" />
          <p className="text-sm font-medium mb-1">Glissez vos photos ici</p>
          <p className="text-xs text-[#AAA]">JPG, PNG — jusqu'à 10 photos</p>
        </div>
      </div>
      {d.photos.length > 0 && (
        <div className="grid grid-cols-3 gap-3">
          {/* Bug fix #4 : key unique sur chaque item */}
          {d.photos.map((src, i) => (
            <div key={`photo-${i}-${src.slice(0, 20)}`}
              className={`relative group aspect-video bg-[#F0F0F0] overflow-hidden cursor-pointer ${i === 0 ? 'ring-2 ring-[#0A0A0A]' : ''}`}
              onClick={() => setCover(i)}>
              <img src={src} alt="" className="w-full h-full object-cover" />
              {i === 0
                ? <span className="absolute top-1 left-1 bg-[#0A0A0A] text-white text-[9px] px-1.5 py-0.5 tracking-wider uppercase flex items-center gap-1"><Star size={9} fill="currentColor" /> Couverture</span>
                : <span className="absolute top-1 left-1 bg-black/40 text-white text-[9px] px-1.5 py-0.5 opacity-0 group-hover:opacity-100 transition-opacity">Définir couverture</span>}
              <button onClick={e => { e.stopPropagation(); removePhoto(i) }}
                className="absolute top-1 right-1 bg-black/60 text-white rounded-full p-0.5 opacity-0 group-hover:opacity-100 transition-opacity">
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  )
}

// ── Composant principal ────────────────────────────────────────────
export default function EstimationForm({ onSubmit, initialData, onHistory }: {
  onSubmit: (d: EstimationFormData) => void
  initialData?: EstimationFormData | null
  onHistory?: () => void
}) {
  const [step, setStep] = useState(0)
  // Feature C : ré-édition depuis l'historique → formulaire pré-rempli
  const [d, setD] = useState<EstimationFormData>(initialData ? { ...DEFAULTS, ...initialData } : DEFAULTS)
  const [loading, setLoading] = useState(false)
  const [emailError, setEmailError] = useState('')
  const [mrStatus, setMrStatus] = useState<'idle' | 'loading' | 'ok' | 'error'>('idle')
  const [mrData, setMrData] = useState<MarketResearchData | null>(null)

  function set<K extends keyof EstimationFormData>(k: K, v: EstimationFormData[K]) {
    setD(p => ({ ...p, [k]: v }))
  }

  // Déclencher la recherche marché quand on arrive à l'étape AirDNA (step 4)
  useEffect(() => {
    if (step !== 4 || mrStatus !== 'idle') return
    if (!d.city || !d.surface) return
    runMarketResearch()
  }, [step])

  async function runMarketResearch() {
    setMrStatus('loading')
    try {
      const r = await fetch('/market-research', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          city: d.city, postal_code: d.postalCode,
          address: d.address, property_kind: d.property_kind,
          surface: d.surface, capacity: d.capacity,
          bedrooms: d.bedrooms, neighborhood: d.neighborhood,
          view: d.view_type, pool: d.pool_type,
          distance_beach: d.distance_beach,
          standing: d.standing_level,
        }),
      })
      const data = await r.json()
      if (data.ok) {
        setMrData(data)
        setD(p => ({ ...p, marketResearch: data }))
        setMrStatus('ok')
      } else {
        setMrStatus('error')
      }
    } catch {
      setMrStatus('error')
    }
  }

  async function handleSubmit() {
    setLoading(true)
    await new Promise(r => setTimeout(r, 400))
    onSubmit(d)
    setLoading(false)
  }

  // Bug fix #4 : chaque step retourne un composant stable, pas un élément JSX anonyme
  const renderStep = () => {
    switch (step) {
      case 0: return (
        <div className="space-y-7">
          <div><Label>Nom complet</Label><Input value={d.name} onChange={e => set('name', e.target.value)} placeholder="Marie Dupont" autoComplete="name" /></div>
          <div>
            <Label>Email</Label>
            <Input type="email" value={d.email} autoComplete="email" inputMode="email"
              onChange={e => { set('email', e.target.value); if (emailError) setEmailError('') }}
              onBlur={e => {
                const v = e.target.value.trim()
                // Validation au blur (pas à la frappe) — règle inline-validation
                setEmailError(v && !/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v) ? 'Format d\'email invalide — ex : marie@exemple.fr' : '')
              }}
              placeholder="marie@exemple.fr" />
            {emailError && (
              <p role="alert" className="text-[11px] text-[#0A0A0A] mt-2 flex items-center gap-1.5">
                <AlertCircle size={12} /> {emailError}
              </p>
            )}
          </div>
          <div><Label>Téléphone</Label><Input type="tel" inputMode="tel" autoComplete="tel" value={d.phone} onChange={e => set('phone', e.target.value)} placeholder="06 XX XX XX XX" /></div>
        </div>
      )
      case 1: return <LocationStep d={d} setD={setD} />
      case 2: return (
        <div className="space-y-6">
          <div>
            <Label>Type de bien</Label>
            <div className="flex gap-2 mt-1">
              {(['Bien entier', 'Partie de villa'] as const).map(v => (
                <Chip key={v} label={v} selected={d.property_kind === v} onClick={() => set('property_kind', v)} />
              ))}
            </div>
            {d.property_kind === 'Partie de villa' && (
              <p className="text-[11px] text-[#888] mt-2 italic">
                Haut ou rez de villa, entrée ou extérieurs partagés — une décote réaliste est appliquée au prix.
              </p>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div><Label>Surface (m²)</Label><Input type="number" value={d.surface || ''} onChange={e => set('surface', num(e.target.value, 60))} /></div>
            <div><Label>Capacité (voyageurs)</Label><Input type="number" value={d.capacity || ''} onChange={e => set('capacity', num(e.target.value, 4))} /></div>
            <div><Label>Chambres</Label><Input type="number" value={d.bedrooms || ''} onChange={e => set('bedrooms', num(e.target.value, 1))} /></div>
            <div><Label>Salles de bain</Label><Input type="number" value={d.bathrooms || ''} onChange={e => set('bathrooms', num(e.target.value, 1))} /></div>
            <div><Label>Étage</Label><Input type="number" value={d.floor ?? ''} onChange={e => set('floor', num(e.target.value, 0))} /></div>
            <div className="flex items-end pb-1"><Toggle label="Ascenseur" checked={d.has_elevator} onChange={v => set('has_elevator', v)} /></div>
          </div>
          <div>
            <Label>Vue depuis le bien</Label>
            <div className="flex flex-wrap gap-2 mt-1">
              {(['Aucune', 'Jardin', 'Montagne', 'Mer', 'Mer panoramique'] as const).map(v => (
                <Chip key={v} label={v} selected={d.view_type === v} onClick={() => set('view_type', v)} />
              ))}
            </div>
          </div>
          <div>
            <Label>Extérieur</Label>
            <div className="flex flex-wrap gap-2 mt-1">
              {(['Aucun', 'Balcon', 'Terrasse', 'Jardin', 'Rooftop'] as const).map(v => (
                <Chip key={v} label={v} selected={d.exterior_type === v} onClick={() => set('exterior_type', v)} />
              ))}
            </div>
          </div>
        </div>
      )
      case 3: return (
        <div className="space-y-6">
          <div>
            <Label>Piscine</Label>
            <div className="flex gap-2 mt-1">
              {(['Aucune', 'Collective', 'Privée'] as const).map(v => (
                <Chip key={v} label={v} selected={d.pool_type === v} onClick={() => set('pool_type', v)} />
              ))}
            </div>
          </div>
          <div>
            <Label>Parking</Label>
            <div className="flex flex-wrap gap-2 mt-1">
              {(['Aucun', 'Rue', 'Privé', 'Garage'] as const).map(v => (
                <Chip key={v} label={v} selected={d.parking_type === v} onClick={() => set('parking_type', v)} />
              ))}
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            <Toggle label="Climatisation" checked={d.has_ac} onChange={v => set('has_ac', v)} />
            <Toggle label="Wi-Fi haut débit" checked={d.has_wifi} onChange={v => set('has_wifi', v)} />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
            <div>
              <Label>Standing général</Label>
              <Select value={d.standing_level} onChange={e => set('standing_level', e.target.value as never)}
                options={['Basique', 'Daté', 'Standard', 'Haut de gamme', 'Premium', 'Luxe']} />
            </div>
            <div>
              <Label>Cuisine</Label>
              <Select value={d.kitchen_level} onChange={e => set('kitchen_level', e.target.value as never)}
                options={['Basique', 'Standard', 'Complet', 'Haut de gamme']} />
            </div>
            <div>
              <Label>Qualité photos actuelles</Label>
              <Select value={d.photo_quality} onChange={e => set('photo_quality', e.target.value as never)}
                options={['Amateur', 'Semi-pro', 'Professionnelles']} />
            </div>
            <div>
              <Label>Année rénovation</Label>
              <Input type="number" value={d.renovation_year || ''} onChange={e => set('renovation_year', num(e.target.value, 2000))} />
            </div>
          </div>
          <div><Label>Points forts</Label><Input value={d.strengths} onChange={e => set('strengths', e.target.value)} placeholder="Vue mer, grande terrasse, calme…" /></div>
        </div>
      )
      case 4: return (
        <div className="space-y-4">
          {/* Bannière recherche marché IA */}
          <div className={`p-4 border ${mrStatus === 'ok' ? 'border-[#DDD] bg-[#F9F9F7]' : mrStatus === 'loading' ? 'border-[#E8E8E8]' : 'border-[#E8E8E8]'}`}>
            <div className="flex items-center gap-2 mb-2">
              <Search size={13} className="text-[#0A0A0A]" />
              <p className="text-[9px] tracking-[0.2em] uppercase font-semibold text-[#0A0A0A]">Recherche marché IA</p>
              {mrStatus === 'loading' && <span className="ml-auto inline-block w-3.5 h-3.5 border border-[#888] border-t-transparent rounded-full animate-spin" />}
              {mrStatus === 'ok' && <span className="ml-auto text-[9px] tracking-widest uppercase text-[#888] flex items-center gap-1"><Check size={10} strokeWidth={2.5} /> Calibré</span>}
            </div>
            {mrStatus === 'loading' && <p className="text-xs text-[#888]">Analyse du marché {d.city} en cours…</p>}
            {mrStatus === 'ok' && mrData && (
              <div className="grid grid-cols-3 gap-3 mt-2">
                {[
                  { l: 'ADR haute saison', v: `${mrData.adr_haute} €` },
                  { l: 'ADR moy. saison', v: `${mrData.adr_moyenne} €` },
                  { l: 'ADR basse saison', v: `${mrData.adr_basse} €` },
                  { l: 'Occ. haute', v: `${mrData.occ_haute}%` },
                  { l: 'Occ. moyenne', v: `${mrData.occ_moyenne}%` },
                  { l: 'Rev. annuel estimé', v: `${mrData.rev_annuel.toLocaleString('fr-FR')} €` },
                ].map(({ l, v }) => (
                  <div key={l}>
                    <p className="text-[9px] text-[#888] uppercase tracking-wider mb-0.5">{l}</p>
                    <p className="text-sm font-semibold text-[#0A0A0A]">{v}</p>
                  </div>
                ))}
              </div>
            )}
            {mrStatus === 'ok' && mrData?.notes && (
              <p className="text-[11px] text-[#555] mt-3 pt-3 border-t border-[#E8E8E8] italic leading-relaxed">{mrData.notes}</p>
            )}
            {mrStatus === 'error' && (
              <p className="text-xs text-[#888]">
                Recherche indisponible — Flask doit tourner sur le port 5050.{' '}
                <button className="underline" onClick={runMarketResearch}>Réessayer</button>
              </p>
            )}
          </div>
          <AirDNAStep d={d} setD={setD} />
        </div>
      )
      case 5: return <PhotoStep d={d} setD={setD} />
      default: return null
    }
  }

  const progress = ((step + 1) / STEPS.length) * 100

  return (
    <div className="flex min-h-screen">
      {/* Sidebar noire — masquée sur petit écran */}
      <div className="w-72 bg-[#0A0A0A] min-h-screen hidden lg:flex flex-col p-10 fixed left-0 top-0 bottom-0">
        <div className="mb-10">
          <div className="flex items-center gap-3 mb-4">
            <img src={logoIconWhite} alt="" className="h-11 w-auto" style={{ opacity: 0.92 }} />
            <p className="text-[9px] tracking-[0.3em] uppercase text-[#666] leading-relaxed">Azurkeys<br />Properties</p>
          </div>
          <h2 className="font-playfair text-white text-xl leading-tight">Estimation<br />locative</h2>
          <p className="text-[10px] text-[#555] mt-1 font-cormorant italic">Côte d'Azur 2025-2026</p>
        </div>

        <div className="flex-1 space-y-1">
          {STEPS.map((s, i) => (
            <button key={s.num} onClick={() => i < step && setStep(i)}
              className={`w-full flex items-center gap-3 py-3 px-3 text-left transition-all duration-150 rounded-sm ${i === step ? 'bg-white/8' : i < step ? 'cursor-pointer' : 'cursor-default'}`}>
              <span className={`w-6 h-6 flex items-center justify-center text-[10px] border flex-shrink-0 transition-all ${i < step ? 'bg-white border-white text-[#0A0A0A]' : i === step ? 'border-white text-white' : 'border-[#333] text-[#333]'}`}>
                {i < step ? <Check size={11} strokeWidth={2.5} /> : s.num}
              </span>
              <span className={`text-[11px] tracking-[0.1em] uppercase transition-colors ${i === step ? 'text-white' : i < step ? 'text-[#666]' : 'text-[#333]'}`}>
                {s.label}
              </span>
            </button>
          ))}
        </div>

        {/* Récap live du bien — se remplit au fil de la saisie */}
        {(d.city || d.surface > 0) && step > 0 && (
          <div className="mt-6 pt-5 border-t border-[#1E1E1E]">
            <p className="text-[8px] tracking-[0.25em] uppercase text-[#444] mb-2">Votre bien</p>
            <p className="font-cormorant italic text-[13px] text-[#888] leading-relaxed">
              {[
                d.property_kind === 'Partie de villa' ? 'Partie de villa' : null,
                d.city || null,
                d.surface ? `${d.surface} m²` : null,
                d.bedrooms ? `${d.bedrooms} ch.` : null,
                d.pool_type !== 'Aucune' ? `piscine ${d.pool_type.toLowerCase()}` : null,
                d.view_type !== 'Aucune' ? `vue ${d.view_type.toLowerCase()}` : null,
              ].filter(Boolean).join(' · ')}
            </p>
          </div>
        )}

        <div className="mt-8">
          {onHistory && (
            <button onClick={onHistory}
              className="flex items-center gap-2 text-[10px] tracking-[0.15em] uppercase text-[#555] hover:text-white transition-colors mb-5">
              <History size={12} /> Historique
            </button>
          )}
          <div className="h-px bg-[#222] mb-1">
            <div className="h-px bg-[#666] transition-all duration-500" style={{ width: `${progress}%` }} />
          </div>
          <p className="text-[9px] tracking-widest uppercase text-[#444]">{Math.round(progress)}% complété</p>
        </div>
      </div>

      {/* Contenu principal */}
      <div className="lg:ml-72 flex-1 min-h-screen">
        <div className="max-w-xl mx-auto px-6 md:px-12 py-10 md:py-16">
          <div className="mb-10">
            <p className="text-[9px] tracking-[0.25em] uppercase text-[#AAA] mb-2">Étape {step + 1} sur {STEPS.length}</p>
            <h1 className="font-playfair text-3xl text-[#0A0A0A]">{STEPS[step].label}</h1>
            <p className="font-cormorant italic text-[15px] text-[#999] mt-1.5">{STEPS[step].subtitle}</p>
          </div>

          {/* key={step} relance la transition d'entrée à chaque étape */}
          <div key={step} className="min-h-64 step-enter">
            {renderStep()}
          </div>

          <div className="flex justify-between items-center mt-14 pt-8 border-t border-[#EEE]">
            {step > 0
              ? <button onClick={() => setStep(s => s - 1)}
                className="flex items-center gap-2 text-sm text-[#888] hover:text-[#0A0A0A] transition-colors">
                <ChevronLeft size={15} /> Précédent
              </button>
              : <span />}

            {step < STEPS.length - 1
              ? <button onClick={() => setStep(s => s + 1)}
                className="flex items-center gap-2 bg-[#0A0A0A] text-white text-sm px-6 py-3 hover:bg-[#1A1A1A] transition-colors">
                Suivant <ChevronRight size={15} />
              </button>
              : <button onClick={handleSubmit} disabled={loading}
                className="flex items-center gap-3 bg-[#0A0A0A] text-white text-sm px-8 py-3.5 hover:bg-[#1A1A1A] transition-colors disabled:opacity-50">
                {loading
                  ? <><span className="inline-block w-4 h-4 border border-white/30 border-t-white rounded-full animate-spin" /> Calcul…</>
                  : <><Sparkles size={14} strokeWidth={1.5} /> Générer le rapport</>}
              </button>}
          </div>
        </div>
      </div>
    </div>
  )
}
