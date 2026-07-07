# PROMPT FABLE 5 — Outil d'estimation locative Azurkeys Properties

## MISSION

Tu reprends un projet en cours : un outil d'estimation locative premium pour **Azurkeys Properties**, conciergerie haut de gamme sur la Côte d'Azur. L'outil existe en deux versions parallèles :
- **Flask** (`estimation_app.py`) — backend Python, génère des PDFs ReportLab
- **React/Vite/TypeScript** (`estimation-web/`) — frontend moderne, rendu rapport HTML + impression A4

Ton rôle : continuer le développement, corriger les problèmes restants, et implémenter les **idées d'expansion** listées ci-dessous pour maximiser la valeur métier de l'outil.

---

## CONTEXTE MÉTIER

**Azurkeys Properties** utilise cet outil pour convaincre des propriétaires de lui confier la gestion de leur bien en location courte durée (Airbnb/Booking). Le rapport produit est remis en main propre ou envoyé par email au propriétaire avant signature du mandat.

**Contrainte critique :** Les estimations doivent être **réalistes et fiables**. Trop hautes → les clients ne bookent pas → le propriétaire perd confiance. Trop basses → le propriétaire ne signe pas. La crédibilité du chiffre est la valeur #1 de cet outil.

**Charte graphique STRICTE :** Noir `#0A0A0A` et blanc `#F5F5F0` uniquement. Zéro couleur (pas de doré, pas de bleu, pas de vert). Typographie : Playfair Display (titres), Cormorant Garamond (sous-titres italiques), Inter (corps). Style editorial premium, minimaliste, luxe.

---

## ARCHITECTURE ACTUELLE

### Stack technique
```
/Haut de villa balet/
├── estimation_app.py          # Flask 5050 — backend Python + PDF ReportLab
├── estimation-web/            # React 18 + Vite 5 + TypeScript + Tailwind v3
│   ├── src/
│   │   ├── App.tsx            # Router simple : form → rapport
│   │   ├── index.css          # Variables CSS + print A4
│   │   ├── types/
│   │   │   └── estimation.ts  # Tous les types TypeScript
│   │   ├── lib/
│   │   │   └── estimationEngine.ts  # Moteur déterministe + computeEstimation()
│   │   └── components/
│   │       ├── EstimationForm/index.tsx    # Formulaire 6 étapes
│   │       └── EstimationReport/index.tsx  # Rapport imprimable A4
│   ├── vite.config.ts         # Proxy → Flask :5050
│   └── package.json           # React 19, jsPDF, html2canvas, lucide-react
```

### Routes Flask disponibles
- `GET  /` → App HTML
- `POST /calculate` → estimation déterministe (JSON)
- `POST /extract-airdna` → extraction PDF AirDNA (PyMuPDF)
- `POST /generate-description` → description IA bien (OpenAI)
- `POST /geocode` → proxy Nominatim → validation adresse + distance mer
- `POST /market-research` → GPT-4o-mini → ADR/occ/rev par saison
- `POST /generate` → génération PDF ReportLab complet

### Clé OpenAI (déjà intégrée dans Flask)
```
sk-proj-[CLÉ RETIRÉE — voir fichier .env]
```

---

## MOTEUR D'ESTIMATION — FONCTIONNEMENT EXACT

### 1. Catégorisation du bien
Le bien est classé dans 6 catégories selon surface/chambres/capacité/standing/piscine :
`studio` | `appartement_standard` | `appartement_premium` | `maison` | `villa` | `villa_luxe`

### 2. Score d'optimisation (0-100)
```
Base: 45
+ Standing:    Luxe+18, Premium+12, Haut de gamme+6, Daté-8, Basique-18
+ Photos:      Pro+10, Semi-pro+4, Amateur-5
+ Piscine:     Privée+11, Collective+4
+ Vue:         Mer panoramique+13, Mer+9, Montagne+4
+ Distance mer: ≤100m +10, ≤200m +8, ≤500m +5, ≤1000m +2
+ AC+3, Wifi+2, Parking privé/garage+3, Extérieur≠aucun+3
+ Cuisine haut de gamme +3
+ Rénovation: ≤2ans +6, ≤5ans +4, ≤10ans +2
+ Capacité: ≥8 +3, ≥6 +1
```

