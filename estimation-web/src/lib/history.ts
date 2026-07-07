import type { EstimationFormData, EstimationResult, HistoryEntry } from '../types/estimation'

/**
 * Feature C — Historique des estimations (localStorage, aucun backend)
 * Conserve les 10 dernières estimations. Les photos (base64, lourdes)
 * sont exclues pour rester sous la limite localStorage (~5 Mo).
 */
const KEY = 'azurkeys_estimations_v1'
const MAX_ENTRIES = 10

function stripPhotos(d: EstimationFormData): EstimationFormData {
  return { ...d, photos: [] }
}

export function loadHistory(): HistoryEntry[] {
  try {
    const raw = localStorage.getItem(KEY)
    if (!raw) return []
    const parsed: unknown = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []
    return parsed as HistoryEntry[]
  } catch {
    return []
  }
}

export function saveEstimation(formData: EstimationFormData, result: EstimationResult): HistoryEntry {
  const entry: HistoryEntry = {
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    savedAt: new Date().toISOString(),
    clientName: formData.name || 'Sans nom',
    city: formData.city || '—',
    propertyType: result.propertyType,
    revenue: result.projection.current.revenue,
    optimizedRevenue: result.projection.optimized.revenue,
    score: result.score,
    formData: stripPhotos(formData),
  }
  const history = loadHistory()
  // Déduplication : même client + même ville + même surface → on remplace
  const filtered = history.filter(h =>
    !(h.clientName === entry.clientName && h.city === entry.city && h.formData.surface === entry.formData.surface)
  )
  const next = [entry, ...filtered].slice(0, MAX_ENTRIES)
  try {
    localStorage.setItem(KEY, JSON.stringify(next))
  } catch {
    // Quota dépassé → on garde moins d'entrées
    try { localStorage.setItem(KEY, JSON.stringify(next.slice(0, 5))) } catch { /* abandon silencieux */ }
  }
  return entry
}

export function deleteEntry(id: string): HistoryEntry[] {
  const next = loadHistory().filter(h => h.id !== id)
  try { localStorage.setItem(KEY, JSON.stringify(next)) } catch { /* ignore */ }
  return next
}

export function clearHistory(): void {
  try { localStorage.removeItem(KEY) } catch { /* ignore */ }
}
