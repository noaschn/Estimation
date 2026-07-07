import { useMemo, useState } from 'react'
import type { EstimationFormData, PhotoQuality, PoolType, StandingLevel } from '../../types/estimation'
import { computeEstimation } from '../../lib/estimationEngine'

const fmt = (n: number) => n.toLocaleString('fr-FR').replace(/[  ]/g, ' ')

// Ordre croissant de valeur (slider gauche → droite)
const STANDING_LEVELS: StandingLevel[] = ['Basique', 'Daté', 'Standard', 'Haut de gamme', 'Premium', 'Luxe']

/**
 * Feature A — Simulateur de revenus interactif
 * Le propriétaire déplace les curseurs et voit l'impact immédiat sur le revenu annuel.
 * Moteur 100% front-end : recalcul instantané via computeEstimation().
 */
export default function Simulator({ formData, onBack }: {
  formData: EstimationFormData
  onBack: () => void
}) {
  const [standing, setStanding] = useState<StandingLevel>(formData.standing_level)
  const [distBeach, setDistBeach] = useState<number>(Math.min(2000, Math.max(100, formData.distance_beach || 500)))
  const [poolPrivee, setPoolPrivee] = useState<boolean>(formData.pool_type === 'Privée')
  const [photosPro, setPhotosPro] = useState<boolean>(formData.photo_quality === 'Professionnelles')

  // Référence = bien tel que saisi
  const base = useMemo(() => computeEstimation(formData), [formData])

  // Simulation = bien avec les curseurs appliqués
  const simulated = useMemo(() => {
    const pool: PoolType = poolPrivee ? 'Privée' : (formData.pool_type === 'Privée' ? 'Aucune' : formData.pool_type)
    const photos: PhotoQuality = photosPro ? 'Professionnelles' : (formData.photo_quality === 'Professionnelles' ? 'Amateur' : formData.photo_quality)
    return computeEstimation({
      ...formData,
      standing_level: standing,
      distance_beach: distBeach,
      pool_type: pool,
      photo_quality: photos,
    })
  }, [formData, standing, distBeach, poolPrivee, photosPro])

  const baseRev = base.projection.current.revenue
  const simRev = simulated.projection.current.revenue
  const delta = simRev - baseRev
  const deltaPct = baseRev > 0 ? Math.round((delta / baseRev) * 100) : 0

  const standingIdx = STANDING_LEVELS.indexOf(standing)

  return (
    <div style={{ minHeight: '100vh', background: '#F5F5F0' }}>
      {/* Barre actions */}
      <div className="no-print" style={{
        position: 'sticky', top: 0, zIndex: 50,
        background: 'white', borderBottom: '1px solid #E8E8E8',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '12px 32px', boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
      }}>
        <button onClick={onBack} style={{ fontSize: '13px', color: '#666', background: 'none', border: 'none', cursor: 'pointer' }}>
          ← Retour au rapport
        </button>
        <span style={{ fontSize: '12px', color: '#999' }}>{formData.city} · {formData.name}</span>
      </div>

      <div style={{ maxWidth: '860px', margin: '0 auto', padding: '48px 56px' }}>
        <p style={{ fontSize: '9px', letterSpacing: '0.35em', textTransform: 'uppercase', color: '#AAA', marginBottom: '8px' }}>
          Azurkeys Properties · Simulateur
        </p>
        <h1 className="font-playfair" style={{ fontSize: '36px', color: '#0A0A0A', margin: '0 0 8px' }}>
          Que vaut chaque amélioration ?
        </h1>
        <p className="font-cormorant" style={{ fontSize: '17px', fontStyle: 'italic', color: '#888', margin: '0 0 40px' }}>
          Déplacez les curseurs — le revenu se recalcule instantanément.
        </p>

        <div style={{ display: 'grid', gridTemplateColumns: '1fr 320px', gap: '24px', alignItems: 'start' }}>
          {/* ── Curseurs ── */}
          <div style={{ background: 'white', border: '1px solid #E0E0E0', padding: '36px 40px', display: 'flex', flexDirection: 'column', gap: '36px' }}>

            {/* Standing */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
                <p style={{ fontSize: '9px', letterSpacing: '0.2em', textTransform: 'uppercase', color: '#888', margin: 0 }}>Standing du bien</p>
                <p style={{ fontSize: '13px', fontWeight: 600, color: '#0A0A0A', margin: 0 }}>{standing}</p>
              </div>
              <input type="range" min={0} max={STANDING_LEVELS.length - 1} step={1}
                value={standingIdx}
                onChange={e => setStanding(STANDING_LEVELS[Number(e.target.value)] ?? 'Standard')}
                className="sim-slider" />
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px' }}>
                {STANDING_LEVELS.map(l => (
                  <span key={l} style={{ fontSize: '8px', letterSpacing: '0.05em', textTransform: 'uppercase', color: l === standing ? '#0A0A0A' : '#CCC', fontWeight: l === standing ? 600 : 400 }}>
                    {l}
                  </span>
                ))}
              </div>
            </div>

            {/* Distance mer */}
            <div>
              <div style={{ display: 'flex', justifyContent: 'space-between', marginBottom: '12px' }}>
                <p style={{ fontSize: '9px', letterSpacing: '0.2em', textTransform: 'uppercase', color: '#888', margin: 0 }}>Distance de la mer</p>
                <p style={{ fontSize: '13px', fontWeight: 600, color: '#0A0A0A', margin: 0 }}>{fmt(distBeach)} m</p>
              </div>
              <input type="range" min={100} max={2000} step={50}
                value={2100 - distBeach}
                onChange={e => setDistBeach(2100 - Number(e.target.value))}
                className="sim-slider" />
              <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: '6px' }}>
                <span style={{ fontSize: '8px', textTransform: 'uppercase', color: '#CCC' }}>2 000 m</span>
                <span style={{ fontSize: '8px', textTransform: 'uppercase', color: '#CCC' }}>100 m</span>
              </div>
              <p style={{ fontSize: '10px', color: '#AAA', margin: '8px 0 0', fontStyle: 'italic' }}>
                À titre pédagogique — la localisation réelle du bien ne change pas.
              </p>
            </div>

            {/* Toggles */}
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '12px' }}>
              {[
                { label: 'Piscine privée', value: poolPrivee, set: setPoolPrivee },
                { label: 'Photos professionnelles', value: photosPro, set: setPhotosPro },
              ].map(t => (
                <button key={t.label} type="button" onClick={() => t.set(!t.value)}
                  style={{
                    padding: '16px', border: '1px solid', cursor: 'pointer',
                    borderColor: t.value ? '#0A0A0A' : '#DDD',
                    background: t.value ? '#0A0A0A' : 'transparent',
                    color: t.value ? 'white' : '#666',
                    fontSize: '12px', fontFamily: 'Inter, sans-serif',
                    transition: 'all 0.15s',
                    textAlign: 'left',
                  }}>
                  <span style={{ display: 'block', fontSize: '9px', letterSpacing: '0.15em', textTransform: 'uppercase', opacity: 0.6, marginBottom: '4px' }}>
                    {t.value ? '● Activé' : '○ Désactivé'}
                  </span>
                  {t.label}
                </button>
              ))}
            </div>

            {/* Score */}
            <div style={{ borderTop: '1px solid #F0F0F0', paddingTop: '20px' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', color: '#888', marginBottom: '8px' }}>
                <span>Score d'optimisation</span>
                <span style={{ fontWeight: 600, color: '#0A0A0A' }}>
                  {base.score} → {simulated.score}/100
                </span>
              </div>
              <div style={{ height: '2px', background: '#EEE', position: 'relative' }}>
                <div style={{ position: 'absolute', height: '2px', background: '#CCC', width: `${base.score}%` }} />
                <div style={{ position: 'absolute', height: '2px', background: '#0A0A0A', width: `${simulated.score}%` }} />
              </div>
            </div>
          </div>

          {/* ── Résultat live ── */}
          <div style={{ position: 'sticky', top: '80px' }}>
            <div style={{ background: '#0A0A0A', color: 'white', padding: '32px 28px' }}>
              <p style={{ fontSize: '9px', letterSpacing: '0.25em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.4)', margin: '0 0 12px' }}>
                Revenu annuel simulé
              </p>
              <p className="font-playfair" style={{ fontSize: '40px', margin: '0 0 4px', lineHeight: 1 }}>
                {fmt(simRev)} €
              </p>
              <p style={{ fontSize: '11px', color: 'rgba(255,255,255,0.45)', margin: '0 0 20px' }}>
                vs {fmt(baseRev)} € actuellement
              </p>

              <div style={{
                border: '1px solid rgba(255,255,255,0.2)', padding: '12px 16px',
                display: 'flex', justifyContent: 'space-between', alignItems: 'center',
              }}>
                <span style={{ fontSize: '10px', letterSpacing: '0.15em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)' }}>
                  Impact
                </span>
                <span className="font-playfair" style={{ fontSize: '20px' }}>
                  {delta >= 0 ? '+' : ''}{fmt(delta)} € <span style={{ fontSize: '13px', opacity: 0.6 }}>({deltaPct >= 0 ? '+' : ''}{deltaPct}%)</span>
                </span>
              </div>

              <div style={{ borderTop: '1px solid rgba(255,255,255,0.12)', marginTop: '20px', paddingTop: '16px' }}>
                {[
                  ['Prix haute saison', `${simulated.projection.current.peakPrice} €/nuit`],
                  ['Prix moyen', `${simulated.projection.current.averagePrice} €/nuit`],
                  ["Taux d'occupation", `${Math.round(simulated.projection.current.occupancy * 100)}%`],
                  ['Catégorie', simulated.propertyType],
                ].map(([l, v]) => (
                  <div key={l} style={{ display: 'flex', justifyContent: 'space-between', fontSize: '11px', marginBottom: '8px' }}>
                    <span style={{ color: 'rgba(255,255,255,0.45)' }}>{l}</span>
                    <span style={{ fontWeight: 600 }}>{v}</span>
                  </div>
                ))}
              </div>
            </div>

            <p style={{ fontSize: '10px', color: '#AAA', margin: '12px 0 0', lineHeight: 1.6, fontStyle: 'italic' }}>
              Simulation indicative basée sur le moteur d'estimation Azurkeys — les gains réels dépendent de la mise en œuvre.
            </p>
          </div>
        </div>
      </div>
    </div>
  )
}