### 3. Benchmarks prix haute saison (P50/P70/P85 en €/nuit)
```typescript
studio:               [85, 115, 155]
appartement_standard: [130, 190, 280]
appartement_premium:  [190, 300, 440]
maison:               [260, 420, 640]
villa:                [520, 820, 1250]
villa_luxe:           [1200, 2000, 3800]
```

### 4. Multiplicateurs prix
- Standing: Luxe×1.45, Premium×1.28, Haut de gamme×1.10, Daté×0.87, Basique×0.80
- Vue: Mer pano×1.38, Mer×1.20, Montagne×1.06
- Piscine privée ×1.25, collective ×1.08
- Localisation: Cannes/Monaco/Saint-Tropez ×1.18, Nice/Antibes ×1.10
- Distance mer: ≤100m ×1.40, ≤200m ×1.22, ≤500m ×1.08, ≤1000m ×1.03
- Combo premium (Luxe + Vue mer + Piscine privée + ≤200m mer) : ×1.20 supplémentaire

### 5. Blend de données
Quand AirDNA est disponible :
- Prix = 60% moteur + 40% (ADR AirDNA × 1.40)
- Revenus = 50% moteur + 50% AirDNA rev_annuels
- Occupation = ratio AirDNA global / calcul moteur, appliqué à toutes les saisons

Quand recherche marché IA (GPT) disponible :
- Même logique de blend, données GPT utilisées comme sanity check

### 6. Scénario optimisé
- Prix boost: ×(1.20 + (1-score_normalisé)×0.30)
- Occ boost: +(10 + (1-score_normalisé)×8) points de %

---

## CE QUI EST DÉJÀ FAIT ✓

**Formulaire 6 étapes :**
- Étape 1: Contact (nom, email, téléphone)
- Étape 2: Localisation + géovalidation Nominatim (badge ✓ adresse reconnue + distance mer auto)
- Étape 3: Caractéristiques du bien (surface, chambres, vue, extérieur)
- Étape 4: Prestations (piscine, parking, équipements, standing, standing)
- Étape 5: AirDNA (upload PDF → extraction automatique des 12 comparables) + Recherche marché IA auto
- Étape 6: Photos (drag-and-drop, clic pour définir la couverture, réorganisation)

