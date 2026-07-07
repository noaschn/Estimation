import { useState } from 'react'
import type { HistoryEntry } from '../../types/estimation'
import { loadHistory, deleteEntry, clearHistory } from '../../lib/history'
import { FileText, Pencil, Trash2, ArrowLeft } from 'lucide-react'

const fmt = (n: number) => n.toLocaleString('fr-FR').replace(/[  ]/g, ' ')

/**
 * Feature C — Page historique
 * Liste des 10 dernières estimations. "Ré-éditer" rouvre le formulaire pré-rempli,
 * "Rapport" régénère et affiche le rapport (imprimable → PDF).
 */
export default function HistoryPage({ onBack, onReEdit, onViewReport }: {
  onBack: () => void
  onReEdit: (entry: HistoryEntry) => void
  onViewReport: (entry: HistoryEntry) => void
}) {
  const [entries, setEntries] = useState<HistoryEntry[]>(loadHistory)

  function handleDelete(id: string) {
    setEntries(deleteEntry(id))
  }

  function handleClear() {
    if (window.confirm('Effacer tout l\'historique ?')) {
      clearHistory()
      setEntries([])
    }
  }

  return (
    <div style={{ minHeight: '100vh', background: '#F5F5F0' }}>
      <div style={{
        position: 'sticky', top: 0, zIndex: 50,
        background: 'white', borderBottom: '1px solid #E8E8E8',
        display: 'flex', alignItems: 'center', justifyContent: 'space-between',
        padding: '12px 32px', boxShadow: '0 1px 3px rgba(0,0,0,0.06)',
      }}>
        <button onClick={onBack} style={{ fontSize: '13px', color: '#666', background: 'none', border: 'none', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '6px' }}>
          <ArrowLeft size={14} /> Nouvelle estimation
        </button>
        {entries.length > 0 && (
          <button onClick={handleClear} style={{ fontSize: '12px', color: '#999', background: 'none', border: 'none', cursor: 'pointer' }}>
            Tout effacer
          </button>
        )}
      </div>

      <div style={{ maxWidth: '860px', margin: '0 auto', padding: '48px 56px' }}>
        <p style={{ fontSize: '9px', letterSpacing: '0.35em', textTransform: 'uppercase', color: '#AAA', marginBottom: '8px' }}>
          Azurkeys Properties
        </p>
        <h1 className="font-playfair" style={{ fontSize: '36px', color: '#0A0A0A', margin: '0 0 8px' }}>
          Historique des estimations
        </h1>
        <p className="font-cormorant" style={{ fontSize: '17px', fontStyle: 'italic', color: '#888', margin: '0 0 40px' }}>
          Les 10 dernières estimations, conservées sur cet appareil.
        </p>

        {entries.length === 0 ? (
          <div style={{ border: '1px dashed #D0D0D0', padding: '64px', textAlign: 'center' }}>
            <p style={{ fontSize: '14px', color: '#888', margin: 0 }}>Aucune estimation enregistrée pour le moment.</p>
            <p style={{ fontSize: '12px', color: '#AAA', margin: '8px 0 0' }}>Chaque rapport généré est automatiquement sauvegardé ici.</p>
          </div>
        ) : (
          <div style={{ border: '1px solid #E0E0E0', background: 'white' }}>
            {entries.map((e, i) => (
              <div key={e.id} style={{
                display: 'flex', alignItems: 'center', gap: '20px',
                padding: '20px 28px',
                borderBottom: i < entries.length - 1 ? '1px solid #F0F0F0' : 'none',
                background: i % 2 ? '#FAFAF8' : 'white',
              }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <p style={{ fontSize: '14px', fontWeight: 600, color: '#0A0A0A', margin: '0 0 2px' }}>
                    {e.clientName} <span style={{ fontWeight: 400, color: '#999' }}>· {e.city}</span>
                  </p>
                  <p style={{ fontSize: '11px', color: '#999', margin: 0 }}>
                    {e.propertyType} · {e.formData.surface} m² · {e.formData.bedrooms} ch. ·{' '}
                    {new Date(e.savedAt).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}
                  </p>
                </div>
                <div style={{ textAlign: 'right', flexShrink: 0 }}>
                  <p className="font-playfair" style={{ fontSize: '18px', color: '#0A0A0A', margin: 0 }}>{fmt(e.revenue)} €</p>
                  <p style={{ fontSize: '10px', color: '#999', margin: 0 }}>opt. {fmt(e.optimizedRevenue)} € · score {e.score}</p>
                </div>
                <div style={{ display: 'flex', gap: '8px', flexShrink: 0 }}>
                  <button onClick={() => onViewReport(e)} title="Voir le rapport (imprimable)"
                    style={{ background: '#0A0A0A', color: 'white', border: 'none', padding: '8px 12px', fontSize: '11px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <FileText size={12} /> Rapport
                  </button>
                  <button onClick={() => onReEdit(e)} title="Rouvrir le formulaire pré-rempli"
                    style={{ background: 'transparent', color: '#0A0A0A', border: '1px solid #DDD', padding: '8px 12px', fontSize: '11px', cursor: 'pointer', display: 'flex', alignItems: 'center', gap: '5px' }}>
                    <Pencil size={12} /> Ré-éditer
                  </button>
                  <button onClick={() => handleDelete(e.id)} title="Supprimer"
                    style={{ background: 'transparent', color: '#BBB', border: 'none', padding: '8px 4px', cursor: 'pointer' }}>
                    <Trash2 size={14} />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}

        <p style={{ fontSize: '10px', color: '#AAA', margin: '12px 0 0', fontStyle: 'italic' }}>
          Les photos ne sont pas conservées dans l'historique (limite de stockage navigateur).
        </p>
      </div>
    </div>
  )
}
