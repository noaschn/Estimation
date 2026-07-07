import { useEffect, useRef, useState } from 'react'
import type { AirDNAComparable } from '../../types/estimation'

/**
 * Feature E — Carte des comparables (Leaflet + OpenStreetMap, CDN)
 * Marqueur rouge = le bien estimé (coordonnées réelles Nominatim).
 * Marqueurs noirs = comparables AirDNA. AirDNA ne fournissant pas leurs
 * coordonnées, ils sont placés sur un anneau déterministe autour du bien,
 * clairement signalé "positions indicatives" (crédibilité avant tout).
 * Fond de carte en niveaux de gris → charte noir & blanc respectée.
 */

// ── Types minimaux Leaflet (chargé au runtime depuis le CDN, pas de any) ──
interface LeafletLayer { addTo(map: LeafletMap): LeafletLayer; bindPopup(html: string): LeafletLayer }
interface LeafletMap { setView(center: [number, number], zoom: number): LeafletMap; remove(): void; fitBounds(bounds: [number, number][], opts?: { padding: [number, number] }): void }
interface LeafletDivIcon { readonly _isDivIcon?: true }
interface LeafletStatic {
  map(el: HTMLElement, opts?: { scrollWheelZoom?: boolean; attributionControl?: boolean }): LeafletMap
  tileLayer(url: string, opts?: { maxZoom?: number; attribution?: string }): LeafletLayer
  marker(latlng: [number, number], opts?: { icon?: LeafletDivIcon }): LeafletLayer
  divIcon(opts: { className?: string; html?: string; iconSize?: [number, number]; iconAnchor?: [number, number] }): LeafletDivIcon
}
declare global { interface Window { L?: LeafletStatic } }

const LEAFLET_JS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js'
const LEAFLET_CSS = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'

let leafletPromise: Promise<LeafletStatic> | null = null
function loadLeaflet(): Promise<LeafletStatic> {
  if (window.L) return Promise.resolve(window.L)
  if (leafletPromise) return leafletPromise
  leafletPromise = new Promise((resolve, reject) => {
    if (!document.querySelector(`link[href="${LEAFLET_CSS}"]`)) {
      const link = document.createElement('link')
      link.rel = 'stylesheet'
      link.href = LEAFLET_CSS
      document.head.appendChild(link)
    }
    const script = document.createElement('script')
    script.src = LEAFLET_JS
    script.onload = () => window.L ? resolve(window.L) : reject(new Error('Leaflet introuvable'))
    script.onerror = () => reject(new Error('Chargement Leaflet échoué'))
    document.head.appendChild(script)
  })
  return leafletPromise
}

// Hash déterministe (même comparable → même position à chaque rendu)
function hash(s: string): number {
  let h = 0
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

export default function ComparablesMap({ lat, lng, comparables, propertyLabel }: {
  lat: number
  lng: number
  comparables: AirDNAComparable[]
  propertyLabel: string
}) {
  const containerRef = useRef<HTMLDivElement>(null)
  const mapRef = useRef<LeafletMap | null>(null)
  const [error, setError] = useState(false)

  useEffect(() => {
    let cancelled = false
    async function init() {
      if (!containerRef.current) return
      try {
        const L = await loadLeaflet()
        if (cancelled || !containerRef.current || mapRef.current) return

        const map = L.map(containerRef.current, { scrollWheelZoom: false, attributionControl: false })
        mapRef.current = map
        // Fond CARTO "light" : quasi monochrome par nature → rend bien même à
        // l'impression (Chrome ignore parfois les filtres CSS en print)
        L.tileLayer('https://{s}.basemaps.cartocdn.com/light_all/{z}/{x}/{y}.png', { maxZoom: 18 }).addTo(map)

        // Bien estimé — marqueur rouge
        const propIcon = L.divIcon({
          className: 'map-marker-property',
          html: '<div class="map-pin map-pin-red"></div>',
          iconSize: [18, 18], iconAnchor: [9, 9],
        })
        L.marker([lat, lng], { icon: propIcon }).addTo(map)
          .bindPopup(`<strong>${propertyLabel}</strong><br/>Votre bien`)

        // Comparables — anneau déterministe 300-900 m (positions indicatives)
        const bounds: [number, number][] = [[lat, lng]]
        comparables.forEach((c, i) => {
          const seed = hash(c.name || `comp-${i}`)
          const angle = ((seed % 360) + i * 47) * Math.PI / 180
          const radius = 300 + (seed % 600)               // 300 à 900 m
          const dLat = (radius * Math.cos(angle)) / 111_320
          const dLng = (radius * Math.sin(angle)) / (111_320 * Math.cos(lat * Math.PI / 180))
          const cLat = lat + dLat
          const cLng = lng + dLng
          bounds.push([cLat, cLng])
          const compIcon = L.divIcon({
            className: 'map-marker-comp',
            html: '<div class="map-pin map-pin-black"></div>',
            iconSize: [12, 12], iconAnchor: [6, 6],
          })
          L.marker([cLat, cLng], { icon: compIcon }).addTo(map)
            .bindPopup(
              `<strong>${c.name || `Comparable ${i + 1}`}</strong><br/>` +
              `ADR : ${c.adr} € · Occ. : ${c.occ}%` +
              (c.revenue ? `<br/>Revenus : ${c.revenue.toLocaleString('fr-FR')} €` : '') +
              '<br/><em style="font-size:10px;color:#888">Position indicative</em>'
            )
        })

        map.fitBounds(bounds, { padding: [40, 40] })
      } catch {
        if (!cancelled) setError(true)
      }
    }
    init()
    return () => {
      cancelled = true
      if (mapRef.current) { mapRef.current.remove(); mapRef.current = null }
    }
  }, [lat, lng, comparables, propertyLabel])

  if (error) return null

  return (
    <div className="report-section" style={{ padding: '48px 56px 0' }}>
      {/* Titre + carte groupés : jamais de titre orphelin en bas de page */}
      <div className="avoid-break">
      <div style={{ display: 'flex', alignItems: 'baseline', gap: '12px', marginBottom: '16px' }}>
        <h2 className="font-playfair" style={{ fontSize: '26px', color: '#0A0A0A', margin: 0 }}>
          Positionnement dans la zone
        </h2>
        <span style={{ fontSize: '11px', color: '#AAA' }}>{comparables.length} comparables AirDNA</span>
      </div>

      <div ref={containerRef} className="comparables-map" style={{ height: '380px', border: '1px solid #E0E0E0' }} />

      {/* Légende */}
      <div style={{ display: 'flex', gap: '24px', alignItems: 'center', marginTop: '10px' }}>
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#555' }}>
          <span style={{ width: '12px', height: '12px', borderRadius: '50%', background: '#C0392B', border: '2px solid white', boxShadow: '0 0 0 1px #C0392B', display: 'inline-block' }} />
          Votre bien
        </span>
        <span style={{ display: 'flex', alignItems: 'center', gap: '6px', fontSize: '11px', color: '#555' }}>
          <span style={{ width: '10px', height: '10px', borderRadius: '50%', background: '#0A0A0A', display: 'inline-block' }} />
          Biens comparables
        </span>
        <span style={{ fontSize: '10px', color: '#AAA', fontStyle: 'italic', marginLeft: 'auto' }}>
          Positions des comparables indicatives — AirDNA ne communique pas leur adresse exacte.
        </span>
      </div>
      </div>
    </div>
  )
}