**Rapport A4 :**
- Couverture noire (Playfair Display, photo clip-path, KPIs)
- Bloc Azurkeys présentation
- 3 cartes saisons (basse/moyenne/haute) avec prix WE + nuits
- Projections 2 cartes (Actuelle vs Optimisée +X%)
- Fourchettes marché P50/P70/P85
- Tableau comparables AirDNA (si disponibles)
- Galerie photos (jusqu'à 6 en grille 3×2)
- Score d'optimisation avec barre + gain annuel
- Impression via window.print() → A4 propre (CSS @media print)

**Backend Flask :**
- Moteur déterministe Python (identique au moteur TypeScript)
- Extraction AirDNA via PyMuPDF (regex entre marqueurs ADR\n et "+ N additional")
- PDF ReportLab 8 pages (ancienne version pour la Flask app)
- Route /market-research → GPT-4o-mini → JSON structuré
- Route /geocode → proxy Nominatim

---

## BUGS DÉJÀ CORRIGÉS (NE PAS RÉINTRODUIRE)

1. `import type` déplacé au top de estimationEngine.ts
2. `wOccOpt` utilisait `totalNights` au lieu de `optNights` → taux d'occupation optimisé faux
3. Inputs number : `num(v, fallback)` pour éviter NaN
4. Keys React stables dans PhotoStep
5. Spread AirDNA sécurisé : `{...(p.airdna ?? {} as AirDNAData), ...}`
6. Revenue comparables affiché correctement
7. `@import` Google Fonts placé avant `@tailwind` dans index.css
8. `emptyOutDir: false` dans vite.config.ts (évite EPERM sur le dossier dist)

---

## IDÉES D'EXPANSION — PRIORITÉ HAUTE

### A. Simulateur de revenus interactif (page dédiée)
Ajouter une page `/simulate` dans le rapport React qui permet au propriétaire de déplacer des sliders en temps réel et voir l'impact sur les revenus :
- Slider standing (Daté → Luxe)
- Slider distance mer (2000m → 100m)
- Toggle piscine privée
- Toggle photos pro
- → Le revenu annuel se recalcule instantanément
- But : montrer concrètement ce que vaut chaque investissement

### B. Vue "Pitch rapide" — 1 page condensée
Une version ultra-compacte du rapport (1 page A4 ou 1 écran) avec seulement :
- Le revenu estimé (très grand, impossible à manquer)
- Le potentiel optimisé avec le badge +X%
- Les 3 prix saisonniers
- Le gain annuel si Azurkeys gère
- CTA : "Signez le mandat de gestion"
Parfait pour envoyer en SMS ou email avant un RDV.

### C. Historique des estimations (localStorage)
Sauvegarder les 10 dernières estimations en localStorage :
- Liste cliquable dans une page `/history`
- Chaque entrée : nom client, ville, bien, revenu estimé, date
- Bouton "Ré-éditer" pour rouvrir le formulaire pré-rempli
- Bouton "Télécharger le rapport"
Ne nécessite aucun backend.

### D. ROI investisseur
Pour les propriétaires qui envisagent d'acheter pour louer. Ajouter un bloc optionnel au rapport :
- Inputs : Prix d'achat, apport, taux crédit, frais notaire, budget travaux
- Output : rentabilité brute, nette, cashflow mensuel, durée de récupération
- Affichage : tableau sur 10 ans avec revenus locatifs cumulés vs coût total
Algorithme purement front-end, aucun backend.

### E. Carte des comparables
Quand AirDNA fournit des comparables, les afficher sur une carte Leaflet (OpenStreetMap, gratuit) :
- Marqueur rouge = le bien estimé
- Marqueurs noirs = comparables AirDNA
- Popup sur chaque comparable : nom, ADR, taux occ
- Légende : position relative du bien par rapport aux concurrents
Librairie : Leaflet.js depuis CDN (déjà autorisé dans l'env).

### F. Recommandations IA personnalisées
Ajouter une section au rapport "Plan d'action" générée par GPT :
- Flask route `/recommendations` → prompt GPT avec score + points forts/faibles
- Output : 3-5 actions concrètes classées par ROI (ex: "Photos pro → +8% revenus", "Équipement piscine gonflable → +4%")
- Format : liste numérotée avec estimation du gain en % et du coût approximatif
- S'affiche dans le rapport comme une section "Optimisations recommandées"

### G. Comparaison multi-biens
Permettre de générer 2-3 estimations côte à côte :
- Bouton "Comparer avec un autre bien" sur l'écran rapport
- Ouvre un formulaire simplifié (juste les données clés)
- Vue comparative tableau : Bien A vs Bien B vs Bien C
- Utile pour les propriétaires qui ont plusieurs biens

### H. Mode démo / template
Remplir automatiquement le formulaire avec des données de démonstration :
- Bouton "Charger une démo" sur la page d'accueil du formulaire
- 3 templates prédéfinis : "Appartement Port Saint-Raphaël", "Villa avec piscine Cannes", "Studio Nice Vieux-Port"
- Permet de tester l'outil sans saisir les données
- Utile pour former les équipes

### I. Export Excel des données
Bouton "Exporter en Excel" sur le rapport :
- Feuille 1 : données du bien + paramètres
- Feuille 2 : projections détaillées semaine par semaine sur 12 mois
- Feuille 3 : comparables AirDNA
- Feuille 4 : ROI sur 10 ans (si renseigné)
Librairie : SheetJS (xlsxjs) côté React, aucun backend.

### J. Génération de description Airbnb IA
Depuis le rapport, bouton "Générer la description Airbnb" :
- Appelle la route Flask `/generate-description` existante
- Affiche une description en FR + EN
- Bouton "Copier" pour chaque langue
- S'affiche en modal dans le rapport
Utilise l'OpenAI key déjà intégrée.

---

## IDÉES D'EXPANSION — PRIORITÉ MOYENNE

### K. Score avec détail visuel
Remplacer la simple barre de score par une araignée (radar chart) avec 6 axes :
- Prix, Occupation, Localisation, Standing, Équipements, Photos
- Deux courbes : état actuel (gris) vs potentiel optimisé (noir)
- Librairie : D3.js ou Chart.js (Recharts déjà dans les deps)

### L. Alertes de prix "hors marché"
Si les prix calculés s'écartent de plus de 40% des données marché IA :
- Afficher un badge d'alerte jaune sur le rapport
- Message : "Prix inhabituellement élevé pour ce secteur — à valider"
- But : éviter de montrer un rapport avec des chiffres aberrants

### M. Timeline saisonnière visuelle
Dans le rapport, remplacer les 3 cartes saisons par une ligne du temps interactive :
- 12 mois visualisés horizontalement
- Couleur selon intensité (blanc → gris → noir foncé)
- Prix affiché au survol de chaque mois
- Très visuel pour les propriétaires

### N. Envoi par email depuis le rapport
Bouton "Envoyer au propriétaire" :
- Input email pré-rempli depuis le formulaire
- Ouvre le client mail natif avec `mailto:` + lien vers la version web du rapport
- Ou appel Flask route `/send-email` via SendGrid/Mailgun API

### O. Multi-langue
Bouton FR/EN dans la barre d'outils du rapport :
- Tous les textes traduits en anglais
- Utile pour les propriétaires étrangers (beaucoup sur la Côte d'Azur)
- Architecture i18n simple via un objet `{ fr: {...}, en: {...} }`

---

## INSTRUCTIONS TECHNIQUES POUR FABLE 5

### Contraintes à respecter absolument
1. **TypeScript strict** — pas de `any`, types explicites partout
2. **Zéro couleur** sauf noir/blanc — `#0A0A0A` pour le noir, `#F5F5F0` pour le fond, `#F9F9F7` pour les sections alternées
3. **Pas de Supabase** — pas de base de données distante, tout en local/localStorage
4. **Flask doit rester léger** — pas de dépendances lourdes, les librairies manquantes sont auto-installées au démarrage
5. **Rapport = imprimable A4** via `window.print()` avec `@media print` CSS, PAS html2canvas
6. **Vite 5** (pas Vite 6) — incompatibilité connue avec rolldown sur macOS arm64
7. **Tailwind v3** avec PostCSS, pas le plugin `@tailwindcss/vite`

### Ordre de priorité recommandé
1. Stabiliser ce qui existe (tests manuels, edge cases)
2. Implémenter **F** (recommandations IA) — valeur métier immédiate
3. Implémenter **A** (simulateur sliders) — outil de closing puissant
4. Implémenter **C** (historique) — gain de temps quotidien
5. Implémenter **B** (pitch 1 page) — version commerciale condensée
6. Implémenter **E** (carte comparables) — différenciant visuel fort

### Pattern à suivre pour chaque nouvelle feature React
```typescript
// 1. Types dans src/types/estimation.ts
// 2. Logique pure dans src/lib/ (testable sans UI)
// 3. Composant dans src/components/NomFeature/index.tsx
// 4. Wiring dans App.tsx
// 5. Route Flask si appel backend nécessaire
```

### Pattern Flask pour nouvelles routes
```python
@app.route('/nouvelle-route', methods=['POST'])
def nouvelle_route():
    d = request.get_json() or {}
    # validation
    # traitement
    # toujours retourner {'ok': True/False, ...données}
    return jsonify({'ok': True, ...})
```

---

## DONNÉES DE TEST RÉELLES

Pour tester avec un vrai bien :
```
Bien : Haut de villa Balet
Adresse : [à compléter]
Ville : Saint-Raphaël
Type : Villa (5 chambres, 10 voyageurs)
Vue : Mer
Piscine : Privée
Distance mer : ~800m
Standing : Haut de gamme
Rénovation : 2022
```

---

## LANCEMENT DU PROJET

```bash
# Terminal 1 — Flask
cd ~/Desktop/Clef\ d\'azur/Biens/Haut\ de\ villa\ balet
python3 estimation_app.py
# → http://localhost:5050

# Terminal 2 — React
cd ~/Desktop/Clef\ d\'azur/Biens/Haut\ de\ villa\ balet/estimation-web
npm run dev
# → http://localhost:5173
```

---

## ÉTAT AU MOMENT DE CE HANDOFF

- ✅ TypeScript compile sans erreur (`npx tsc --noEmit` → EXIT:0)
- ✅ Flask tourne et répond sur :5050
- ✅ Formulaire 6 étapes fonctionnel
- ✅ Géovalidation Nominatim opérationnelle
- ✅ Recherche marché IA intégrée (arrive à l'étape 5)
- ✅ AirDNA PDF extraction (12 comparables)
- ✅ Rapport A4 imprimable
- ✅ Export PDF via window.print()
- ⚠️ `dist/` ancien peut avoir des problèmes de permissions → `emptyOutDir: false` contourne ça
- ⚠️ Port 5173 peut être pris → Vite bascule sur 5174 automatiquement

---

*Handoff généré le 6 juillet 2026 — Azurkeys Properties × Claude Cowork*
