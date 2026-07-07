import { useState } from 'react'
import EstimationForm from './components/EstimationForm'
import EstimationReport from './components/EstimationReport'
import PitchView from './components/PitchView'
import Simulator from './components/Simulator'
import HistoryPage from './components/HistoryPage'
import { computeEstimation } from './lib/estimationEngine'
import { saveEstimation } from './lib/history'
import type { EstimationFormData, EstimationResult, HistoryEntry } from './types/estimation'

type View = 'form' | 'report' | 'pitch' | 'simulate' | 'history'

export default function App() {
  const [view, setView] = useState<View>('form')
  const [result, setResult] = useState<EstimationResult | null>(null)
  const [formData, setFormData] = useState<EstimationFormData | null>(null)
  const [formInitial, setFormInitial] = useState<EstimationFormData | null>(null)

  function handleSubmit(data: EstimationFormData) {
    const res = computeEstimation(data)
    setFormData(data)
    setResult(res)
    saveEstimation(data, res)   // Feature C : sauvegarde auto (photos exclues)
    setView('report')
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }

  function handleNewEstimation() {
    setResult(null)
    setFormData(null)
    setFormInitial(null)
    setView('form')
  }

  // Feature C : rouvrir le formulaire pré-rempli
  function handleReEdit(entry: HistoryEntry) {
    setFormInitial(entry.formData)
    setResult(null)
    setFormData(null)
    setView('form')
  }

  // Feature C : régénérer le rapport depuis l'historique
  function handleViewFromHistory(entry: HistoryEntry) {
    const res = computeEstimation(entry.formData)
    setFormData(entry.formData)
    setResult(res)
    setView('report')
    window.scrollTo({ top: 0 })
  }

  if (view === 'history') {
    return <HistoryPage onBack={handleNewEstimation} onReEdit={handleReEdit} onViewReport={handleViewFromHistory} />
  }

  if (result && formData) {
    if (view === 'pitch') {
      return <PitchView result={result} formData={formData} onBack={() => setView('report')} onFullReport={() => setView('report')} />
    }
    if (view === 'simulate') {
      return <Simulator formData={formData} onBack={() => setView('report')} />
    }
    return (
      <EstimationReport
        result={result}
        formData={formData}
        onBack={handleNewEstimation}
        onPitch={() => setView('pitch')}
        onSimulate={() => setView('simulate')}
      />
    )
  }

  return <EstimationForm onSubmit={handleSubmit} initialData={formInitial} onHistory={() => setView('history')} />
}
