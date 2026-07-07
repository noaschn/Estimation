import type { EstimationFormData, EstimationResult } from '../../types/estimation'
import { Printer } from 'lucide-react'
import logoIconWhite from '../../assets/logo-icon-white.svg'

const fmt = (n: number) => n.toLocaleString('fr-FR').replace(/[  ]/g, ' ')

/**
 * Feature B — Pitch rapide 1 page
 * Version ultra-condensée du rapport : le chiffre, le potentiel, les 3 prix, le CTA.
 * Conçue pour tenir sur exactement 1 page A4 à l'impression.
 */
export default function PitchView({ result, formData, onBack, onFullReport }: {
  result: EstimationResult
  formData: EstimationFormData
  onBack: () => void
  onFullReport: () => void
}) {
  const { current, optimized } = result.projection
  const uplift = Math.round((optimized.revenue / current.revenue - 1) * 100)
  const gain = optimized.revenue - current.revenue
  const labelMap: Record<string, string> = { basse: 'Basse saison', moyenne: 'Moyenne saison', haute: 'Haute saison' }
  const date = new Date().toLocaleDateString('fr-FR', { year: 'numeric', month: 'long', day: 'numeric' })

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
          ← Retour
        </button>
        <div style={{ display: 'flex', gap: '12px', alignItems: 'center' }}>
          <button onClick={onFullReport} style={{ fontSize: '12px', color: '#666', background: 'none', border: '1px solid #DDD', padding: '9px 16px', cursor: 'pointer' }}>
            Rapport complet
          </button>
          <button onClick={() => window.print()} style={{
            background: '#0A0A0A', color: 'white', border: 'none',
            padding: '10px 20px', fontSize: '12px', cursor: 'pointer', letterSpacing: '0.05em',
            display: 'flex', alignItems: 'center', gap: '8px',
          }}>
            <Printer size={13} strokeWidth={1.5} /> Imprimer / PDF
          </button>
        </div>
      </div>

      {/* ── PAGE PITCH (1 A4) ── */}
      <div className="pitch-page" style={{
        maxWidth: '860px', margin: '0 auto', background: '#0A0A0A', color: 'white',
        display: 'flex', flexDirection: 'column', minHeight: 'calc(100vh - 53px)',
        padding: '56px 64px 40px',
      }}>
        {/* En-tête */}
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: '40px' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: '14px' }}>
            <img src={logoIconWhite} alt="" style={{ height: '46px', width: 'auto', opacity: 0.95 }} />
            <div>
              <p style={{ fontSize: '10px', letterSpacing: '0.4em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.75)', margin: 0 }}>
                Azurkeys Properties
              </p>
              <p className="font-cormorant" style={{ fontSize: '13px', color: 'rgba(255,255,255,0.4)', margin: '3px 0 0', fontStyle: 'italic' }}>
                Conciergerie premium · Côte d'Azur
              </p>
            </div>
          </div>
          <p style={{ fontSize: '10px', color: 'rgba(255,255,255,0.25)' }}>{date}</p>
        </div>

        {/* Bien */}
        <p style={{ fontSize: '9px', letterSpacing: '0.3em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.35)', margin: '0 0 8px' }}>
          {result.propertyType} · {formData.surface} m² · {formData.capacity} voyageurs · {formData.city}
        </p>

        {/* LE chiffre */}
        <div style={{ margin: '16px 0 8px' }}>
          <p style={{ fontSize: '11px', letterSpacing: '0.2em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.5)', margin: '0 0 12px' }}>
            Votre bien peut générer
          </p>
          <p className="font-playfair" style={{ fontSize: '84px', lineHeight: 0.95, margin: 0 }}>
            {fmt(current.revenue)} €
          </p>
          <p className="font-cormorant" style={{ fontSize: '19px', fontStyle: 'italic', color: 'rgba(255,255,255,0.5)', margin: '10px 0 0' }}>
            de revenus locatifs bruts par an — estimation calibrée marché
          </p>
        </div>

        {/* Potentiel optimisé */}
        <div style={{
          display: 'flex', alignItems: 'center', gap: '20px',
          border: '1px solid rgba(255,255,255,0.2)', padding: '20px 28px', margin: '28px 0',
        }}>
          <span style={{ background: 'white', color: '#0A0A0A', fontWeight: 700, fontSize: '16px', padding: '6px 14px', flexShrink: 0 }}>
            +{uplift}%
          </span>
          <div>
            <p className="font-playfair" style={{ fontSize: '26px', margin: 0 }}>
              {fmt(optimized.revenue)} € <span style={{ fontSize: '14px', color: 'rgba(255,255,255,0.5)' }}>avec la gestion Azurkeys</span>
            </p>
            <p style={{ fontSize: '12px', color: 'rgba(255,255,255,0.45)', margin: '2px 0 0' }}>
              soit <strong style={{ color: 'white' }}>+{fmt(gain)} € par an</strong> — tarification dynamique, annonces optimisées, accueil 7j/7
            </p>
          </div>
        </div>

        {/* 3 prix saisons */}
        <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr 1fr', gap: 0, borderTop: '1px solid rgba(255,255,255,0.12)', borderBottom: '1px solid rgba(255,255,255,0.12)', padding: '24px 0' }}>
          {(current.seasons ?? []).map((s, i) => (
            <div key={s.label} style={{ textAlign: 'center', borderLeft: i > 0 ? '1px solid rgba(255,255,255,0.1)' : 'none' }}>
              <p style={{ fontSize: '9px', letterSpacing: '0.25em', textTransform: 'uppercase', color: 'rgba(255,255,255,0.35)', margin: '0 0 6px' }}>
                {labelMap[s.label] ?? s.label}
              </p>
              <p className="font-playfair" style={{ fontSize: '30px', margin: 0 }}>{s.price} €</p>
              <p style={{ fontSize: '10px', color: 'rgba(255,255,255,0.35)', margin: '2px 0 0' }}>par nuit · WE {s.priceWE} €</p>
            </div>
          ))}
        </div>

        {/* CTA */}
        <div style={{ marginTop: 'auto', paddingTop: '36px' }}>
          <div style={{ background: 'white', color: '#0A0A0A', padding: '28px 32px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '24px' }}>
            <div>
              <p className="font-playfair" style={{ fontSize: '22px', margin: '0 0 4px' }}>
                Confiez-nous les clés. On s'occupe du reste.
              </p>
              <p style={{ fontSize: '12px', color: '#666', margin: 0 }}>
                Signature du mandat de gestion en 15 minutes — sans engagement de durée.
              </p>
            </div>
            <div style={{ textAlign: 'right', flexShrink: 0 }}>
              <p style={{ fontSize: '13px', fontWeight: 600, margin: '0 0 2px' }}>contact@azurkeys.fr</p>
              <p style={{ fontSize: '11px', color: '#888', margin: 0 }}>azurkeys.fr</p>
            </div>
          </div>
          <p style={{ fontSize: '9px', color: 'rgba(255,255,255,0.25)', margin: '16px 0 0', textAlign: 'center', letterSpacing: '0.1em' }}>
            Estimation indicative non contractuelle · Données marché Côte d'Azur 2025-2026 · Document préparé pour {formData.name || 'vous'}
          </p>
        </div>
      </div>
    </div>
  )
}
