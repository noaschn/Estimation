import { useEffect, useState } from 'react'
import type { EstimationFormData, EstimationResult, Recommendation } from '../../types/estimation'

const fmt = (n: number) => n.toLocaleString('fr-FR').replace(/[  ]/g, ' ')

/**
 * Feature F — Plan d'action IA
 * Section du rapport : 3-5 optimisations concrètes classées par ROI.
 * Fetch une seule fois au montage, s'imprime avec le rapport quand chargée.
 */
export default function Recommendations({ formData, result }: {
  formData: EstimationFormData
  result: EstimationResult
}) {
  const [status, setStatus] = useState<'loading' | 'ok' | 'error'>('loading')
  const [recos, setRecos] = useState<Recommendation[]>([])

  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        const r = await fetch('/recommendations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            score: result.score,
            city: formData.city,
            property_type: result.propertyType,
            surface: formData.surface,
            bedrooms: formData.bedrooms,
            standing: formData.standing_level,
            photo_quality: formData.photo_quality,
            pool: formData.pool_type,
            view: formData.view_type,
            distance_beach: formData.distance_beach,
            has_ac: formData.has_ac,
            kitchen_level: formData.kitchen_level,
            renovation_year: formData.renovation_year,
            revenue: result.projection.current.revenue,
            strengths: formData.strengths,
          }),
        })
        const data: { ok: boolean; recommendations?: Recommendation[] } = await r.json()
        if (cancelled) return
        if (data.ok && data.recommendations?.length) {
          setRecos(data.recommendations)
          setStatus('ok')
        } else {
          setStatus('error')
        }
      } catch {
        if (!cancelled) setStatus('error')
      }
    }
    load()
    return () => { cancelled = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Erreur / Flask absent → section masquée (le rapport reste propre)
  if (status === 'error') return null

  if (status === 'loading') {
    return (
      <div className="report-section no-print" style={{ padding: '48px 56px 0' }}>
        <div style={{ border: '1px solid #E8E8E8', padding: '24px 32px', display: 'flex', alignItems: 'center', gap: '12px' }}>
          <span style={{
            display: 'inline-block', width: '14px', height: '14px', borderRadius: '50%',
            border: '1px solid #888', borderTopColor: 'transparent',
          }} className="animate-spin" />
          <span style={{ fontSize: '12px', color: '#888' }}>Génération du plan d'action IA…</span>
        </div>
      </div>
    )
  }

  const revenue = result.projection.current.revenue
  const totalGain = recos.reduce((s, r) => s + r.gain_percent, 0)

  return (
    <div className="report-section" style={{ padding: '48px 56px 0' }}>
      {/* Titre + plan d'action groupés : jamais de titre orphelin en bas de page */}
      <div className="avoid-break">
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', marginBottom: '20px' }}>
        <h2 className="font-playfair" style={{ fontSize: '26px', color: '#0A0A0A', margin: 0 }}>
          Optimisations recommandées
        </h2>
        <span style={{ fontSize: '11px', color: '#AAA' }}>plan d'action · classé par retour sur investissement</span>
      </div>

      <div style={{ border: '1px solid #E0E0E0' }}>
        {recos.map((r, i) => (
          <div key={i} style={{
            display: 'flex', alignItems: 'flex-start', gap: '24px',
            padding: '20px 28px',
            borderBottom: i < recos.length - 1 ? '1px solid #F0F0F0' : 'none',
            background: i % 2 ? '#F9F9F7' : 'white',
          }}>
            <span className="font-playfair" style={{ fontSize: '26px', color: '#DDD', lineHeight: 1, minWidth: '28px' }}>
              {i + 1}
            </span>
            <div style={{ flex: 1 }}>
              <p style={{ fontSize: '14px', fontWeight: 600, color: '#0A0A0A', margin: '0 0 4px' }}>{r.action}</p>
              <p style={{ fontSize: '12px', color: '#666', lineHeight: 1.6, margin: 0 }}>{r.detail}</p>
            </div>
            <div style={{ textAlign: 'right', flexShrink: 0 }}>
              <p className="font-playfair" style={{ fontSize: '20px', color: '#0A0A0A', margin: '0 0 2px' }}>
                +{r.gain_percent}%
              </p>
              <p style={{ fontSize: '10px', color: '#999', margin: 0 }}>≈ +{fmt(Math.round(revenue * r.gain_percent / 100))} €/an</p>
              <p style={{ fontSize: '10px', color: '#AAA', margin: '2px 0 0' }}>coût {r.cost}</p>
            </div>
          </div>
        ))}
        {/* Total */}
        <div style={{
          display: 'flex', justifyContent: 'space-between', alignItems: 'center',
          background: '#0A0A0A', color: 'white', padding: '16px 28px',
        }}>
          <span style={{ fontSize: '10px', letterSpacing: '0.2em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)' }}>
            Potentiel cumulé si toutes les actions sont réalisées
          </span>
          <span className="font-playfair" style={{ fontSize: '20px' }}>
            +{totalGain}% · ≈ +{fmt(Math.round(revenue * totalGain / 100))} €/an
          </span>
        </div>
      </div>
      <p style={{ fontSize: '10px', color: '#AAA', margin: '8px 0 0', fontStyle: 'italic' }}>
        Estimations indicatives générées par analyse IA — gains non cumulables linéairement.
      </p>
      </div>
    </div>
  )
}
