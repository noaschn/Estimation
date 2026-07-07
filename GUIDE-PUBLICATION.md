# Publier l'outil d'estimation en ligne (gratuit) — guide pas à pas

Tout est déjà préparé dans ce dossier : le code est sécurisé (plus de clé
en clair), protégé par mot de passe, et un dépôt Git est déjà créé.
Il te reste 3 étapes, environ 20 minutes, 0 €.

---

## Étape 1 — Mettre le code sur GitHub (avec GitHub Desktop)

1. Crée un compte gratuit sur **github.com** (si tu n'en as pas).
2. Télécharge **GitHub Desktop** : https://desktop.github.com → installe-le
   et connecte-toi avec ton compte.
3. Dans GitHub Desktop : menu **File → Add Local Repository…**
   → clique **Choose…** et sélectionne le dossier
   `Desktop/Clef d'azur/Biens/Haut de villa balet` → **Add Repository**.
4. Clique le bouton bleu **Publish repository**.
   - Name : `azurkeys-estimation`
   - ⚠️ Coche bien **"Keep this code private"**
   - Clique **Publish Repository**.

C'est fait : ton code est sur GitHub, en privé. Tes photos et ta clé
OpenAI ne sont PAS dedans (elles sont exclues automatiquement).

---

## Étape 2 — Déployer sur Render (hébergement gratuit)

1. Va sur **render.com** → **Get Started** → choisis
   **"Sign in with GitHub"** (ça connecte les deux comptes).
2. Sur le tableau de bord : bouton **New +** → **Blueprint**.
3. Sélectionne le dépôt **azurkeys-estimation** → **Connect**.
   Render lit tout seul le fichier `render.yaml` du dossier.
4. Il te demande 2 valeurs :
   - **OPENAI_API_KEY** : ouvre le fichier caché `.env` dans le dossier
     (ou demande-moi, je te la redonne) et colle la clé `sk-proj-…`
   - **APP_PASSWORD** : invente le mot de passe qui protégera l'outil.
5. Clique **Apply**. Le déploiement prend 3-5 minutes.

Ton logiciel est en ligne à l'adresse :
**https://azurkeys-estimation.onrender.com**
(l'adresse exacte s'affiche en haut de la page du service)

Ouvre-la : la page noire "Azurkeys Properties · Accès réservé" te
demande ton mot de passe, puis tu arrives sur l'outil complet.

---

## Étape 3 — À savoir au quotidien

- **Mise en veille** : le plan gratuit endort l'app après 15 min sans
  visite. Le premier chargement du jour prend ~50 secondes, ensuite
  c'est instantané. (Si un jour ça t'agace : plan payant 7 $/mois, ou
  Railway que tu utilises déjà.)
- **Mettre à jour l'outil** : après chaque modification du code sur ton
  Mac, ouvre GitHub Desktop → écris un petit résumé en bas à gauche →
  **Commit to main** → bouton **Push origin**. Render redéploie tout
  seul en 3 minutes.
- **En local, rien ne change** : `python3 estimation_app.py` fonctionne
  toujours (sans mot de passe, la clé est lue depuis le fichier `.env`).

---

## ⚠️ Recommandation sécurité (une fois, 2 minutes)

Ta clé OpenAI était écrite dans le code depuis le début. Par prudence :
1. Va sur **platform.openai.com/api-keys**
2. Supprime l'ancienne clé, crée-en une nouvelle
3. Remplace-la dans le fichier `.env` (sur ton Mac) ET dans
   Render → ton service → **Environment** → `OPENAI_API_KEY`.
