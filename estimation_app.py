"""
AZURKEYS PROPERTIES — Outil d'Estimation Locative v2
Lancement : python3 estimation_app.py → http://localhost:5050
En production (Render) : gunicorn estimation_app:app
"""
import io, json, os, webbrowser, threading, base64, re, sys, subprocess

# ── Chargement du fichier .env (clé OpenAI, mot de passe) ─────────
# Le .env reste sur ta machine (jamais publié sur GitHub). Sur Render,
# ces valeurs viennent des "Environment Variables" du tableau de bord.
def _load_env():
    env_path = os.path.join(os.path.dirname(os.path.abspath(__file__)), '.env')
    if os.path.exists(env_path):
        with open(env_path) as f:
            for line in f:
                line = line.strip()
                if line and not line.startswith('#') and '=' in line:
                    k, _, v = line.partition('=')
                    os.environ.setdefault(k.strip(), v.strip())
_load_env()

# ── Auto-install des dépendances manquantes ───────────────────────
def _ensure(pkg, import_name=None):
    name = import_name or pkg
    try:
        __import__(name)
    except ImportError:
        print(f"[setup] Installation de {pkg}...")
        subprocess.check_call([sys.executable, '-m', 'pip', 'install', pkg, '--quiet'])
        print(f"[setup] {pkg} installé ✓")

_ensure('pymupdf',    'fitz')
_ensure('pdfplumber', 'pdfplumber')
_ensure('pypdf',      'pypdf')

from flask import Flask, request, send_file, send_from_directory, render_template_string, jsonify, session, redirect
from reportlab.lib.pagesizes import A4
from reportlab.lib.units import mm
from reportlab.platypus import BaseDocTemplate, SimpleDocTemplate, PageTemplate, Frame, NextPageTemplate, Paragraph, Spacer, Table, TableStyle, HRFlowable, PageBreak
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_LEFT, TA_RIGHT
from reportlab.lib.utils import ImageReader

# Clé OpenAI : depuis .env (local) ou variables d'environnement (Render).
# JAMAIS écrite en clair dans le code.
OPENAI_KEY = os.environ.get('OPENAI_API_KEY', '')

def safe_int(v, default=0):
    try: return int(float(str(v).replace(',','').replace(' ','')))
    except: return default

app = Flask(__name__)
app.secret_key = os.environ.get('SECRET_KEY') or os.environ.get('APP_PASSWORD') or 'azurkeys-local'

# ─── ACCÈS PROTÉGÉ (outil interne) ────────────────────────────────
# Si APP_PASSWORD est défini (sur Render), un mot de passe est demandé.
# En local sans APP_PASSWORD : accès direct, comme avant.
APP_PASSWORD = os.environ.get('APP_PASSWORD', '')

LOGIN_HTML = """<!doctype html><html lang="fr"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Azurkeys · Accès</title>
<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:wght@400;600&family=Inter:wght@300;400&display=swap" rel="stylesheet">
<style>
body{margin:0;background:#0A0A0A;color:#F5F5F0;font-family:Inter,sans-serif;
display:flex;align-items:center;justify-content:center;min-height:100vh}
.box{text-align:center;padding:48px}
h1{font-family:'Playfair Display',serif;font-size:28px;font-weight:400;margin:0 0 4px}
p.sub{font-size:11px;letter-spacing:.3em;text-transform:uppercase;color:rgba(255,255,255,.4);margin:0 0 40px}
input{background:transparent;border:none;border-bottom:1px solid rgba(255,255,255,.3);
color:#F5F5F0;font-size:15px;padding:10px 0;width:260px;outline:none;text-align:center;font-family:Inter}
input:focus{border-bottom-color:#F5F5F0}
button{margin-top:28px;background:#F5F5F0;color:#0A0A0A;border:none;padding:12px 36px;
font-size:11px;letter-spacing:.25em;text-transform:uppercase;cursor:pointer;display:block;margin-left:auto;margin-right:auto}
.err{color:#C0392B;font-size:12px;margin-top:16px;min-height:16px}
</style></head><body><div class="box">
<h1>Azurkeys Properties</h1><p class="sub">Estimation locative · Accès réservé</p>
<form method="post"><input type="password" name="password" placeholder="Mot de passe" autofocus>
<button type="submit">Entrer</button><div class="err">{{ error }}</div></form>
</div></body></html>"""

@app.before_request
def _guard():
    if not APP_PASSWORD:
        return
    if request.path == '/login' or session.get('auth') is True:
        return
    return redirect('/login')

@app.route('/login', methods=['GET', 'POST'])
def login():
    error = ''
    if request.method == 'POST':
        if request.form.get('password', '') == APP_PASSWORD:
            session['auth'] = True
            session.permanent = True
            return redirect('/')
        error = 'Mot de passe incorrect'
    return render_template_string(LOGIN_HTML, error=error)

# ─── DETERMINISTIC ESTIMATION ENGINE ─────────────────────────────
# H = (P50, P70, P85) ADR haute saison ; M_r / B_r = ratio moy/bas
# n_H/M/B = nuits disponibles par saison ; o_H/M/B = taux d'occupation
BENCHMARKS = {
    'studio':               {'H':(80,110,145),  'M_r':.65,'B_r':.45,'n_H':75,'n_M':90,'n_B':110,'o_H':.82,'o_M':.68,'o_B':.42},
    'appartement_standard': {'H':(120,165,220), 'M_r':.65,'B_r':.45,'n_H':75,'n_M':90,'n_B':110,'o_H':.80,'o_M':.65,'o_B':.40},
    'appartement_premium':  {'H':(180,250,340), 'M_r':.65,'B_r':.45,'n_H':75,'n_M':90,'n_B':110,'o_H':.82,'o_M':.68,'o_B':.40},
    'maison':               {'H':(250,380,540), 'M_r':.60,'B_r':.40,'n_H':72,'n_M':88,'n_B':100,'o_H':.78,'o_M':.63,'o_B':.35},
    'villa':                {'H':(450,700,1050),'M_r':.55,'B_r':.35,'n_H':68,'n_M':82,'n_B':90, 'o_H':.75,'o_M':.58,'o_B':.30},
    'villa_luxe':           {'H':(900,1400,2200),'M_r':.50,'B_r':.30,'n_H':65,'n_M':78,'n_B':85,'o_H':.72,'o_M':.55,'o_B':.28},
}
CITY_MULT = {
    'Monaco':1.60,'Saint-Tropez':1.45,'Cannes':1.30,
    'Antibes':1.15,'Juan-les-Pins':1.10,'Nice':1.10,
    'Sainte-Maxime':1.05,'Saint-Raphaël':1.00,'Fréjus':0.92,
}
PRICE_FLOORS = {
    'studio':(50,35,25),'appartement_standard':(80,55,35),
    'appartement_premium':(120,80,50),'maison':(150,100,60),
    'villa':(300,180,100),'villa_luxe':(600,350,180),
}

def is_partie_villa(t):
    """Haut/rez de villa, partie de villa → pas une villa entière."""
    t = (t or '').lower()
    return any(k in t for k in ('haut de villa', 'rez de villa', 'partie de villa', 'étage de villa', 'bas de villa'))

def map_type_bien(t):
    t = t.lower()
    if 'studio' in t: return 'studio'
    # Partie de villa : benchmark maison au maximum (voyageur ne loue pas la villa entière)
    if is_partie_villa(t): return 'maison'
    if 'villa' in t: return 'villa'
    if 'maison' in t: return 'maison'
    if 'penthouse' in t or 'duplex' in t or 't4' in t: return 'appartement_premium'
    if 't3' in t: return 'appartement_standard'
    return 'appartement_standard'

def calc_score(d):
    s = 50
    s += {'À rénover':-20,'Moyen':-10,'Bon':0,'Très bon':8,'Excellent':15}.get(d.get('etat','Bon'),0)
    vue = d.get('vue','')
    if 'directe' in vue: s += 15
    elif 'partielle' in vue: s += 8
    if d.get('piscine_priv'): s += 12
    if d.get('jacuzzi'): s += 5
    if d.get('clim'): s += 3
    surf = safe_int(d.get('superficie',60))
    s += (8 if surf>150 else 5 if surf>100 else 2 if surf>60 else 0)
    return max(0, min(100, s))

def engine_estimate(d):
    """Calcule 3 scénarios de revenus + prix saisonniers sans AirDNA."""
    key = map_type_bien(d.get('type_bien',''))
    b = BENCHMARKS[key]
    score = calc_score(d)
    city = CITY_MULT.get(d.get('ville','Saint-Raphaël'), 1.0)
    fh, fm, fb = PRICE_FLOORS[key]
    # Décote partie de villa (parité moteur React) : entrée/extérieurs partagés
    decote = 0.65 if is_partie_villa(d.get('type_bien','')) else 1.0

    results = []
    for i in range(3):  # 0=cons(P50), 1=réal(P70), 2=opti(P85)
        h = max(round(b['H'][i] * city * decote), fh)
        m = max(round(h * b['M_r']), fm)
        bx = max(round(h * b['B_r']), fb)
        rev = round(h*b['n_H']*b['o_H'] + m*b['n_M']*b['o_M'] + bx*b['n_B']*b['o_B'])
        results.append({'h':h,'m':m,'b':bx,'rev':rev})

    # Les 3 scénarios = toujours P50/P70/P85
    # Le score détermine les prix saisonniers affichés (quel tier de qualité)
    price_idx = 2 if score >= 70 else 1 if score >= 40 else 0
    r = results[price_idx]  # prix saisonniers selon qualité du bien

    total_n = b['n_H']+b['n_M']+b['n_B']
    occ_pon = (b['n_H']*b['o_H'] + b['n_M']*b['o_M'] + b['n_B']*b['o_B'])
    taux = round(occ_pon / total_n * 100)
    adr_m = round((r['h'] + r['m'] + r['b']) / 3)

    return {
        'prix_haute': r['h'],
        'prix_moy':   r['m'],
        'prix_basse': r['b'],
        'rev_cons':   results[0]['rev'],   # P50 — toujours conservateur
        'rev_real':   results[1]['rev'],   # P70 — toujours réaliste
        'rev_opti':   results[2]['rev'],   # P85 — toujours optimiste
        'adr':        adr_m,
        'taux_occ':   taux,
        'score':      score,
        'bench_key':  key,
    }

# ─── OPENAI HELPER ────────────────────────────────────────────────
def openai_complete(prompt, max_tokens=400):
    """Raises exceptions — callers must handle them and return error to client."""
    from openai import OpenAI
    client = OpenAI(api_key=OPENAI_KEY)
    r = client.chat.completions.create(
        model="gpt-4o-mini",
        messages=[{"role":"user","content":prompt}],
        max_tokens=max_tokens
    )
    return r.choices[0].message.content.strip()

# ─── ROUTES ───────────────────────────────────────────────────────
@app.route('/enhance', methods=['POST'])
def enhance():
    data = request.json
    field = data.get('field','')
    text = data.get('text','').strip()
    if not text:
        return jsonify({"error": "Texte vide"}), 400
    bien = data.get('bien','bien')
    ville = data.get('ville',"Côte d'Azur")
    prompt = f"""Tu es expert en copywriting immobilier luxe. Améliore ce texte pour un rapport d'estimation locative premium (conciergerie haut de gamme, Côte d'Azur).
Bien : {bien} à {ville}. Champ : {field}.
Texte : {text}
Règles : français impeccable, ton premium, 2-4 phrases max, percutant. Retourne UNIQUEMENT le texte amélioré."""
    try:
        result = openai_complete(prompt)
        return jsonify({"text": result})
    except Exception as e:
        return jsonify({"error": f"OpenAI: {str(e)[:200]}"}), 500

@app.route('/generate-description', methods=['POST'])
def generate_description():
    data = request.json
    bien = data.get('type_bien','bien')
    ville = data.get('ville','Saint-Raphaël')
    surf = data.get('superficie','')
    ch = data.get('nb_ch','')
    vue = data.get('vue','')
    points = data.get('points_forts','')
    prompt = f"""Rédige un paragraphe de présentation premium (4-5 phrases) pour un rapport d'estimation locative.
Bien : {bien} de {surf}m² à {ville}, {ch} chambres, {vue}. Points forts : {points}
Style : accrocheur, professionnel, haut de gamme. Commence directement, sans titre."""
    try:
        result = openai_complete(prompt, 300)
        return jsonify({"text": result})
    except Exception as e:
        return jsonify({"error": str(e)[:200]}), 500

@app.route('/calculate', methods=['POST'])
def calculate():
    d = request.json or {}
    # Convertir les booléens envoyés comme strings
    for k in ['piscine_priv','piscine_com','jacuzzi','sauna','hammam','clim','clim_rev']:
        v = d.get(k)
        if isinstance(v, str): d[k] = v.lower() in ('true','1','on')
    res = engine_estimate(d)
    return jsonify(res)

@app.route('/extract-airdna', methods=['POST'])
def extract_airdna():
    if 'pdf' not in request.files:
        return jsonify({"error":"Pas de fichier"}), 400
    f = request.files['pdf']
    pdf_bytes = f.read()
    text = ""
    extract_errors = []

    # Use fitz (PyMuPDF) - most reliable
    try:
        import fitz
        doc = fitz.open(stream=pdf_bytes, filetype="pdf")
        for page in doc:
            text += page.get_text() + "\n"
        print(f"[AirDNA] fitz OK — {len(text)} chars extraits")
    except Exception as e:
        extract_errors.append(f"fitz: {e}")
        print(f"[AirDNA] fitz ERREUR: {e}")

    # Fallback pdfplumber
    if not text.strip():
        try:
            import pdfplumber
            with pdfplumber.open(io.BytesIO(pdf_bytes)) as pdf:
                for page in pdf.pages:
                    t = page.extract_text()
                    if t: text += t + "\n"
            print(f"[AirDNA] pdfplumber OK — {len(text)} chars extraits")
        except Exception as e:
            extract_errors.append(f"pdfplumber: {e}")
            print(f"[AirDNA] pdfplumber ERREUR: {e}")

    # Fallback pypdf
    if not text.strip():
        try:
            import pypdf
            reader = pypdf.PdfReader(io.BytesIO(pdf_bytes))
            for page in reader.pages:
                t = page.extract_text()
                if t: text += t + "\n"
            print(f"[AirDNA] pypdf OK — {len(text)} chars extraits")
        except Exception as e:
            extract_errors.append(f"pypdf: {e}")
            print(f"[AirDNA] pypdf ERREUR: {e}")

    if not text.strip():
        err_detail = " | ".join(extract_errors) if extract_errors else "aucune lib disponible"
        print(f"[AirDNA] Échec total: {err_detail}")
        return jsonify({"error": f"PDF illisible — {err_detail}"}), 400

    # ── Extraction directe par regex (pas besoin d'OpenAI pour les chiffres) ──
    def find_num(patterns, txt, multiply=1):
        for pat in patterns:
            m = re.search(pat, txt, re.IGNORECASE)
            if m:
                raw = m.group(1).replace(',','').replace(' ','')
                try:
                    v = float(raw)
                    if 'K' in pat or ('k' in raw.lower()):
                        v *= 1000
                    return round(v * multiply)
                except: pass
        return 0

    # Detect currency and conversion rate
    usd = '$' in text
    eur_rate = 0.92 if usd else 1.0  # USD→EUR if AirDNA shows $

    # Extract key metrics
    rev_raw = find_num([r'\$?([\d,]+\.?\d*)[Kk]?\s*Projected\s*Revenue',
                        r'Projected\s*Revenue\s*\$?([\d,]+\.?\d*)[Kk]?',
                        r'\$?([\d,]+\.?\d*)[Kk]\s*(?:Projected|Annual)',
                        r'(?:Revenue|Revenus?)\D{0,20}?\$?([\d,.]+)[Kk]?'], text)
    # Try to find $15.6K pattern
    m = re.search(r'\$([\d.]+)K\s*\n?\s*Projected', text)
    if m: rev_raw = int(float(m.group(1)) * 1000)

    occ_raw = find_num([r'([\d.]+)%\s*\n?\s*Occupancy',
                        r'Occupancy\D{0,10}([\d.]+)%'], text)
    adr_raw = find_num([r'\$([\d.]+)\s*\n?\s*Average\s*Daily',
                        r'Average\s*Daily\s*Rate\D{0,10}\$([\d.]+)',
                        r'ADR\D{0,10}\$([\d.]+)'], text)
    if not adr_raw:
        m = re.search(r'\$([\d.]+)\s*Average\s*Daily', text)
        if m: adr_raw = int(float(m.group(1)))

    # Convert to EUR
    rev_eur = round(rev_raw * eur_rate) if rev_raw else 0
    adr_eur = round(adr_raw * eur_rate) if adr_raw else 0

    # Auto-calculate seasonal prices from ADR (Côte d'Azur seasonality)
    if adr_eur:
        prix_haute = round(adr_eur * 1.85)   # Jul-Aug peak
        prix_moy   = round(adr_eur * 1.20)   # Apr-Jun, Sep
        prix_basse = round(adr_eur * 0.65)   # Oct-Mar
    else:
        prix_haute = prix_moy = prix_basse = 0

    # RevPAN
    revpan = round(adr_eur * occ_raw / 100) if adr_eur and occ_raw else 0

    # ── Extraction des biens comparables ────────────────────────────
    comparables = []
    try:
        start_idx = text.find('ADR\n')
        end_idx   = text.find('+ ', start_idx)
        if start_idx != -1:
            section = text[start_idx + 4 : end_idx if end_idx != -1 else None].strip()
            data_pat = re.compile(r'\$([\d.]+)K\n(\d+)\n\$([\d.]+)K\n([\d.]+)%\n\$([\d.]+)')
            prev_end = 0
            for m in data_pat.finditer(section):
                before      = section[prev_end:m.start()]
                lines       = [l.strip() for l in before.split('\n') if l.strip()]
                title_lines = [l for l in lines if not re.match(r'^\d+(?:\.\d+)?$', l)]
                title       = title_lines[-1] if title_lines else 'Comparable'
                title       = re.sub(r'\s+\d+$', '', title).rstrip('…').strip()
                rev_eur_c   = round(float(m.group(3)) * 1000 * eur_rate)
                occ_c       = round(float(m.group(4)), 1)
                adr_eur_c   = round(float(m.group(5)) * eur_rate)
                comparables.append({
                    'name': title,
                    'adr':  adr_eur_c,
                    'occ':  occ_c,
                    'revenue': rev_eur_c,
                })
                prev_end = m.end()
    except Exception:
        pass

    result = {
        "adr": adr_eur,
        "taux_occ": int(occ_raw),
        "rev_annuels": rev_eur,
        "revpan": revpan,
        "prix_haute": prix_haute,
        "prix_moy": prix_moy,
        "prix_basse": prix_basse,
        "devise_source": "USD→EUR" if usd else "EUR",
        "comparables": comparables,
    }
    return jsonify(result)

@app.route('/geocode', methods=['GET'])
def geocode():
    """Proxy Nominatim → évite les problèmes CORS + User-Agent depuis le navigateur.
    BUG FIX : la query décodée par Flask (espaces, accents) doit être RE-encodée
    avant insertion dans l'URL Nominatim, sinon urllib lève InvalidURL.
    Chaîne de repli : adresse complète → sans CP → structurée → ville seule."""
    import urllib.request as ureq
    from urllib.parse import quote
    q = request.args.get('q', '').strip()
    if not q:
        return jsonify({'ok': False})

    headers = {'User-Agent': 'AzurkeysEstimation/1.0 contact@azurkeys.fr', 'Accept-Language': 'fr'}

    def nominatim(params):
        url = f"https://nominatim.openstreetmap.org/search?{params}&format=json&limit=3&countrycodes=fr&addressdetails=1"
        req = ureq.Request(url, headers=headers)
        with ureq.urlopen(req, timeout=8) as r:
            return json.loads(r.read())

    # Découper "adresse, ville, cp, France" envoyé par le front
    parts = [p.strip() for p in q.split(',') if p.strip() and p.strip().lower() != 'france']
    address = parts[0] if parts else q
    city    = parts[1] if len(parts) > 1 else ''
    cp      = parts[2] if len(parts) > 2 else ''

    attempts = [
        (f"q={quote(q)}", False),                                              # 1. requête complète
        (f"q={quote(f'{address}, {city}, France')}", False),                   # 2. sans code postal
        (f"street={quote(address)}&city={quote(city)}", False),                # 3. recherche structurée
        (f"q={quote(f'{cp} {city}, France' if cp else f'{city}, France')}", True),  # 4. ville seule (approximatif)
    ]

    data, approx = None, False
    try:
        for params, is_approx in attempts:
            if not params or params in ('q=', 'street=&city='):
                continue
            try:
                results = nominatim(params)
            except Exception:
                continue
            if results:
                data, approx = results, is_approx
                break
        if not data:
            return jsonify({'ok': False})
        item = data[0]
        addr = item.get('address', {})
        # Construire un label lisible
        parts = [p for p in [
            addr.get('road'), addr.get('suburb') or addr.get('neighbourhood'),
            addr.get('city') or addr.get('town') or addr.get('village'),
            addr.get('postcode'),
        ] if p]
        label = ', '.join(parts) if parts else item.get('display_name','')
        # Estimation grossière distance mer via lat/lon
        lat, lon = float(item['lat']), float(item['lon'])
        import math
        # Points côtiers de référence Côte d'Azur (approximatifs)
        coast_points = [
            (43.415, 6.768),  # Saint-Raphaël port
            (43.553, 7.012),  # Cannes plage
            (43.696, 7.266),  # Nice promenade
            (43.742, 7.422),  # Monaco
            (43.430, 6.737),  # Fréjus plage
        ]
        def haversine(lat1, lon1, lat2, lon2):
            R = 6371000
            dlat = math.radians(lat2-lat1); dlon = math.radians(lon2-lon1)
            a = math.sin(dlat/2)**2 + math.cos(math.radians(lat1))*math.cos(math.radians(lat2))*math.sin(dlon/2)**2
            return int(R * 2 * math.asin(math.sqrt(a)))
        dist_mer = min(haversine(lat, lon, clat, clon) for clat, clon in coast_points)
        return jsonify({'ok': True, 'label': label, 'lat': lat, 'lon': lon,
                        'distance_mer': dist_mer, 'approx': approx})
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)})


@app.route('/market-research', methods=['POST'])
def market_research():
    """Analyse marché Airbnb via GPT-4o-mini pour calibrer les prix"""
    import urllib.request as ureq
    d = request.get_json() or {}
    city         = d.get('city', 'Saint-Raphaël')
    postal_code  = d.get('postal_code', '')
    surface      = d.get('surface', 60)
    capacity     = d.get('capacity', 4)
    bedrooms     = d.get('bedrooms', 2)
    neighborhood = d.get('neighborhood', '')
    address      = d.get('address', '')
    property_kind= d.get('property_kind', 'Bien entier')
    view         = d.get('view', 'Aucune')
    pool         = d.get('pool', 'Aucune')
    dist_mer     = d.get('distance_beach', 500)
    standing     = d.get('standing', 'Standard')

    loc = f"{city} {postal_code}"
    if neighborhood:
        loc = f"quartier {neighborhood}, {loc}"
    if address:
        loc = f"{address}, {loc}"

    segment = f"{property_kind.lower()}, {bedrooms} chambres, {capacity} voyageurs, {surface} m²"

    prompt = f"""Tu es un expert Airbnb et revenue management spécialisé sur la Côte d'Azur française.
Estime les prix de location courte durée pour CE bien précis, dans SON micro-marché.

BIEN :
- Localisation exacte : {loc}
- Segment : {segment}
- Vue : {view} | Piscine : {pool} | Distance mer : {dist_mer} m
- Standing : {standing}

RÈGLES IMPORTANTES :
- Analyse le MICRO-marché : le quartier{f" {neighborhood}" if neighborhood else ""} et le segment exact ({segment}),
  PAS la moyenne de toute la ville de {city}. Un studio du centre et une villa du bord de mer
  n'ont rien en commun — tes chiffres doivent refléter ce segment précis uniquement.
- Si le bien est une partie de villa (haut/rez), applique la décote vs villa entière (~-30-40%%).
- Saison haute = juillet-août | moyenne = mai-juin + septembre | basse = octobre à avril
- Prix réalistes et bookables : ce rapport sert à convaincre un propriétaire, un chiffre
  invérifiable détruit la crédibilité. En cas de doute, choisis la fourchette basse.
- Dans "notes", mentionne le quartier et le segment analysés (pas de généralités sur la ville).

Réponds UNIQUEMENT avec ce JSON exact (aucun autre texte) :
{{"adr_haute":<entier>,"adr_moyenne":<entier>,"adr_basse":<entier>,"occ_haute":<entier 0-100>,"occ_moyenne":<entier 0-100>,"occ_basse":<entier 0-100>,"rev_annuel":<entier>,"positionnement":"<budget|standard|premium|luxe>","concurrence":"<faible|modéré|élevé>","notes":"<1-2 phrases sur le micro-marché quartier+segment en français>"}}"""

    try:
        headers_ai = {'Content-Type': 'application/json', 'Authorization': f'Bearer {OPENAI_KEY}'}
        payload = json.dumps({
            'model': 'gpt-4o-mini',
            'messages': [{'role': 'user', 'content': prompt}],
            'temperature': 0.2,
            'max_tokens': 350,
        }).encode()
        req = ureq.Request('https://api.openai.com/v1/chat/completions', data=payload, headers=headers_ai)
        with ureq.urlopen(req, timeout=20) as resp:
            result = json.loads(resp.read())
        text = result['choices'][0]['message']['content'].strip()
        m = re.search(r'\{[\s\S]*\}', text)
        if not m:
            return jsonify({'ok': False, 'error': 'Parse JSON failed'})
        data_out = json.loads(m.group())
        return jsonify({'ok': True, **data_out})
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)})


@app.route('/recommendations', methods=['POST'])
def recommendations():
    """Plan d'action IA : 3-5 optimisations concrètes classées par ROI (feature F)"""
    import urllib.request as ureq
    d = request.get_json() or {}
    score_val   = safe_int(d.get('score'), 50)
    city        = d.get('city', 'Saint-Raphaël')
    prop_type   = d.get('property_type', 'Appartement')
    surface     = safe_int(d.get('surface'), 60)
    bedrooms    = safe_int(d.get('bedrooms'), 2)
    standing    = d.get('standing', 'Standard')
    photo_q     = d.get('photo_quality', 'Amateur')
    pool        = d.get('pool', 'Aucune')
    view        = d.get('view', 'Aucune')
    dist_mer    = safe_int(d.get('distance_beach'), 500)
    has_ac      = bool(d.get('has_ac', False))
    kitchen     = d.get('kitchen_level', 'Standard')
    renov       = safe_int(d.get('renovation_year'), 2010)
    revenue     = safe_int(d.get('revenue'), 0)
    strengths   = d.get('strengths', '')

    prompt = f"""Tu es consultant en revenue management pour locations courte durée sur la Côte d'Azur.
Analyse ce bien et propose 3 à 5 actions d'optimisation concrètes, classées par ROI décroissant.

BIEN : {prop_type} · {surface} m² · {bedrooms} ch. · {city}
Score d'optimisation actuel : {score_val}/100
Standing : {standing} | Photos : {photo_q} | Piscine : {pool} | Vue : {view}
Distance mer : {dist_mer} m | Climatisation : {'oui' if has_ac else 'non'} | Cuisine : {kitchen}
Dernière rénovation : {renov} | Revenu annuel estimé : {revenue} €
Points forts déclarés : {strengths or 'non renseignés'}

Règles :
- Actions CONCRÈTES et actionnables (ex: photos professionnelles, ajout climatisation, literie hôtelière...)
- Gains en % réalistes et conservateurs (2-12% par action, jamais plus)
- Coût approximatif en euros (fourchette)
- Ne recommande PAS ce qui est déjà fait (ex: si photos pro déjà, ne pas le proposer)
- Priorise les actions à fort ROI (gain élevé / coût faible)

Réponds UNIQUEMENT avec ce JSON exact (aucun autre texte) :
{{"recommendations":[{{"action":"<titre court>","gain_percent":<nombre>,"cost":"<fourchette € ex: 300-500 €>","detail":"<1 phrase explicative en français>"}}]}}"""

    try:
        headers_ai = {'Content-Type': 'application/json', 'Authorization': f'Bearer {OPENAI_KEY}'}
        payload = json.dumps({
            'model': 'gpt-4o-mini',
            'messages': [{'role': 'user', 'content': prompt}],
            'temperature': 0.3,
            'max_tokens': 600,
        }).encode()
        req = ureq.Request('https://api.openai.com/v1/chat/completions', data=payload, headers=headers_ai)
        with ureq.urlopen(req, timeout=25) as resp:
            result = json.loads(resp.read())
        text = result['choices'][0]['message']['content'].strip()
        m = re.search(r'\{[\s\S]*\}', text)
        if not m:
            return jsonify({'ok': False, 'error': 'Parse JSON failed'})
        data_out = json.loads(m.group())
        recos = data_out.get('recommendations', [])
        # Sanity : borner les gains à 12%, max 5 recos
        clean = []
        for r in recos[:5]:
            try:
                clean.append({
                    'action': str(r.get('action', ''))[:80],
                    'gain_percent': max(1, min(12, safe_int(r.get('gain_percent'), 3))),
                    'cost': str(r.get('cost', 'n/c'))[:40],
                    'detail': str(r.get('detail', ''))[:200],
                })
            except Exception:
                continue
        if not clean:
            return jsonify({'ok': False, 'error': 'Aucune recommandation générée'})
        return jsonify({'ok': True, 'recommendations': clean})
    except Exception as e:
        return jsonify({'ok': False, 'error': str(e)})


@app.route('/generate', methods=['POST'])
def generate():
    d = {k: v for k, v in request.form.items()}
    for cb in ['piscine_priv','piscine_com','jacuzzi','sauna','hammam','barbecue','garage','velos',
               'clim','clim_rev','cheminee','lave_vaisselle','lave_linge','seche_linge','cave_vin',
               'nespresso','wifi','netflix','hifi','alarme','coffre','proche_golf','proche_casino',
               'proche_marina','proche_restau']:
        d[cb] = cb in request.form
    # Photos
    photos = []
    for k, f in request.files.items():
        if k.startswith('photo') and f.filename:
            photos.append(f.read())
    try:
        pdf = generer_pdf(d, photos)
        nom = d.get('nom','Client')
        ville = d.get('ville','CoteAzur')
        date = d.get('date_rapport','2026').replace('-','')
        return send_file(io.BytesIO(pdf), mimetype='application/pdf', as_attachment=True,
                         download_name=f"Estimation_Azurkeys_{nom}_{ville}_{date}.pdf")
    except Exception as e:
        import traceback
        return traceback.format_exc(), 500

# ─── INTERFACE ────────────────────────────────────────────────────
# En production, Flask sert l'interface React buildée (estimation-web/dist).
# Si le build n'existe pas (dev local avec `npm run dev`), l'ancienne
# interface intégrée reste disponible.
DIST_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), 'estimation-web', 'dist')

@app.route('/')
def index():
    if os.path.exists(os.path.join(DIST_DIR, 'index.html')):
        return send_from_directory(DIST_DIR, 'index.html')
    return render_template_string(HTML)

@app.route('/assets/<path:filename>')
def dist_assets(filename):
    return send_from_directory(os.path.join(DIST_DIR, 'assets'), filename)

@app.route('/<path:filename>')
def dist_root_files(filename):
    """Fichiers à la racine du build (favicon, manifest…) — 404 sinon."""
    fp = os.path.join(DIST_DIR, filename)
    if os.path.isfile(fp):
        return send_from_directory(DIST_DIR, filename)
    return 'Not found', 404

# ─── PDF GENERATION ───────────────────────────────────────────────
def generer_pdf(d, photos=[]):
    W_page, H_page = A4
    NOIR = colors.HexColor("#0A0A0A")
    BLANC = colors.white
    GRIS = colors.HexColor("#888888")
    GRIS_L = colors.HexColor("#F2F2F2")
    BORDER = colors.HexColor("#DDDDDD")
    MAR = 15*mm
    page_w = W_page - 2*MAR

    def ps(name, **kw):
        base = dict(fontName="Helvetica", fontSize=10, textColor=NOIR, leading=15, alignment=TA_LEFT)
        base.update(kw)
        return ParagraphStyle(name, **base)

    def noir_table(inner, pad=12):
        t = Table([[inner]], colWidths=[page_w])
        t.setStyle(TableStyle([
            ('BACKGROUND',(0,0),(-1,-1),NOIR),
            ('TOPPADDING',(0,0),(-1,-1),pad*mm),
            ('BOTTOMPADDING',(0,0),(-1,-1),pad*mm),
            ('LEFTPADDING',(0,0),(-1,-1),pad*mm),
            ('RIGHTPADDING',(0,0),(-1,-1),pad*mm),
        ]))
        return t

    def gris_table(inner, pad=8):
        t = Table([[inner]], colWidths=[page_w])
        t.setStyle(TableStyle([
            ('BACKGROUND',(0,0),(-1,-1),GRIS_L),
            ('TOPPADDING',(0,0),(-1,-1),pad*mm),
            ('BOTTOMPADDING',(0,0),(-1,-1),pad*mm),
            ('LEFTPADDING',(0,0),(-1,-1),pad*mm),
            ('RIGHTPADDING',(0,0),(-1,-1),pad*mm),
        ]))
        return t

    def section_header(txt):
        return [
            Spacer(1, 8*mm),
            Paragraph(txt, ps("sh", fontName="Helvetica-Bold", fontSize=22, textColor=NOIR, leading=26)),
            HRFlowable(width=page_w, thickness=1.5, color=NOIR, spaceAfter=2*mm),
            Paragraph(f'<i>{subtitles.get(txt,"")}</i>',
                      ps("shi", fontName="Times-Italic", fontSize=12, textColor=GRIS, leading=16)),
            Spacer(1, 5*mm),
        ]

    nom = f"{d.get('civilite','')} {d.get('prenom','')} {d.get('nom','')}".strip()
    ville = d.get('ville','Saint-Raphaël')
    bien_type = d.get('type_bien','Bien')
    surf = d.get('superficie','')
    nb_ch = d.get('nb_ch','')
    cap = d.get('capacite','')
    vue = d.get('vue','')

    # ── Moteur déterministe si les projections sont absentes / à 0 ──
    rev_real = safe_int(d.get('proj_real',0))
    adr      = safe_int(d.get('adr',0))
    taux     = safe_int(d.get('taux_occ',0))
    rev_cons = safe_int(d.get('proj_cons',0))
    rev_opti = safe_int(d.get('proj_opti',0))

    if not rev_real or not adr:
        est = engine_estimate(d)
        if not rev_real:
            rev_real = est['rev_real']
            rev_cons = est['rev_cons']
            rev_opti = est['rev_opti']
        if not adr:  adr  = est['adr']
        if not taux: taux = est['taux_occ']
        # Remplir aussi dans d pour que les prix saisonniers soient dispo
        for k in ('prix_haute','prix_moy','prix_basse'):
            if not safe_int(d.get(k,0)):
                d[k] = est[k]

    # ── Auto-calc prix saisonniers depuis ADR si toujours 0 ──
    ph = safe_int(d.get('prix_haute',0))
    pm = safe_int(d.get('prix_moy',0))
    pb = safe_int(d.get('prix_basse',0))
    if adr and not ph: ph = round(adr * 1.85)
    if adr and not pm: pm = round(adr * 1.20)
    if adr and not pb: pb = round(adr * 0.65)
    d['prix_haute'] = ph
    d['prix_moy']   = pm
    d['prix_basse']  = pb

    cm = safe_int(d.get('commission',20)) or 20
    net_cons = safe_int(d.get('net_cons',0))
    net_real = safe_int(d.get('net_real',0))
    net_opti = safe_int(d.get('net_opti',0))
    rev_actuel = safe_int(d.get('revenus_actuels',0)) * 12

    subtitles = {
        f"L'Attrait de {ville}": f"{ville}, une adresse recherchée sur la Côte d'Azur.",
        "Un Aperçu du Potentiel": f"Votre propriété à {ville} offre un cadre de vie privilégié et un potentiel locatif certain.",
        "Analyse Comparative du Marché": "Positionnement stratégique de votre bien face à la concurrence.",
        "Stratégie Tarifaire Optimale": "Une tarification dynamique pour maximiser vos revenus locatifs.",
        "Optimisation du Potentiel": "Des ajustements ciblés pour une valorisation accrue.",
        "Projections Financières": "Un potentiel de revenu annuel substantiel à exploiter.",
    }

    story = []

    def on_page(c, doc):
        p = doc.page
        if p == 1:
            # Full-bleed black cover — draw black rect over entire page (margins included)
            c.saveState()
            c.setFillColor(NOIR)
            c.rect(0, 0, W_page, H_page, fill=1, stroke=0)
            c.restoreState()
            return
        c.saveState()
        c.setFont("Helvetica", 7)
        c.setFillColor(GRIS)
        c.drawString(MAR, 8*mm, "AZURKEYS PROPERTIES — Estimation locative confidentielle")
        c.drawString(W_page/2 - 10, 8*mm, f"Page {p}/8")
        c.drawRightString(W_page - MAR, 8*mm, f"06.03.70.97.77 — azurkeysconciergerie.fr")
        c.restoreState()

    # ── PAGE 1 : COVER ─────────────────────────────────────────────
    # Full black cover with photo
    # pad=14mm × 2 = 28mm pris sur la largeur intérieure
    cover_inner_w = page_w - 28*mm

    cover_rows = []
    # ── Brand
    cover_rows.append(Paragraph("AZURKEYS PROPERTIES",
        ps("cl", fontName="Helvetica-Bold", fontSize=9, textColor=colors.HexColor("#555555"),
           alignment=TA_CENTER, spaceAfter=0)))
    cover_rows.append(Spacer(1, 8*mm))

    # ── Title AVANT la photo (comme l'ancienne version)
    cover_rows.append(Paragraph("Votre investissement locatif<br/>sur la Côte d'Azur.",
        ps("ct", fontName="Times-Roman", fontSize=30, textColor=BLANC,
           alignment=TA_CENTER, leading=36)))
    cover_rows.append(Spacer(1, 4*mm))
    cover_rows.append(Paragraph(f"<i>Rapport d'Estimation Premium – {ville}</i>",
        ps("cs", fontName="Times-Italic", fontSize=12, textColor=colors.HexColor("#888888"),
           alignment=TA_CENTER, leading=15)))
    cover_rows.append(Spacer(1, 8*mm))

    # ── Photo
    if photos:
        try:
            from PIL import Image as PILImage
            from reportlab.platypus import Image as RLImage
            img_data = photos[0]
            pil_img = PILImage.open(io.BytesIO(img_data)).convert('RGB')
            img_buf = io.BytesIO()
            pil_img.save(img_buf, format='JPEG', quality=85)
            img_buf.seek(0)
            max_w = cover_inner_w - 4*mm
            max_h = 90*mm
            iw, ih = pil_img.size
            ratio = min(max_w/iw, max_h/ih)
            rl_img = RLImage(img_buf, width=iw*ratio, height=ih*ratio)
            img_t = Table([[rl_img]], colWidths=[cover_inner_w])
            img_t.setStyle(TableStyle([
                ('ALIGN',(0,0),(-1,-1),'CENTER'),
                ('VALIGN',(0,0),(-1,-1),'MIDDLE'),
                ('TOPPADDING',(0,0),(-1,-1),0),
                ('BOTTOMPADDING',(0,0),(-1,-1),0),
                ('LEFTPADDING',(0,0),(-1,-1),0),
                ('RIGHTPADDING',(0,0),(-1,-1),0),
            ]))
            cover_rows.append(img_t)
            cover_rows.append(Spacer(1, 8*mm))
        except Exception:
            cover_rows.append(Spacer(1, 24*mm))
    else:
        cover_rows.append(Spacer(1, 24*mm))

    # ── 3 KPIs : Revenu estimé / Potentiel optimisé / Prix haute saison
    mw = cover_inner_w / 3
    metrics_inner = Table([
        [Paragraph(f"{rev_real:,} €/an".replace(",", " "),
                   ps("mv", fontName="Times-Roman", fontSize=22, textColor=BLANC, alignment=TA_CENTER, leading=26)),
         Paragraph(f"{rev_opti:,} €/an".replace(",", " "),
                   ps("mv2", fontName="Times-Roman", fontSize=22, textColor=BLANC, alignment=TA_CENTER, leading=26)),
         Paragraph(f"{ph} €/nuit",
                   ps("mv3", fontName="Times-Roman", fontSize=22, textColor=BLANC, alignment=TA_CENTER, leading=26))],
        [Paragraph("REVENU ESTIMÉ",    ps("ml",  fontSize=7, textColor=GRIS, alignment=TA_CENTER, leading=10)),
         Paragraph("POTENTIEL OPTIMISÉ", ps("ml2", fontSize=7, textColor=GRIS, alignment=TA_CENTER, leading=10)),
         Paragraph("PRIX HAUTE SAISON", ps("ml3", fontSize=7, textColor=GRIS, alignment=TA_CENTER, leading=10))],
    ], colWidths=[mw, mw, mw])
    metrics_inner.setStyle(TableStyle([
        ('LINEAFTER',(0,0),(1,-1),0.5,colors.HexColor("#333333")),
        ('TOPPADDING',(0,0),(-1,0),3*mm),
        ('BOTTOMPADDING',(0,1),(-1,-1),2*mm),
    ]))
    cover_rows.append(metrics_inner)
    cover_rows.append(Spacer(1, 6*mm))
    cover_rows.append(HRFlowable(width=cover_inner_w, thickness=0.3, color=colors.HexColor("#222222"), hAlign='CENTER'))
    cover_rows.append(Spacer(1, 4*mm))
    cover_rows.append(Paragraph(f"06.03.70.97.77  ·  azurkeysconciergerie.fr",
        ps("ci", fontSize=8, textColor=colors.HexColor("#555555"), alignment=TA_CENTER)))

    cover_inner = Table([[r] for r in cover_rows], colWidths=[cover_inner_w])
    story.append(noir_table(cover_inner, pad=14))
    story.append(PageBreak())

    # ── PAGE 2 : APERÇU DU POTENTIEL ───────────────────────────────
    story += section_header("Un Aperçu du Potentiel")

    # Description (AI or manual)
    desc = d.get('description_ia') or d.get('points_forts','')
    if desc:
        story.append(Paragraph(desc, ps("body", leading=17, fontSize=11)))
        story.append(Spacer(1, 6*mm))

    # Feature chips table
    chips = []
    if surf: chips.append(f"{surf} m² de surface")
    if nb_ch: chips.append(f"{nb_ch} chambres")
    if cap: chips.append(f"{cap} personnes max")
    if vue: chips.append(vue)
    if d.get('piscine_priv'): chips.append("Piscine privée")
    if d.get('piscine_com'): chips.append("Piscine commune")
    if d.get('jacuzzi'): chips.append("Jacuzzi / Spa")
    if d.get('parking'): chips.append(f"Parking ({d.get('parking')} place{'s' if int(d.get('parking',1))>1 else ''})")

    if chips:
        per_row = 3
        rows = [chips[i:i+per_row] for i in range(0, len(chips), per_row)]
        chip_data = []
        for row in rows:
            while len(row) < per_row: row.append("")
            chip_data.append([
                Paragraph(cell, ps(f"ch{j}", fontSize=11, alignment=TA_CENTER, leading=14))
                for j, cell in enumerate(row)
            ])
        chip_t = Table(chip_data, colWidths=[page_w/per_row]*per_row)
        chip_t.setStyle(TableStyle([
            ('BOX',(0,0),(-1,-1),0.5,BORDER),
            ('INNERGRID',(0,0),(-1,-1),0.5,BORDER),
            ('TOPPADDING',(0,0),(-1,-1),5*mm),
            ('BOTTOMPADDING',(0,0),(-1,-1),5*mm),
            ('ROWBACKGROUNDS',(0,0),(-1,-1),[BLANC, GRIS_L]),
            ('FONTNAME',(0,0),(-1,-1),'Helvetica-Bold'),
        ]))
        story.append(chip_t)
        story.append(Spacer(1, 6*mm))

    # Points forts box
    pts_raw = d.get('points_forts_ameliores') or d.get('points_forts','')
    if pts_raw:
        pts = [p.strip() for p in re.split(r'[,\n•\-]', pts_raw) if p.strip()]
        per = max(1,(len(pts)+1)//2)
        col1 = pts[:per]; col2 = pts[per:]
        while len(col1) > len(col2): col2.append("")

        pf_rows = [[Paragraph(f"· {col1[i]}" if col1[i] else "", ps(f"pf{i}", fontSize=10, leading=16)),
                    Paragraph(f"· {col2[i]}" if col2[i] else "", ps(f"pf2{i}", fontSize=10, leading=16))]
                   for i in range(len(col1))]
        pf_inner = Table([
            [Paragraph("Points forts", ps("pfh", fontName="Helvetica-Bold", fontSize=11, leading=14)),
             Paragraph("", ps("pfh2"))],
        ] + pf_rows, colWidths=[page_w/2 - 8*mm, page_w/2 - 8*mm])
        pf_inner.setStyle(TableStyle([
            ('TOPPADDING',(0,0),(-1,-1),4), ('BOTTOMPADDING',(0,0),(-1,-1),4),
            ('LEFTPADDING',(0,0),(-1,-1),0), ('RIGHTPADDING',(0,0),(-1,-1),0),
        ]))
        story.append(gris_table(pf_inner))

    story.append(PageBreak())

    # ── PAGE 3 : ATTRAIT DE LA VILLE ───────────────────────────────
    story += section_header(f"L'Attrait de {ville}")

    quartier = d.get('quartier','')
    if quartier:
        story.append(Paragraph(quartier, ps("qb", leading=17, fontSize=11)))
    else:
        desc_ville = f"{ville} séduit par ses plages, son port animé et son accès facile aux trésors de la Côte d'Azur. La demande locative y est constante, portée par une clientèle internationale et nationale exigeante."
        story.append(Paragraph(desc_ville, ps("dv", leading=17, fontSize=11)))
    story.append(Spacer(1, 6*mm))

    # Distance boxes
    dist_plage = d.get('dist_plage','—')
    dist_comm = d.get('dist_commerces','—')
    dist_nice = d.get('dist_nice','—')
    dw = (page_w - 4*mm)/3
    dt = Table([[
        Table([[Paragraph(f"{dist_plage} m" if str(dist_plage).isdigit() else str(dist_plage),
                          ps("dv1", fontName="Helvetica-Bold", fontSize=18, alignment=TA_CENTER, textColor=NOIR, leading=22))],
               [Paragraph("PLAGE", ps("dl1", fontSize=8, textColor=GRIS, alignment=TA_CENTER, leading=10))]],
              colWidths=[dw - 2*mm]),
        Table([[Paragraph(f"{dist_comm} m" if str(dist_comm).isdigit() else str(dist_comm),
                          ps("dv2", fontName="Helvetica-Bold", fontSize=18, alignment=TA_CENTER, textColor=NOIR, leading=22))],
               [Paragraph("COMMERCES", ps("dl2", fontSize=8, textColor=GRIS, alignment=TA_CENTER, leading=10))]],
              colWidths=[dw - 2*mm]),
        Table([[Paragraph(f"{dist_nice} km" if str(dist_nice).isdigit() else str(dist_nice),
                          ps("dv3", fontName="Helvetica-Bold", fontSize=18, alignment=TA_CENTER, textColor=NOIR, leading=22))],
               [Paragraph("AÉROPORT NICE", ps("dl3", fontSize=8, textColor=GRIS, alignment=TA_CENTER, leading=10))]],
              colWidths=[dw - 2*mm]),
    ]], colWidths=[dw, dw, dw])
    dt.setStyle(TableStyle([
        ('BOX',(0,0),(-1,-1),0.5,BORDER),
        ('INNERGRID',(0,0),(-1,-1),0.5,BORDER),
        ('TOPPADDING',(0,0),(-1,-1),6*mm),
        ('BOTTOMPADDING',(0,0),(-1,-1),6*mm),
        ('ROWBACKGROUNDS',(0,0),(-1,-1),[GRIS_L]),
    ]))
    story.append(dt)
    story.append(Spacer(1, 6*mm))

    # Market positioning box
    pos = d.get('positionnement_marche') or f"Ce bien est bien positionné pour attirer une clientèle haut de gamme recherchant un séjour premium sur la Côte d'Azur. Son emplacement et ses prestations en font un actif locatif attractif."
    pos_inner = Table([[Paragraph("Positionnement marché", ps("pmh", fontName="Helvetica-Bold", fontSize=10, textColor=BLANC))],
                       [Paragraph(pos, ps("pmb", fontSize=10, textColor=colors.HexColor("#CCCCCC"), leading=15))]],
                      colWidths=[page_w - 20*mm])
    story.append(noir_table(pos_inner))
    story.append(PageBreak())

    # ── PAGE 4 : ANALYSE MARCHÉ ─────────────────────────────────────
    story += section_header("Analyse Comparative du Marché")

    comps = [(d.get(f"c{i}n"), d.get(f"c{i}p"), d.get(f"c{i}o")) for i in range(1,13)]
    comps = [(n,p,o) for n,p,o in comps if n and str(n).strip()]

    # Fallback avec données marché si aucun comparable saisi
    if not comps:
        _bk2 = map_type_bien(d.get('type_bien',''))
        _b2  = BENCHMARKS[_bk2]
        _c   = CITY_MULT.get(ville, 1.0)
        comps = [
            (f"{bien_type} · Marché bas ({ville})",   round(_b2['H'][0]*_c), round(_b2['o_B']*100)),
            (f"{bien_type} · Marché médian ({ville})", round(_b2['H'][1]*_c), round(_b2['o_M']*100)),
            (f"{bien_type} · Top performer ({ville})", round(_b2['H'][2]*_c), round(_b2['o_H']*100)),
        ]
        story.append(Paragraph("Analyse basée sur les benchmarks du marché Côte d'Azur 2025-2026.",
                               ps("comp_note", fontSize=9, textColor=GRIS, leading=13, fontName="Times-Italic")))
        story.append(Spacer(1, 3*mm))

    if comps:
        hdr = [Paragraph(h, ps(f"ch{i}", fontName="Helvetica-Bold", fontSize=8, textColor=BLANC))
               for i,h in enumerate(["BIEN","PRIX/NUIT","TAUX OCC.","SCORE"])]
        crows = [hdr]
        for n,p,o in comps:
            score = ""
            if p and o:
                try: score = f"{min(100,int(float(o)))}%"
                except: score = ""
            crows.append([
                Paragraph(str(n), ps("cr1", fontSize=10, leading=13)),
                Paragraph(f"{p} €" if p else "—", ps("cr2", fontSize=10, alignment=TA_CENTER)),
                Paragraph(f"{o} %" if o else "—", ps("cr3", fontSize=10, alignment=TA_CENTER)),
                Paragraph(score, ps("cr4", fontSize=10, alignment=TA_CENTER, fontName="Helvetica-Bold")),
            ])
        cw = [page_w*.45, page_w*.2, page_w*.2, page_w*.15]
        ct = Table(crows, colWidths=cw)
        ct.setStyle(TableStyle([
            ('BACKGROUND',(0,0),(-1,0),NOIR),
            ('ROWBACKGROUNDS',(0,1),(-1,-1),[BLANC,GRIS_L]),
            ('TOPPADDING',(0,0),(-1,-1),5),('BOTTOMPADDING',(0,0),(-1,-1),5),
            ('LEFTPADDING',(0,0),(-1,-1),7),('RIGHTPADDING',(0,0),(-1,-1),7),
            ('GRID',(0,0),(-1,-1),0.3,BORDER),
            ('LINEABOVE',(0,0),(-1,0),0,NOIR),
        ]))
        story.append(ct)
        story.append(Spacer(1, 4*mm))
        story.append(Paragraph("L'étude des biens comparables révèle un marché dynamique. Votre bien se distingue par ses atouts et son potentiel d'optimisation significatif.",
                               ps("cmt", fontSize=10, textColor=GRIS, leading=14)))
        story.append(Spacer(1, 6*mm))

    # Season pricing boxes
    ph = d.get('prix_haute','—'); pm = d.get('prix_moy','—'); pb = d.get('prix_basse','—')
    spw = (page_w-4*mm)/3
    sp = Table([[
        Table([[Paragraph(f"{pb} €", ps("sp1", fontName="Times-Roman", fontSize=22, textColor=BLANC, alignment=TA_CENTER, leading=26))],
               [Paragraph("PRIX MOY. BASSE SAISON", ps("sl1", fontSize=7, textColor=GRIS, alignment=TA_CENTER, leading=9, spaceAfter=0))]],
              colWidths=[spw-2*mm]),
        Table([[Paragraph(f"{pm} €", ps("sp2", fontName="Times-Roman", fontSize=22, textColor=BLANC, alignment=TA_CENTER, leading=26))],
               [Paragraph("PRIX MOY. MOYENNE SAISON", ps("sl2", fontSize=7, textColor=GRIS, alignment=TA_CENTER, leading=9))]],
              colWidths=[spw-2*mm]),
        Table([[Paragraph(f"{ph} €", ps("sp3", fontName="Times-Roman", fontSize=22, textColor=BLANC, alignment=TA_CENTER, leading=26))],
               [Paragraph("PRIX MOY. HAUTE SAISON", ps("sl3", fontSize=7, textColor=GRIS, alignment=TA_CENTER, leading=9))]],
              colWidths=[spw-2*mm]),
    ]], colWidths=[spw, spw, spw])
    sp.setStyle(TableStyle([
        ('BACKGROUND',(0,0),(-1,-1),NOIR),
        ('LINEAFTER',(0,0),(1,-1),0.5,colors.HexColor("#333333")),
        ('TOPPADDING',(0,0),(-1,0),5*mm),('BOTTOMPADDING',(0,0),(-1,-1),5*mm),
    ]))
    story.append(sp)
    story.append(PageBreak())

    # ── PAGE 5 : STRATÉGIE TARIFAIRE ────────────────────────────────
    story += section_header("Stratégie Tarifaire Optimale")

    sw = (page_w-4*mm)/3
    def season_card(titre, periode, prix, occ, nuits, rev_saison):
        prix_v    = safe_int(prix) if prix and str(prix) not in ('—','0') else 0
        prix_str  = f"{prix_v} €" if prix_v else "—"
        prix_we   = f"WE : {round(prix_v*1.18)} €" if prix_v else ""
        occ_str   = f"{occ}%" if occ and str(occ)!='—' else "—"
        nuits_rev = f"{nuits} nuits · {rev_saison:,} €".replace(",", " ") if nuits and rev_saison else ""
        rows = [
            [Paragraph(titre, ps(f"sc{titre}", fontName="Helvetica-Bold", fontSize=11, textColor=BLANC, alignment=TA_CENTER))],
            [Paragraph(periode, ps(f"sper{titre}", fontSize=8, textColor=GRIS, alignment=TA_CENTER, leading=10))],
            [Spacer(1,4*mm)],
            [Paragraph(prix_str, ps(f"sv{titre}", fontName="Times-Roman", fontSize=26, textColor=BLANC, alignment=TA_CENTER, leading=30))],
            [Paragraph("PAR NUIT", ps(f"sl{titre}", fontSize=7, textColor=GRIS, alignment=TA_CENTER, leading=9))],
        ]
        if prix_we:
            rows.append([Paragraph(prix_we, ps(f"swe{titre}", fontSize=9, textColor=GRIS, alignment=TA_CENTER, leading=12))])
        rows += [
            [Spacer(1,3*mm)],
            [HRFlowable(width=sw-18*mm, thickness=0.5, color=colors.HexColor("#333"), hAlign='CENTER')],
            [Spacer(1,3*mm)],
            [Paragraph(occ_str, ps(f"so{titre}", fontName="Helvetica-Bold", fontSize=18, textColor=BLANC, alignment=TA_CENTER, leading=22))],
            [Paragraph("OCCUPATION", ps(f"soo{titre}", fontSize=7, textColor=GRIS, alignment=TA_CENTER, leading=9))],
        ]
        if nuits_rev:
            rows.append([Paragraph(nuits_rev, ps(f"snr{titre}", fontSize=8, textColor=GRIS, alignment=TA_CENTER, leading=11))])
        rows.append([Spacer(1,2*mm)])
        return Table(rows, colWidths=[sw-14*mm])

    # Nuits louées par saison depuis BENCHMARKS selon type du bien
    _bk = map_type_bien(d.get('type_bien',''))
    _b  = BENCHMARKS[_bk]
    bs_nuits = round(_b['n_B'] * _b['o_B'])   # nuits basse × occ basse
    ms_nuits = round(_b['n_M'] * _b['o_M'])   # nuits moy   × occ moy
    hs_nuits = round(_b['n_H'] * _b['o_H'])   # nuits haute × occ haute
    occ_bs   = round(_b['o_B'] * 100)
    occ_ms   = round(_b['o_M'] * 100)
    occ_hs   = round(_b['o_H'] * 100)

    # Revenus par saison
    rev_bs = round(safe_int(pb) * bs_nuits) if pb and pb != '—' else 0
    rev_ms = round(safe_int(pm) * ms_nuits) if pm and pm != '—' else 0
    rev_hs = round(safe_int(ph) * hs_nuits) if ph and ph != '—' else 0

    season_t = Table([[
        noir_table(season_card("Basse saison",  "Oct → Fév",   pb, occ_bs, bs_nuits, rev_bs)),
        noir_table(season_card("Moyenne saison","Mars → Juin",  pm, occ_ms, ms_nuits, rev_ms)),
        noir_table(season_card("Haute saison",  "Juil → Sept",  ph, occ_hs, hs_nuits, rev_hs)),
    ]], colWidths=[sw, sw, sw])
    season_t.setStyle(TableStyle([
        ('LEFTPADDING',(0,0),(-1,-1),2),('RIGHTPADDING',(0,0),(-1,-1),2),
    ]))
    story.append(season_t)
    story.append(Spacer(1, 5*mm))
    story.append(Paragraph("La saisonnalité est un facteur clé. Une approche dynamique, ajustant les tarifs en fonction de la demande et des événements locaux, permettra de capter la valeur maximale.",
                           ps("st_note", fontSize=10, textColor=GRIS, leading=14)))
    story.append(PageBreak())

    # ── PAGE 6 : OPTIMISATION ────────────────────────────────────────
    story += section_header("Optimisation du Potentiel")

    reco_raw = d.get('recommandations_ameliorees') or d.get('recommandations','')
    story.append(Paragraph("Pour transformer ce potentiel en revenus concrets, des actions précises sont nécessaires. Chaque amélioration contribue à l'attractivité du bien et à sa performance locative.",
                           ps("opt_intro", fontSize=11, leading=17)))
    story.append(Spacer(1, 5*mm))

    if reco_raw:
        recos = [r.strip() for r in re.split(r'[\n,]') if r.strip()] if not reco_raw else [r.strip() for r in reco_raw.split('\n') if r.strip()]
        impacts = ["+1 500 €", "+2 000 €", "+1 000 €", "+500 €"]
        for i, reco in enumerate(recos[:6]):
            if not reco: continue
            num_cell = Table([[Paragraph(str(i+1), ps(f"rn{i}", fontName="Helvetica-Bold", fontSize=14,
                                                      textColor=NOIR, alignment=TA_CENTER))]], colWidths=[12*mm])
            num_cell.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,-1),GRIS_L),
                                          ('TOPPADDING',(0,0),(-1,-1),4),('BOTTOMPADDING',(0,0),(-1,-1),4)]))
            impact_str = impacts[i] if i < len(impacts) else ""
            reco_row = Table([[
                num_cell,
                Paragraph(reco, ps(f"rt{i}", fontName="Helvetica-Bold", fontSize=10, leading=14)),
                Paragraph(impact_str, ps(f"ri{i}", fontName="Helvetica-Bold", fontSize=11, textColor=NOIR, alignment=TA_RIGHT))
            ]], colWidths=[16*mm, page_w - 60*mm, 44*mm])
            reco_row.setStyle(TableStyle([
                ('BOX',(0,0),(-1,-1),0.5,BORDER),
                ('TOPPADDING',(0,0),(-1,-1),5),('BOTTOMPADDING',(0,0),(-1,-1),5),
                ('LEFTPADDING',(0,0),(-1,-1),5),('RIGHTPADDING',(0,0),(-1,-1),5),
                ('VALIGN',(0,0),(-1,-1),'MIDDLE'),
            ]))
            story.append(reco_row)
            story.append(Spacer(1, 3*mm))
    else:
        for i, (reco, impact) in enumerate([
            ("Shooting photo professionnel", "+2 000 €/an"),
            ("Optimisation de l'annonce et du titre", "+1 500 €/an"),
            ("Tarification dynamique en temps réel", "+3 000 €/an"),
        ]):
            num_cell = Table([[Paragraph(str(i+1), ps(f"dn{i}", fontName="Helvetica-Bold", fontSize=14,
                                                      textColor=NOIR, alignment=TA_CENTER))]], colWidths=[12*mm])
            num_cell.setStyle(TableStyle([('BACKGROUND',(0,0),(-1,-1),GRIS_L),
                                          ('TOPPADDING',(0,0),(-1,-1),4),('BOTTOMPADDING',(0,0),(-1,-1),4)]))
            reco_row = Table([[
                num_cell,
                Paragraph(reco, ps(f"drt{i}", fontName="Helvetica-Bold", fontSize=10, leading=14)),
                Paragraph(impact, ps(f"dri{i}", fontName="Helvetica-Bold", fontSize=11, alignment=TA_RIGHT))
            ]], colWidths=[16*mm, page_w - 60*mm, 44*mm])
            reco_row.setStyle(TableStyle([
                ('BOX',(0,0),(-1,-1),0.5,BORDER),
                ('TOPPADDING',(0,0),(-1,-1),5),('BOTTOMPADDING',(0,0),(-1,-1),5),
                ('LEFTPADDING',(0,0),(-1,-1),5),('RIGHTPADDING',(0,0),(-1,-1),5),
                ('VALIGN',(0,0),(-1,-1),'MIDDLE'),
            ]))
            story.append(reco_row)
            story.append(Spacer(1, 3*mm))

    # Photo grid (si photos supplémentaires)
    if len(photos) > 1:
        story.append(PageBreak())
        story.append(Paragraph("AZURKEYS PROPERTIES",
            ps("ph_lbl", fontName="Helvetica-Bold", fontSize=9, textColor=GRIS, spaceAfter=4)))
        story.append(Paragraph("Photos du bien", ps("ph_title", fontName="Helvetica-Bold", fontSize=22, textColor=NOIR, leading=26)))
        story.append(HRFlowable(width=page_w, thickness=1.5, color=NOIR, spaceAfter=5*mm))
        from reportlab.platypus import Image as RLImage
        from PIL import Image as PILImage
        ph_rows = []
        ph_row = []
        for img_data in photos[1:5]:
            try:
                pil = PILImage.open(io.BytesIO(img_data)).convert('RGB')
                buf = io.BytesIO(); pil.save(buf, 'JPEG', quality=80); buf.seek(0)
                iw, ih = pil.size
                tw = page_w/2 - 3*mm; th = 55*mm
                ratio = min(tw/iw, th/ih)
                rl = RLImage(buf, width=iw*ratio, height=ih*ratio)
                ph_row.append(rl)
            except:
                ph_row.append(Paragraph("", ps("emp")))
            if len(ph_row) == 2:
                ph_rows.append(ph_row); ph_row = []
        if ph_row:
            while len(ph_row) < 2: ph_row.append(Paragraph("", ps("emp2")))
            ph_rows.append(ph_row)
        if ph_rows:
            ph_t = Table(ph_rows, colWidths=[page_w/2 - 2*mm, page_w/2 - 2*mm])
            ph_t.setStyle(TableStyle([('TOPPADDING',(0,0),(-1,-1),3),('BOTTOMPADDING',(0,0),(-1,-1),3),
                                       ('LEFTPADDING',(0,0),(-1,-1),3),('RIGHTPADDING',(0,0),(-1,-1),3)]))
            story.append(ph_t)

    story.append(PageBreak())

    # ── PAGE 7 : PROJECTIONS ─────────────────────────────────────────
    story += section_header("Projections Financières")

    # ── 2 grandes cartes : Estimation actuelle vs Potentiel optimisé ──
    pw2 = (page_w - 4*mm) / 2
    pct_gain = round((rev_opti - rev_real) / rev_real * 100) if rev_real else 0
    adr_moy  = round((ph + pm + pb) / 3) if ph and pm and pb else adr

    left_card = Table([
        [Paragraph("ESTIMATION ACTUELLE",
                   ps("lc_lbl", fontSize=8, textColor=GRIS, alignment=TA_CENTER, leading=10, fontName="Helvetica-Bold"))],
        [Spacer(1,4*mm)],
        [Paragraph(f"{rev_real:,} €".replace(",", " "),
                   ps("lc_v", fontName="Times-Roman", fontSize=32, textColor=NOIR, alignment=TA_CENTER, leading=36))],
        [Paragraph(f"par an · moy. {adr} €/nuit",
                   ps("lc_s", fontSize=9, textColor=GRIS, alignment=TA_CENTER, leading=13))],
        [Spacer(1,4*mm)],
    ], colWidths=[pw2-8*mm])

    right_card = Table([
        [Paragraph("POTENTIEL OPTIMISÉ",
                   ps("rc_lbl", fontSize=8, textColor=BLANC, alignment=TA_CENTER, leading=10, fontName="Helvetica-Bold"))],
        [Spacer(1,4*mm)],
        [Paragraph(f"{rev_opti:,} €".replace(",", " "),
                   ps("rc_v", fontName="Times-Roman", fontSize=32, textColor=BLANC, alignment=TA_CENTER, leading=36))],
        [Paragraph(f"par an · moy. {ph} €/nuit",
                   ps("rc_s", fontSize=9, textColor=GRIS, alignment=TA_CENTER, leading=13))],
        [Spacer(1,4*mm)],
    ], colWidths=[pw2-8*mm])

    proj_t = Table([[left_card, right_card]], colWidths=[pw2, pw2])
    proj_t.setStyle(TableStyle([
        ('BACKGROUND',(1,0),(1,-1),NOIR),
        ('BOX',(0,0),(0,-1),1,BORDER),
        ('TOPPADDING',(0,0),(-1,-1),7*mm),('BOTTOMPADDING',(0,0),(-1,-1),7*mm),
        ('LEFTPADDING',(0,0),(-1,-1),4*mm),('RIGHTPADDING',(0,0),(-1,-1),4*mm),
    ]))
    story.append(proj_t)
    story.append(Spacer(1, 2*mm))
    if pct_gain > 0:
        story.append(Paragraph(f"+{pct_gain}% de revenus supplémentaires avec une gestion Azurkeys optimisée.",
                               ps("pct_note", fontSize=9, textColor=GRIS, leading=13, fontName="Times-Italic")))
    story.append(Spacer(1, 5*mm))

    # ── Position sur le marché (P50 / P70 / P85) ─────────────────────
    mpw = (page_w-4*mm)/3
    p50 = rev_cons
    p70 = rev_real
    p85 = rev_opti
    mp_inner = Table([[
        Table([[Paragraph(f"{p50:,} €".replace(",", " "),
                          ps("mp1", fontName="Helvetica-Bold", fontSize=16, textColor=NOIR, alignment=TA_CENTER))],
               [Paragraph("MARCHÉ BAS (P50)", ps("mpl1", fontSize=7, textColor=GRIS, alignment=TA_CENTER, leading=9))]],
              colWidths=[mpw-8*mm]),
        Table([[Paragraph(f"{p70:,} €".replace(",", " "),
                          ps("mp2", fontName="Helvetica-Bold", fontSize=16, textColor=NOIR, alignment=TA_CENTER))],
               [Paragraph("MARCHÉ MÉDIAN (P70)", ps("mpl2", fontSize=7, textColor=GRIS, alignment=TA_CENTER, leading=9))]],
              colWidths=[mpw-8*mm]),
        Table([[Paragraph(f"{p85:,} €".replace(",", " "),
                          ps("mp3", fontName="Helvetica-Bold", fontSize=16, textColor=NOIR, alignment=TA_CENTER))],
               [Paragraph("TOP PERFORMERS (P85)", ps("mpl3", fontSize=7, textColor=GRIS, alignment=TA_CENTER, leading=9))]],
              colWidths=[mpw-8*mm]),
    ]], colWidths=[mpw, mpw, mpw])
    mp_inner.setStyle(TableStyle([
        ('INNERGRID',(0,0),(-1,-1),0.5,BORDER),
        ('TOPPADDING',(0,0),(-1,-1),5*mm),('BOTTOMPADDING',(0,0),(-1,-1),5*mm),
        ('LEFTPADDING',(0,0),(-1,-1),4*mm),('RIGHTPADDING',(0,0),(-1,-1),4*mm),
    ]))
    mp_title = Table([
        [Paragraph("⬛  Position sur le marché",
                   ps("mpt", fontName="Helvetica-Bold", fontSize=10, textColor=NOIR))],
        [mp_inner],
    ], colWidths=[page_w - 8*mm])
    mp_box = Table([[mp_title]], colWidths=[page_w])
    mp_box.setStyle(TableStyle([
        ('BACKGROUND',(0,0),(-1,-1),GRIS_L),
        ('BOX',(0,0),(-1,-1),0.5,BORDER),
        ('TOPPADDING',(0,0),(-1,-1),4*mm),('BOTTOMPADDING',(0,0),(-1,-1),4*mm),
        ('LEFTPADDING',(0,0),(-1,-1),4*mm),('RIGHTPADDING',(0,0),(-1,-1),4*mm),
    ]))
    story.append(mp_box)

    base_rev = rev_actuel if rev_actuel > 0 else rev_cons
    manque = rev_opti - base_rev
    if manque > 500:
        story.append(Spacer(1, 5*mm))
        alert_inner = Table([
            [Paragraph(f"Manque à gagner estimé : {manque:,} €/an".replace(",", " "),
                       ps("al1", fontName="Helvetica-Bold", fontSize=10, textColor=NOIR))],
            [Paragraph(f"Avec une gestion optimisée par Azurkeys, votre bien peut générer jusqu'à {round(manque/rev_opti*100) if rev_opti else 0}% de revenus supplémentaires.",
                       ps("al2", fontSize=9, textColor=GRIS, leading=13))]
        ], colWidths=[page_w - 16*mm])
        alert = Table([[alert_inner]], colWidths=[page_w])
        alert.setStyle(TableStyle([
            ('BACKGROUND',(0,0),(-1,-1),GRIS_L),
            ('BOX',(0,0),(-1,-1),1.5,BORDER),
            ('TOPPADDING',(0,0),(-1,-1),5*mm),('BOTTOMPADDING',(0,0),(-1,-1),5*mm),
            ('LEFTPADDING',(0,0),(-1,-1),5*mm),('RIGHTPADDING',(0,0),(-1,-1),5*mm),
        ]))
        story.append(alert)

    story.append(PageBreak())

    # ── PAGE 8 : CTA ─────────────────────────────────────────────────
    formule = {15:"Essentiel",20:"Performance",25:"Prestige"}.get(cm,"Performance")
    cta_rows = [
        Spacer(1, 8*mm),
        Paragraph("AZURKEYS PROPERTIES", ps("cta_lbl", fontName="Helvetica-Bold", fontSize=9,
                  textColor=colors.HexColor("#666"), alignment=TA_CENTER)),
        Spacer(1, 6*mm),
        Paragraph("Votre Investissement,<br/>Notre Expertise",
                  ps("cta_t", fontName="Times-Roman", fontSize=28, textColor=BLANC,
                     alignment=TA_CENTER, leading=34)),
        Spacer(1, 4*mm),
        Paragraph(f"<i>Libérez le plein potentiel de votre propriété à {ville}.</i>",
                  ps("cta_s", fontName="Times-Italic", fontSize=13, textColor=GRIS,
                     alignment=TA_CENTER, leading=17)),
        Spacer(1, 6*mm),
        HRFlowable(width=40*mm, thickness=0.5, color=colors.HexColor("#333"), hAlign='CENTER'),
        Spacer(1, 6*mm),
        Paragraph(f"Formule {formule} · {cm}% sur les revenus générés",
                  ps("cta_f", fontSize=10, textColor=colors.HexColor("#888"), alignment=TA_CENTER)),
        Spacer(1, 5*mm),
        Paragraph("CONTACTEZ-NOUS POUR UNE STRATÉGIE DE GESTION PERSONNALISÉE →",
                  ps("cta_btn", fontName="Helvetica-Bold", fontSize=9, textColor=BLANC,
                     alignment=TA_CENTER, leading=13)),
        Spacer(1, 6*mm),
        Paragraph("06.03.70.97.77  ·  azurkeysconciergerie.fr",
                  ps("cta_c", fontSize=10, textColor=colors.HexColor("#888"), alignment=TA_CENTER)),
        Spacer(1, 4*mm),
        Paragraph(f"Rapport préparé par {d.get('conseiller','Noa Souchon')}  ·  {d.get('date_rapport','')}",
                  ps("cta_d", fontSize=8, textColor=colors.HexColor("#555"), alignment=TA_CENTER)),
        Spacer(1, 8*mm),
    ]
    cta_inner = Table([[r] for r in cta_rows], colWidths=[page_w - 24*mm])
    story.append(noir_table(cta_inner, pad=14))

    # Build
    buf = io.BytesIO()
    doc = SimpleDocTemplate(buf, pagesize=A4,
                            leftMargin=MAR, rightMargin=MAR,
                            topMargin=12*mm, bottomMargin=14*mm)
    doc.build(story, onFirstPage=on_page, onLaterPages=on_page)
    buf.seek(0)
    return buf.read()


# ─── HTML FRONTEND ────────────────────────────────────────────────
HTML = r"""<!DOCTYPE html>
<html lang="fr">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>Azurkeys · Estimation</title>
<link href="https://fonts.googleapis.com/css2?family=Playfair+Display:ital,wght@0,400;0,600;1,400&family=Inter:wght@300;400;500;600&display=swap" rel="stylesheet">
<style>
*{margin:0;padding:0;box-sizing:border-box;}
:root{--noir:#0A0A0A;--blanc:#FFFFFF;--gris:#888888;--bg:#F7F7F7;--border:#E0E0E0;}
body{font-family:'Inter',sans-serif;background:var(--blanc);color:var(--noir);display:flex;min-height:100vh;}
.sidebar{width:280px;min-height:100vh;background:var(--noir);padding:48px 32px;display:flex;flex-direction:column;position:fixed;left:0;top:0;bottom:0;}
.logo-name{font-family:'Playfair Display',serif;font-size:22px;color:var(--blanc);letter-spacing:3px;}
.logo-sub{font-size:9px;letter-spacing:4px;color:#555;text-transform:uppercase;margin-top:6px;margin-bottom:48px;}
.step-item{display:flex;align-items:center;padding:9px 0;opacity:.3;transition:opacity .2s;cursor:default;}
.step-item.done{opacity:.5;}
.step-item.active{opacity:1;}
.step-num{width:26px;height:26px;border:1px solid #333;display:flex;align-items:center;justify-content:center;font-size:10px;color:#666;margin-right:12px;flex-shrink:0;transition:all .2s;}
.step-item.active .step-num{background:var(--blanc);color:var(--noir);border-color:var(--blanc);}
.step-item.done .step-num{background:#1a1a1a;border-color:#1a1a1a;color:#777;}
.step-item.done .step-num::after{content:'✓';}
.step-item.done .step-num span{display:none;}
.step-label{font-size:10px;letter-spacing:2px;text-transform:uppercase;color:#555;}
.step-item.active .step-label{color:var(--blanc);}
.progress-track{height:1px;background:#222;margin-top:32px;}
.progress-fill{height:1px;background:var(--blanc);transition:width .4s ease;}
.progress-text{font-size:9px;color:#444;letter-spacing:2px;margin-top:8px;text-transform:uppercase;}
.main{margin-left:280px;flex:1;padding:60px 80px;max-width:860px;}
.step-panel{display:none;}
.step-panel.active{display:block;animation:fi .3s ease;}
@keyframes fi{from{opacity:0;transform:translateY(6px);}to{opacity:1;transform:translateY(0);}}
.eyebrow{font-size:10px;letter-spacing:3px;text-transform:uppercase;color:var(--gris);margin-bottom:10px;}
.step-title{font-family:'Playfair Display',serif;font-size:34px;font-weight:400;line-height:1.2;margin-bottom:6px;}
.step-sub{font-size:13px;color:#aaa;margin-bottom:40px;line-height:1.6;}
.g{display:grid;gap:28px;}
.g2{grid-template-columns:1fr 1fr;}
.g3{grid-template-columns:1fr 1fr 1fr;}
.g4{grid-template-columns:1fr 1fr 1fr 1fr;}
.g-full{grid-column:1/-1;}
.f{display:flex;flex-direction:column;}
.f label{font-size:9px;letter-spacing:2px;text-transform:uppercase;color:var(--gris);margin-bottom:8px;font-weight:600;}
.f input,.f select,.f textarea{border:none;border-bottom:1px solid var(--border);padding:10px 0;font-family:'Inter',sans-serif;font-size:14px;color:var(--noir);background:transparent;outline:none;transition:border-color .2s;width:100%;border-radius:0;-webkit-appearance:none;}
.f input:focus,.f select:focus,.f textarea:focus{border-bottom-color:var(--noir);}
.f textarea{resize:vertical;min-height:70px;line-height:1.6;}
.f select{cursor:pointer;background-image:url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='8' viewBox='0 0 12 8'%3E%3Cpath d='M1 1l5 5 5-5' stroke='%23888' fill='none' stroke-width='1.5'/%3E%3C/svg%3E");background-repeat:no-repeat;background-position:right 4px center;padding-right:24px;}
.sec-label{font-size:9px;letter-spacing:3px;text-transform:uppercase;color:var(--gris);margin:28px 0 14px;padding-bottom:10px;border-bottom:1px solid var(--border);}
.check-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(175px,1fr));gap:10px;}
.ci{display:flex;align-items:center;gap:9px;cursor:pointer;padding:11px 13px;border:1px solid var(--border);transition:all .15s;user-select:none;}
.ci:hover{border-color:#999;}
.ci.on{border-color:var(--noir);background:var(--noir);}
.ci.on .cl{color:var(--blanc);}
.cb{width:15px;height:15px;border:1px solid #ccc;flex-shrink:0;display:flex;align-items:center;justify-content:center;transition:all .15s;font-size:9px;}
.ci.on .cb{background:var(--blanc);border-color:var(--blanc);color:var(--noir);}
.cl{font-size:12px;color:var(--noir);}
input[type=checkbox]{display:none;}
.pills{display:flex;flex-wrap:wrap;gap:8px;margin-top:6px;}
.pill{padding:7px 14px;border:1px solid var(--border);font-size:11px;cursor:pointer;transition:all .15s;color:var(--noir);}
.pill:hover{border-color:#999;}
.pill.on{background:var(--noir);color:var(--blanc);border-color:var(--noir);}
.radio-g{display:flex;flex-direction:column;gap:9px;margin-top:4px;}
.ri{display:flex;align-items:center;gap:11px;padding:13px 16px;border:1px solid var(--border);cursor:pointer;transition:all .15s;}
.ri:hover{border-color:#999;}
.ri.on{border-color:var(--noir);}
.rd{width:15px;height:15px;border:1px solid #ccc;border-radius:50%;flex-shrink:0;display:flex;align-items:center;justify-content:center;}
.ri.on .rd{border-color:var(--noir);}
.rd::after{content:'';width:7px;height:7px;border-radius:50%;}
.ri.on .rd::after{background:var(--noir);}
.rl{font-size:13px;}
input[type=radio]{display:none;}
.slider-val{font-family:'Playfair Display',serif;font-size:22px;margin-bottom:6px;}
input[type=range]{-webkit-appearance:none;width:100%;height:1px;background:var(--border);outline:none;cursor:pointer;}
input[type=range]::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;background:var(--noir);border-radius:50%;}
.nav{display:flex;gap:14px;margin-top:50px;padding-top:28px;border-top:1px solid var(--border);}
.btn{padding:15px 36px;font-family:'Inter',sans-serif;font-size:10px;letter-spacing:3px;text-transform:uppercase;cursor:pointer;border:none;font-weight:600;transition:all .2s;}
.btn-p{background:var(--noir);color:var(--blanc);}
.btn-p:hover{background:#222;}
.btn-s{background:transparent;color:var(--gris);border:1px solid var(--border);}
.btn-s:hover{border-color:#999;color:var(--noir);}
.btn-ai{background:transparent;border:1px solid var(--noir);color:var(--noir);padding:8px 16px;font-size:9px;letter-spacing:2px;cursor:pointer;margin-top:8px;transition:all .2s;font-family:'Inter';}
.btn-ai:hover{background:var(--noir);color:var(--blanc);}
.btn-ai:disabled{opacity:.4;cursor:default;}
.ai-badge{display:inline-flex;align-items:center;gap:5px;font-size:9px;letter-spacing:2px;color:var(--gris);text-transform:uppercase;margin-bottom:6px;}
.loading-o{display:none;position:fixed;inset:0;background:rgba(255,255,255,.95);z-index:1000;flex-direction:column;align-items:center;justify-content:center;}
.loading-o.show{display:flex;}
.loading-logo{font-family:'Playfair Display',serif;font-size:30px;margin-bottom:20px;}
.loading-bar{width:180px;height:1px;background:var(--border);overflow:hidden;position:relative;}
.loading-bar::after{content:'';position:absolute;left:-100%;top:0;width:100%;height:1px;background:var(--noir);animation:lb 1.2s ease infinite;}
@keyframes lb{to{left:100%;}}
.loading-txt{font-size:10px;letter-spacing:3px;color:var(--gris);margin-top:14px;text-transform:uppercase;}
.metrics-prev{display:grid;grid-template-columns:1fr 1fr 1fr;gap:1px;background:var(--border);margin:28px 0;}
.mb{background:var(--blanc);padding:24px 20px;text-align:center;}
.mb.feat{background:var(--noir);}
.mb-lbl{font-size:8px;letter-spacing:3px;text-transform:uppercase;color:var(--gris);margin-bottom:10px;}
.mb.feat .mb-lbl{color:#555;}
.mb-val{font-family:'Playfair Display',serif;font-size:24px;}
.mb.feat .mb-val{color:var(--blanc);}
.upload-zone{border:1px dashed var(--border);padding:32px;text-align:center;cursor:pointer;transition:border-color .2s;position:relative;margin-top:8px;}
.upload-zone:hover{border-color:var(--noir);}
.upload-zone input{position:absolute;inset:0;opacity:0;cursor:pointer;width:100%;height:100%;}
.upload-txt{font-size:12px;color:var(--gris);margin-top:6px;}
.photo-preview{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;}
.photo-preview img{width:90px;height:70px;object-fit:cover;border:1px solid var(--border);}
.photo-preview .ph-del{position:relative;display:inline-block;}
.ph-del-btn{position:absolute;top:2px;right:2px;background:rgba(0,0,0,.7);color:#fff;border:none;width:18px;height:18px;font-size:10px;cursor:pointer;display:flex;align-items:center;justify-content:center;}
.airdna-box{border:1px solid var(--border);padding:20px;margin-bottom:24px;}
.airdna-title{font-size:10px;letter-spacing:2px;text-transform:uppercase;color:var(--gris);margin-bottom:10px;}
.hidden{display:none;}
</style>
</head>
<body>
<nav class="sidebar">
  <div class="logo-name">AZURKEYS</div>
  <div class="logo-sub">Estimation Locative</div>
  <div id="stepNav"></div>
  <div class="progress-track"><div class="progress-fill" id="pFill"></div></div>
  <div class="progress-text" id="pTxt"></div>
</nav>
<main class="main">
<form id="F" enctype="multipart/form-data">

<!-- ÉTAPE 1 -->
<div class="step-panel active" data-step="1">
  <div class="eyebrow">Étape 1 — Dossier</div>
  <h1 class="step-title">Propriétaire</h1>
  <div class="g g2">
    <div class="f"><label>Civilité</label><select name="civilite"><option>M.</option><option>Mme</option><option>M. et Mme</option></select></div>
    <div class="f"><label>Prénom *</label><input name="prenom" required></div>
    <div class="f"><label>Nom *</label><input name="nom" required></div>
    <div class="f"><label>Téléphone</label><input name="telephone"></div>
    <div class="f g-full"><label>Email</label><input name="email" type="email"></div>
    <div class="f"><label>Source</label><select name="source"><option>Google</option><option>Recommandation</option><option>Instagram</option><option>Agence partenaire</option><option>Airbnb</option><option>Autre</option></select></div>
    <div class="f"><label>Conseiller</label><input name="conseiller" value="Noa Souchon"></div>
    <div class="f g-full"><label>Notes</label><textarea name="notes_proprio" placeholder="Contexte, motivation, situation..."></textarea></div>
  </div>
</div>

<!-- ÉTAPE 2 -->
<div class="step-panel" data-step="2">
  <div class="eyebrow">Étape 2 — Bien</div>
  <h1 class="step-title">Le logement</h1>
  <div class="g g2">
    <div class="f"><label>Type *</label><select name="type_bien"><option>Studio</option><option>Appartement T2</option><option>Appartement T3</option><option>Appartement T4+</option><option>Maison</option><option>Villa</option><option>Villa avec piscine</option><option>Penthouse</option><option>Duplex</option></select></div>
    <div class="f"><label>Ville *</label><select name="ville"><option>Saint-Raphaël</option><option>Fréjus</option><option>Sainte-Maxime</option><option>Saint-Tropez</option><option>Cannes</option><option>Antibes</option><option>Nice</option><option>Monaco</option><option>Juan-les-Pins</option><option>Autre</option></select></div>
    <div class="f g-full"><label>Adresse</label><input name="adresse" placeholder="12 Rue des Palmiers, 83700 Saint-Raphaël"></div>
    <div class="f"><label>Superficie (m²)</label><input name="superficie" type="number" value="60"></div>
    <div class="f"><label>Terrasse/Balcon (m²)</label><input name="sup_ext" type="number" value="0"></div>
    <div class="f"><label>Vue</label><select name="vue"><option>Vue mer directe</option><option>Vue mer partielle</option><option>Vue jardin / piscine</option><option>Vue montagne</option><option>Vue village</option><option>Aucune vue particulière</option></select></div>
    <div class="f"><label>Exposition</label><select name="exposition"><option>Sud</option><option>Sud-Est</option><option>Sud-Ouest</option><option>Est</option><option>Ouest</option><option>Nord</option></select></div>
  </div>
</div>

<!-- ÉTAPE 3 -->
<div class="step-panel" data-step="3">
  <div class="eyebrow">Étape 3 — Hébergement</div>
  <h1 class="step-title">Capacité d'accueil</h1>
  <div class="g g3">
    <div class="f"><label>Chambres</label><input name="nb_ch" type="number" value="2"></div>
    <div class="f"><label>Salles de bain</label><input name="nb_sdb" type="number" value="1"></div>
    <div class="f"><label>WC séparé</label><input name="nb_wc" type="number" value="1"></div>
  </div>
  <div class="f" style="max-width:300px;margin-top:24px;"><label>Capacité max (personnes)</label>
    <div class="slider-val" id="capVal">4 personnes</div>
    <input type="range" name="capacite" min="1" max="20" value="4" oninput="document.getElementById('capVal').textContent=this.value+' personnes'">
  </div>
  <div class="sec-label">Lits</div>
  <div class="g g4">
    <div class="f"><label>King (180)</label><input name="lits_king" type="number" value="0"></div>
    <div class="f"><label>Queen (160)</label><input name="lits_queen" type="number" value="1"></div>
    <div class="f"><label>Double (140)</label><input name="lits_double" type="number" value="0"></div>
    <div class="f"><label>Simple (90)</label><input name="lits_simple" type="number" value="0"></div>
  </div>
</div>

<!-- ÉTAPE 4 -->
<div class="step-panel" data-step="4">
  <div class="eyebrow">Étape 4 — Équipements</div>
  <h1 class="step-title">Services & équipements</h1>
  <div class="sec-label">Extérieur</div>
  <div class="check-grid">
    <div class="ci" onclick="tgl(this,'piscine_priv',event)"><div class="cb"></div><input type="checkbox" name="piscine_priv"><span class="cl">Piscine privée</span></div>
    <div class="ci" onclick="tgl(this,'piscine_com',event)"><div class="cb"></div><input type="checkbox" name="piscine_com"><span class="cl">Piscine commune</span></div>
    <div class="ci" onclick="tgl(this,'jacuzzi',event)"><div class="cb"></div><input type="checkbox" name="jacuzzi"><span class="cl">Jacuzzi / Spa</span></div>
    <div class="ci" onclick="tgl(this,'sauna',event)"><div class="cb"></div><input type="checkbox" name="sauna"><span class="cl">Sauna</span></div>
    <div class="ci" onclick="tgl(this,'hammam',event)"><div class="cb"></div><input type="checkbox" name="hammam"><span class="cl">Hammam</span></div>
    <div class="ci" onclick="tgl(this,'barbecue',event)"><div class="cb"></div><input type="checkbox" name="barbecue"><span class="cl">Barbecue</span></div>
    <div class="ci" onclick="tgl(this,'garage',event)"><div class="cb"></div><input type="checkbox" name="garage"><span class="cl">Garage</span></div>
    <div class="ci" onclick="tgl(this,'velos',event)"><div class="cb"></div><input type="checkbox" name="velos"><span class="cl">Vélos</span></div>
  </div>
  <div class="sec-label">Confort</div>
  <div class="check-grid">
    <div class="ci on" onclick="tgl(this,'clim',event)"><div class="cb">✓</div><input type="checkbox" name="clim" checked><span class="cl">Climatisation</span></div>
    <div class="ci" onclick="tgl(this,'cheminee',event)"><div class="cb"></div><input type="checkbox" name="cheminee"><span class="cl">Cheminée</span></div>
    <div class="ci" onclick="tgl(this,'lave_vaisselle',event)"><div class="cb"></div><input type="checkbox" name="lave_vaisselle"><span class="cl">Lave-vaisselle</span></div>
    <div class="ci" onclick="tgl(this,'lave_linge',event)"><div class="cb"></div><input type="checkbox" name="lave_linge"><span class="cl">Lave-linge</span></div>
    <div class="ci" onclick="tgl(this,'seche_linge',event)"><div class="cb"></div><input type="checkbox" name="seche_linge"><span class="cl">Sèche-linge</span></div>
    <div class="ci" onclick="tgl(this,'cave_vin',event)"><div class="cb"></div><input type="checkbox" name="cave_vin"><span class="cl">Cave à vin</span></div>
    <div class="ci" onclick="tgl(this,'nespresso',event)"><div class="cb"></div><input type="checkbox" name="nespresso"><span class="cl">Machine café</span></div>
  </div>
  <div class="sec-label">Technologie</div>
  <div class="check-grid">
    <div class="ci on" onclick="tgl(this,'wifi',event)"><div class="cb">✓</div><input type="checkbox" name="wifi" checked><span class="cl">WiFi haut débit</span></div>
    <div class="ci" onclick="tgl(this,'netflix',event)"><div class="cb"></div><input type="checkbox" name="netflix"><span class="cl">Netflix</span></div>
    <div class="ci" onclick="tgl(this,'hifi',event)"><div class="cb"></div><input type="checkbox" name="hifi"><span class="cl">Hi-Fi</span></div>
    <div class="ci" onclick="tgl(this,'alarme',event)"><div class="cb"></div><input type="checkbox" name="alarme"><span class="cl">Alarme</span></div>
    <div class="ci" onclick="tgl(this,'coffre',event)"><div class="cb"></div><input type="checkbox" name="coffre"><span class="cl">Coffre-fort</span></div>
  </div>
  <div class="g g2" style="margin-top:24px;">
    <div class="f"><label>Smart TV (nombre)</label><input name="smart_tv" type="number" value="1"></div>
    <div class="f"><label>Parking (places)</label><input name="parking" type="number" value="0"></div>
    <div class="f g-full"><label>Autres équipements</label><input name="equip_autres" placeholder="Table de ping-pong, home cinéma..."></div>
  </div>
</div>

<!-- ÉTAPE 5 -->
<div class="step-panel" data-step="5">
  <div class="eyebrow">Étape 5 — Localisation</div>
  <h1 class="step-title">Accès & proximité</h1>
  <div class="g g2">
    <div class="f"><label>Distance plage (m)</label><input name="dist_plage" type="number" value="500"></div>
    <div class="f"><label>Accès plage</label><select name="acces_plage"><option>À pied &lt; 5 min</option><option>À pied 5-15 min</option><option>À pied &gt; 15 min</option><option>Accès direct</option><option>En voiture</option></select></div>
    <div class="f"><label>Commerces (m)</label><input name="dist_commerces" type="number" value="500"></div>
    <div class="f"><label>Aéroport Nice (km)</label><input name="dist_nice" type="number" value="80"></div>
    <div class="f"><label>Gare TGV (km)</label><input name="dist_gare" type="number" value="2"></div>
    <div class="f"><label>Port de plaisance (m)</label><input name="dist_port" type="number" value="1000"></div>
  </div>
  <div class="sec-label">Attraits</div>
  <div class="check-grid">
    <div class="ci" onclick="tgl(this,'proche_golf',event)"><div class="cb"></div><input type="checkbox" name="proche_golf"><span class="cl">Golf</span></div>
    <div class="ci" onclick="tgl(this,'proche_casino',event)"><div class="cb"></div><input type="checkbox" name="proche_casino"><span class="cl">Casino</span></div>
    <div class="ci" onclick="tgl(this,'proche_marina',event)"><div class="cb"></div><input type="checkbox" name="proche_marina"><span class="cl">Marina de luxe</span></div>
    <div class="ci" onclick="tgl(this,'proche_restau',event)"><div class="cb"></div><input type="checkbox" name="proche_restau"><span class="cl">Restaurants étoilés</span></div>
  </div>
  <div class="f" style="margin-top:24px;"><label>Description du quartier (apparaîtra dans le rapport)</label><textarea name="quartier" placeholder="Quartier résidentiel calme, vue panoramique sur la baie..."></textarea></div>
  <div class="f" style="margin-top:16px;"><label>Positionnement marché</label><textarea name="positionnement_marche" placeholder="Ce bien est idéalement positionné pour attirer..."></textarea></div>
</div>

<!-- ÉTAPE 6 -->
<div class="step-panel" data-step="6">
  <div class="eyebrow">Étape 6 — Qualité</div>
  <h1 class="step-title">État & décoration</h1>
  <div class="f"><label>État général</label>
    <div class="pills" id="etatPills">
      <div class="pill" onclick="selPill('etat',this,'À rénover')">À rénover</div>
      <div class="pill" onclick="selPill('etat',this,'Moyen')">Moyen</div>
      <div class="pill on" onclick="selPill('etat',this,'Bon')">Bon</div>
      <div class="pill" onclick="selPill('etat',this,'Très bon')">Très bon</div>
      <div class="pill" onclick="selPill('etat',this,'Excellent')">Excellent</div>
    </div>
    <input type="hidden" name="etat" value="Bon">
  </div>
  <div class="f" style="margin-top:20px;"><label>Style</label>
    <div class="pills">
      <div class="pill on" onclick="selPill('style',this,'Moderne')">Moderne</div>
      <div class="pill" onclick="selPill('style',this,'Scandinave')">Scandinave</div>
      <div class="pill" onclick="selPill('style',this,'Méditerranéen')">Méditerranéen</div>
      <div class="pill" onclick="selPill('style',this,'Luxe')">Luxe</div>
      <div class="pill" onclick="selPill('style',this,'Classique')">Classique</div>
    </div>
    <input type="hidden" name="style" value="Moderne">
  </div>
  <div class="g g2" style="margin-top:24px;">
    <div class="f"><label>Rénovation (année)</label><input name="annee_reno" type="number" value="2020"></div>
  </div>
  <div class="f" style="margin-top:24px;">
    <div class="ai-badge">✦ Points forts</div>
    <textarea name="points_forts" id="pfTxt" placeholder="Grande terrasse vue mer, cuisine rénovée, piscine chauffée à débordement..." rows="3"></textarea>
    <input type="hidden" name="points_forts_ameliores" id="pfAmeliore">
    <button type="button" class="btn-ai" id="pfBtn" onclick="enhanceField('points_forts','Points forts du bien')">✦ Améliorer avec l'IA</button>
    <div id="pfStatus" style="font-size:11px;color:#999;margin-top:6px;display:none;"></div>
  </div>
  <div class="f" style="margin-top:20px;">
    <div class="ai-badge">✦ Recommandations</div>
    <textarea name="recommandations" id="recoTxt" placeholder="Shooting photo professionnel, ajout Smart TV chambre 2..." rows="3"></textarea>
    <input type="hidden" name="recommandations_ameliorees" id="recoAmeliore">
    <button type="button" class="btn-ai" id="recoBtn" onclick="enhanceField('recommandations','Recommandations')">✦ Améliorer avec l'IA</button>
    <div id="recoStatus" style="font-size:11px;color:#999;margin-top:6px;display:none;"></div>
  </div>
  <div class="f" style="margin-top:20px;">
    <div class="ai-badge">✦ Description (générée pour le rapport)</div>
    <textarea name="description_ia" id="descIa" placeholder="Cliquez sur le bouton pour générer avec l'IA..." rows="4"></textarea>
    <button type="button" class="btn-ai" id="descBtn" onclick="generateDesc()">✦ Générer la description</button>
  </div>
</div>

<!-- ÉTAPE 7 -->
<div class="step-panel" data-step="7">
  <div class="eyebrow">Étape 7 — Situation</div>
  <h1 class="step-title">Exploitation locative</h1>
  <div class="f"><label>Le bien est-il actuellement en location ?</label>
    <div class="radio-g" id="situGrp">
      <div class="ri on" onclick="selRadio('situation',this,'Non, jamais loué');toggleSitu('non')"><div class="rd"></div><input type="radio" name="situation" value="Non, jamais loué" checked><span class="rl">Non, jamais loué</span></div>
      <div class="ri" onclick="selRadio('situation',this,'Oui, location saisonnière');toggleSitu('oui')"><div class="rd"></div><input type="radio" name="situation" value="Oui, location saisonnière"><span class="rl">Oui, en location saisonnière</span></div>
      <div class="ri" onclick="selRadio('situation',this,'Oui, location longue durée');toggleSitu('oui')"><div class="rd"></div><input type="radio" name="situation" value="Oui, location longue durée"><span class="rl">Oui, en location longue durée</span></div>
    </div>
  </div>
  <div id="situDetails" class="g g2 hidden" style="margin-top:24px;">
    <div class="f"><label>Revenus actuels (€/mois)</label><input name="revenus_actuels" type="number" value="0"></div>
    <div class="f"><label>Géré par</label><select name="gestionnaire"><option>Particulier (direct)</option><option>Agence immobilière</option><option>Conciergerie concurrente</option></select></div>
  </div>
  <div class="g g2" style="margin-top:24px;">
    <div class="f g-full"><label>Disponibilité</label><select name="disponibilite"><option>Toute l'année (12 mois)</option><option>Saison haute uniquement</option><option>Avril à Octobre</option><option>Hors périodes personnelles</option></select></div>
    <div class="f g-full"><label>Périodes bloquées (usage personnel)</label><input name="periodes_bloquees" placeholder="Juillet sem. 1-2, Noël, Pâques..."></div>
    <div class="f g-full"><label>Motivation principale</label><textarea name="moteur_decision" placeholder="Maximiser les revenus, déléguer complètement..."></textarea></div>
  </div>
</div>

<!-- ÉTAPE 8 -->
<div class="step-panel" data-step="8">
  <div class="eyebrow">Étape 8 — Marché</div>
  <h1 class="step-title">Données AirDNA</h1>
  <p class="step-sub">Optionnel — si vous avez un rapport AirDNA, importez-le pour calibrer l'estimation. Sinon, le moteur calcule automatiquement.</p>
  <div class="airdna-box">
    <div class="airdna-title">Importer un rapport AirDNA (PDF)</div>
    <div class="upload-zone" id="airdnaZone">
      <input type="file" accept=".pdf" id="airdnaFile" onchange="extractAirDNA(this)">
      <div>📄 Glissez votre PDF AirDNA ici ou cliquez</div>
      <div class="upload-txt">Le programme extraira automatiquement toutes les données</div>
    </div>
    <div id="airdnaStatus" style="font-size:12px;color:#999;margin-top:8px;display:none;"></div>
  </div>
  <div class="g g3">
    <div class="f"><label>ADR moyen (€/nuit)</label><input name="adr" type="number" value="180" id="adrI" oninput="updMetrics()"></div>
    <div class="f"><label>Taux d'occupation (%)</label><input name="taux_occ" type="number" value="65" id="tauxI" oninput="updMetrics()"></div>
    <div class="f"><label>RevPAN (€)</label><input name="revpan" type="number" value="120"></div>
  </div>
  <div class="f" style="margin-top:20px;"><label>Revenus bruts annuels estimés (€/an)</label><input name="rev_annuels" type="number" value="28000" id="revI" oninput="updMetrics()"></div>
  <div class="sec-label">Pricing saisonnier — calculé automatiquement</div>
  <div style="font-size:11px;color:#999;margin-bottom:12px;">Calculé depuis l'ADR AirDNA selon la saisonnalité Côte d'Azur. Modifiable si besoin.</div>
  <div class="g g3">
    <div class="f"><label>Haute saison — Juil/Août (€/nuit)</label><input name="prix_haute" id="pHaute" type="number" value="0" style="background:var(--bg)"></div>
    <div class="f"><label>Moyenne saison — Avr/Sep (€/nuit)</label><input name="prix_moy" id="pMoy" type="number" value="0" style="background:var(--bg)"></div>
    <div class="f"><label>Basse saison — Oct/Mar (€/nuit)</label><input name="prix_basse" id="pBasse" type="number" value="0" style="background:var(--bg)"></div>
  </div>
  <div class="sec-label">Biens comparables</div>
  <!-- Prévisualisation AirDNA — affichée après import PDF -->
  <div id="compsPreview" style="display:none;margin-bottom:20px;background:#f9f9f7;border:1px solid #e0e0e0;border-radius:8px;overflow:hidden;">
    <div style="background:#0A0A0A;color:#fff;padding:10px 16px;font-size:11px;font-weight:600;letter-spacing:.08em;text-transform:uppercase;">
      ◆ Biens extraits depuis AirDNA — <span id="compsCount">0</span> biens détectés
    </div>
    <div id="compsList" style="max-height:320px;overflow-y:auto;font-size:12px;"></div>
  </div>
  <div class="g g3">
    <div class="f"><label>Comparable 1</label><input name="c1n" placeholder="Villa 4p · vue mer"></div>
    <div class="f"><label>Prix/nuit (€)</label><input name="c1p" type="number" value="0"></div>
    <div class="f"><label>Taux occ. (%)</label><input name="c1o" type="number" value="0"></div>
    <div class="f"><label>Comparable 2</label><input name="c2n" placeholder="Appt T3 · centre ville"></div>
    <div class="f"><label>Prix/nuit (€)</label><input name="c2p" type="number" value="0"></div>
    <div class="f"><label>Taux occ. (%)</label><input name="c2o" type="number" value="0"></div>
    <div class="f"><label>Comparable 3</label><input name="c3n" placeholder="Maison · quartier résidentiel"></div>
    <div class="f"><label>Prix/nuit (€)</label><input name="c3p" type="number" value="0"></div>
    <div class="f"><label>Taux occ. (%)</label><input name="c3o" type="number" value="0"></div>
  </div>
  <!-- Champs cachés pour les comparables 4-12 (remplis automatiquement depuis AirDNA) -->
  <div id="extraCompsFields"></div>
</div>

<!-- ÉTAPE 9 : PHOTOS -->
<div class="step-panel" data-step="9">
  <div class="eyebrow">Étape 9 — Photos</div>
  <h1 class="step-title">Photos du bien</h1>
  <p class="step-sub">La première photo apparaîtra en couverture du rapport. Les suivantes sur une page dédiée.</p>
  <div class="upload-zone" onclick="document.getElementById('photoInput').click()">
    <input type="file" id="photoInput" accept="image/*" multiple style="display:none" onchange="handlePhotos(this)">
    <div>📷 Cliquez pour sélectionner vos photos</div>
    <div class="upload-txt">Formats acceptés : JPG, PNG, HEIC · Plusieurs photos possibles</div>
  </div>
  <div class="photo-preview" id="photoPreview"></div>
  <div id="photoHiddens"></div>
</div>

<!-- ÉTAPE 10 -->
<div class="step-panel" data-step="10">
  <div class="eyebrow">Étape 10 — Génération</div>
  <h1 class="step-title">Projections & PDF</h1>
  <p class="step-sub">Les revenus sont calculés automatiquement. Ajustez si nécessaire, puis générez le rapport.</p>
  <div class="g g2">
    <div class="f"><label>Formule recommandée</label>
      <select name="formule" id="formuleS" onchange="updNets()">
        <option value="15">Essentiel — 15%</option>
        <option value="20" selected>Performance — 20%</option>
        <option value="25">Prestige — 25%</option>
      </select>
    </div>
    <div class="f"><label>Référence dossier</label><input name="ref_rapport" id="refI" value="AZK-"></div>
  </div>
  <div class="sec-label">Revenus annuels bruts</div>
  <div style="margin-bottom:12px;">
    <button type="button" class="btn-ai" onclick="autoCalculate()">✦ Calculer automatiquement (moteur IA)</button>
    <span id="calcStatus" style="font-size:11px;color:#999;margin-left:12px;"></span>
  </div>
  <div class="g g3">
    <div class="f"><label>Conservateur (€)</label><input name="proj_cons" type="number" id="pCons" value="23000" oninput="updNets()"></div>
    <div class="f"><label>Réaliste (€)</label><input name="proj_real" type="number" id="pReal" value="28000" oninput="updNets()"></div>
    <div class="f"><label>Optimiste (€)</label><input name="proj_opti" type="number" id="pOpti" value="34000" oninput="updNets()"></div>
  </div>
  <div class="metrics-prev">
    <div class="mb"><div class="mb-lbl">Net conservateur</div><div class="mb-val" id="nCons">18 400 €</div></div>
    <div class="mb feat"><div class="mb-lbl">Net réaliste</div><div class="mb-val" id="nReal">22 400 €</div></div>
    <div class="mb"><div class="mb-lbl">Net optimiste</div><div class="mb-val" id="nOpti">27 200 €</div></div>
  </div>
  <div class="g g2">
    <div class="f"><label>Date</label><input name="date_rapport" type="date" id="dateI"></div>
    <div class="f"><label>Conseiller</label><input name="conseiller_fin" value="Noa Souchon"></div>
  </div>
  <div class="nav">
    <button type="button" class="btn btn-s" onclick="prev()">← Retour</button>
    <button type="button" class="btn btn-p" onclick="genPDF()">Générer le rapport PDF →</button>
  </div>
</div>

</form><!-- fin form -->
<div class="nav" id="navBar">
  <button type="button" class="btn btn-s" id="bPrev" onclick="prev()" style="display:none">← Retour</button>
  <button type="button" class="btn btn-p" id="bNext" onclick="next()">Suivant →</button>
</div>
</main>

<div class="loading-o" id="loader">
  <div class="loading-logo">Azurkeys</div>
  <div class="loading-bar"></div>
  <div class="loading-txt">Génération du rapport en cours</div>
</div>

<script>
const STEPS=[
  {n:1,l:"Propriétaire"},{n:2,l:"Le Bien"},{n:3,l:"Hébergement"},
  {n:4,l:"Équipements"},{n:5,l:"Localisation"},{n:6,l:"État & Déco"},
  {n:7,l:"Situation"},{n:8,l:"AirDNA"},{n:9,l:"Photos"},{n:10,l:"Projections"}
];
let cur=1;
const nav=document.getElementById('stepNav');
STEPS.forEach(s=>{
  const d=document.createElement('div');
  d.className='step-item'+(s.n===1?' active':'');
  d.id='ns'+s.n;
  d.innerHTML=`<div class="step-num"><span>${String(s.n).padStart(2,'0')}</span></div><div class="step-label">${s.l}</div>`;
  nav.appendChild(d);
});
document.getElementById('dateI').value=new Date().toISOString().split('T')[0];
document.getElementById('refI').value='AZK-'+new Date().toISOString().split('T')[0].replace(/-/g,'');

function updNav(){
  STEPS.forEach(s=>{
    const el=document.getElementById('ns'+s.n);
    el.className='step-item'+(s.n<cur?' done':s.n===cur?' active':'');
  });
  const pct=((cur-1)/STEPS.length*100).toFixed(0);
  document.getElementById('pFill').style.width=pct+'%';
  document.getElementById('pTxt').textContent=cur+' / '+STEPS.length;
  document.getElementById('bPrev').style.display=cur>1?'':'none';
  document.getElementById('navBar').style.display=cur===STEPS.length?'none':'flex';
}
function show(n){
  document.querySelectorAll('.step-panel').forEach(p=>p.classList.remove('active'));
  document.querySelector('[data-step="'+n+'"]').classList.add('active');
  cur=n; updNav(); window.scrollTo({top:0,behavior:'smooth'});
  // Auto-calculer les projections à l'arrivée sur l'étape 10
  if(n===10 && !document.getElementById('calcStatus').textContent){
    autoCalculate();
  }
}
function next(){if(cur<STEPS.length)show(cur+1);}
function prev(){if(cur>1)show(cur-1);}

function tgl(el,name,e){
  if(e){e.preventDefault();e.stopPropagation();}
  el.classList.toggle('on');
  const inp=el.querySelector('input[type=checkbox]');
  inp.checked=el.classList.contains('on');
  const box=el.querySelector('.cb');
  box.textContent=inp.checked?'✓':'';
}

function selPill(field,el,val){
  el.closest('.f').querySelectorAll('.pill').forEach(p=>p.classList.remove('on'));
  el.classList.add('on');
  document.querySelector('input[name="'+field+'"]').value=val;
}

function selRadio(field,el,val){
  el.closest('.radio-g').querySelectorAll('.ri').forEach(r=>r.classList.remove('on'));
  el.classList.add('on');
  el.querySelector('input[type=radio]').checked=true;
}

function toggleSitu(state){
  document.getElementById('situDetails').className=state==='oui'?'g g2':'g g2 hidden';
}

function updNets(){
  const pct=parseInt(document.getElementById('formuleS').value||20);
  const c=parseInt(document.getElementById('pCons').value||0);
  const r=parseInt(document.getElementById('pReal').value||0);
  const o=parseInt(document.getElementById('pOpti').value||0);
  const fmt=v=>v.toLocaleString('fr-FR')+' €';
  document.getElementById('nCons').textContent=fmt(Math.round(c*(1-pct/100)));
  document.getElementById('nReal').textContent=fmt(Math.round(r*(1-pct/100)));
  document.getElementById('nOpti').textContent=fmt(Math.round(o*(1-pct/100)));
  document.querySelector('input[name="commission"]')&&null;
}

function updMetrics(){
  const rev=parseInt(document.getElementById('revI').value||0);
  document.getElementById('pCons').value=Math.round(rev*0.82);
  document.getElementById('pReal').value=rev;
  document.getElementById('pOpti').value=Math.round(rev*1.22);
  updNets();
}

// AI enhance
async function enhanceField(fieldName, label){
  const txt=document.getElementById(fieldName==='points_forts'?'pfTxt':'recoTxt').value.trim();
  if(!txt){alert('Saisissez d\'abord le texte à améliorer.');return;}
  const btn=document.getElementById(fieldName==='points_forts'?'pfBtn':'recoBtn');
  const status=document.getElementById(fieldName==='points_forts'?'pfStatus':'recoStatus');
  btn.disabled=true; btn.textContent='✦ En cours...';
  status.style.display='block'; status.textContent='IA en cours de rédaction...';
  const bien=document.querySelector('select[name="type_bien"]')?.value||'bien';
  const ville=document.querySelector('select[name="ville"]')?.value||'Côte d\'Azur';
  const r=await fetch('/enhance',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({field:label,text:txt,bien,ville})});
  const data=await r.json();
  if(data.text){
    const target=fieldName==='points_forts'?'pfTxt':'recoTxt';
    const hidden=fieldName==='points_forts'?'pfAmeliore':'recoAmeliore';
    document.getElementById(target).value=data.text;
    document.getElementById(hidden).value=data.text;
    status.textContent='✓ Amélioré par l\'IA';
    status.style.color='#2a7a2a';
  } else {
    status.textContent='⚠ ' + (data.error || 'Erreur IA — texte original conservé');
    status.style.color='#c00';
  }
  btn.disabled=false; btn.textContent='✦ Améliorer avec l\'IA';
}

async function generateDesc(){
  const btn=document.getElementById('descBtn');
  btn.disabled=true; btn.textContent='✦ Génération...';
  try{
    const bien=document.querySelector('select[name="type_bien"]')?.value||'bien';
    const ville=document.querySelector('select[name="ville"]')?.value||'';
    const surf=document.querySelector('input[name="superficie"]')?.value||'';
    const nb_ch=document.querySelector('input[name="nb_ch"]')?.value||'';
    const vue=document.querySelector('select[name="vue"]')?.value||'';
    const pts=document.getElementById('pfTxt').value||'';
    const r=await fetch('/generate-description',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({type_bien:bien,ville,superficie:surf,nb_ch,vue,points_forts:pts})});
    const data=await r.json();
    if(data.text){
      document.getElementById('descIa').value=data.text;
    } else {
      alert('⚠ '+(data.error||'Erreur IA'));
    }
  } catch(e){
    alert('⚠ Erreur réseau : '+e.message);
  }
  btn.disabled=false; btn.textContent='✦ Générer la description';
}

async function extractAirDNA(input){
  const file=input.files[0];
  if(!file)return;
  const status=document.getElementById('airdnaStatus');
  const zone=document.getElementById('airdnaZone');
  status.style.display='block'; status.textContent='📄 Extraction en cours...';
  zone.style.borderColor='#999';
  const fd=new FormData(); fd.append('pdf',file);
  try{
    const r=await fetch('/extract-airdna',{method:'POST',body:fd});
    const data=await r.json();
    if(data.error){status.textContent='⚠ '+data.error;return;}
    // Métriques principales
    if(data.adr){document.getElementById('adrI').value=data.adr;}
    if(data.taux_occ){document.getElementById('tauxI').value=data.taux_occ;}
    if(data.rev_annuels){document.getElementById('revI').value=data.rev_annuels;}
    if(data.revpan){document.querySelector('input[name="revpan"]').value=data.revpan;}
    if(data.prix_haute){document.getElementById('pHaute').value=data.prix_haute;}
    if(data.prix_moy){document.getElementById('pMoy').value=data.prix_moy;}
    if(data.prix_basse){document.getElementById('pBasse').value=data.prix_basse;}
    updMetrics();

    // ── Biens comparables ─────────────────────────────────────────
    const comps = data.comparables || [];
    if(comps.length > 0){
      // Remplir les 3 champs visibles du formulaire
      const fields3 = [
        ['c1n','c1p','c1o'],
        ['c2n','c2p','c2o'],
        ['c3n','c3p','c3o'],
      ];
      comps.slice(0,3).forEach((c,i)=>{
        const [fn,fp,fo] = fields3[i];
        document.querySelector(`input[name="${fn}"]`).value = c.name||'';
        document.querySelector(`input[name="${fp}"]`).value = c.adr||0;
        document.querySelector(`input[name="${fo}"]`).value = c.occ||0;
      });

      // Injecter les champs cachés c4-c12 dans le formulaire
      const extra = document.getElementById('extraCompsFields');
      extra.innerHTML = '';
      comps.slice(3).forEach((c,i)=>{
        const n=i+4;
        extra.innerHTML += `
          <input type="hidden" name="c${n}n" value="${(c.name||'').replace(/"/g,'&quot;')}">
          <input type="hidden" name="c${n}p" value="${c.adr||0}">
          <input type="hidden" name="c${n}o" value="${c.occ||0}">
          <input type="hidden" name="c${n}rev" value="${c.revenue||0}">
        `;
      });

      // Afficher le panneau de prévisualisation
      const preview = document.getElementById('compsPreview');
      const list    = document.getElementById('compsList');
      const count   = document.getElementById('compsCount');
      count.textContent = comps.length;
      list.innerHTML = comps.map((c,i)=>`
        <div style="display:grid;grid-template-columns:1fr auto auto auto;gap:0;align-items:center;padding:9px 16px;border-bottom:1px solid #eee;${i%2?'background:#fff':''}">
          <div style="font-weight:${i<3?'600':'400'};color:#0A0A0A;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:320px;" title="${(c.name||'').replace(/"/g,'&quot;')}">
            ${i<3?'<span style="background:#0A0A0A;color:#fff;font-size:10px;padding:1px 5px;border-radius:3px;margin-right:6px;">'+(i+1)+'</span>':'<span style="color:#ccc;font-size:10px;padding:1px 5px;margin-right:6px;">'+(i+1)+'</span>'}
            ${c.name||'—'}
          </div>
          <div style="text-align:right;padding:0 16px;color:#555;white-space:nowrap;">${c.adr||0}€/nuit</div>
          <div style="text-align:right;padding:0 16px;color:#555;white-space:nowrap;">${c.occ||0}% occ.</div>
          <div style="text-align:right;color:#0A0A0A;font-weight:600;white-space:nowrap;">${(c.revenue||0).toLocaleString('fr-FR')}€/an</div>
        </div>
      `).join('');
      preview.style.display='block';
    }

    const devise=data.devise_source||'';
    const compsTxt = comps.length > 0 ? ` · ${comps.length} comparables extraits` : '';
    status.textContent=`✓ Extraction réussie — ADR: ${data.adr}€ · Taux: ${data.taux_occ}% · Revenus: ${(data.rev_annuels||0).toLocaleString('fr-FR')}€/an${devise?' ('+devise+')':''}${compsTxt}`;
    status.style.color='#2a7a2a';
    zone.style.borderColor='var(--noir)';
  }catch(e){
    status.textContent='⚠ Erreur d\'extraction — '+e.message;
    status.style.color='#c00';
  }
}

// Photo handling
let photoFiles=[];
function handlePhotos(input){
  Array.from(input.files).forEach(f=>{
    const reader=new FileReader();
    reader.onload=e=>{
      photoFiles.push({file:f,url:e.target.result});
      renderPhotos();
    };
    reader.readAsDataURL(f);
  });
  input.value='';
}
function renderPhotos(){
  const prev=document.getElementById('photoPreview');
  const hiddens=document.getElementById('photoHiddens');
  prev.innerHTML=''; hiddens.innerHTML='';
  photoFiles.forEach((ph,i)=>{
    const wrap=document.createElement('div');
    wrap.className='ph-del';
    const img=document.createElement('img');
    img.src=ph.url;
    const del=document.createElement('button');
    del.type='button'; del.className='ph-del-btn'; del.textContent='×';
    del.onclick=()=>{photoFiles.splice(i,1);renderPhotos();};
    wrap.appendChild(img); wrap.appendChild(del); prev.appendChild(wrap);
    // hidden input with base64 removed for form submission
  });
}

function genPDF(){
  document.getElementById('loader').classList.add('show');
  const form=document.getElementById('F');
  const fd=new FormData(form);
  const pct=parseInt(document.getElementById('formuleS').value||20);
  fd.set('commission',pct);
  const c=parseInt(document.getElementById('pCons').value||0);
  const r2=parseInt(document.getElementById('pReal').value||0);
  const o=parseInt(document.getElementById('pOpti').value||0);
  fd.set('net_cons',Math.round(c*(1-pct/100)));
  fd.set('net_real',Math.round(r2*(1-pct/100)));
  fd.set('net_opti',Math.round(o*(1-pct/100)));
  // Attach photos as files
  photoFiles.forEach((ph,i)=>{
    // Convert base64 to blob
    const arr=ph.url.split(',');
    const mime=arr[0].match(/:(.*?);/)[1];
    const bstr=atob(arr[1]);
    let n=bstr.length; const u8=new Uint8Array(n);
    while(n--){u8[n]=bstr.charCodeAt(n);}
    const blob=new Blob([u8],{type:mime});
    fd.append('photo'+i,blob,ph.file.name);
  });
  fetch('/generate',{method:'POST',body:fd})
    .then(r=>{
      if(!r.ok)return r.text().then(t=>{throw new Error(t);});
      return r.blob();
    })
    .then(blob=>{
      document.getElementById('loader').classList.remove('show');
      const url=URL.createObjectURL(blob);
      const a=document.createElement('a');
      const nom=fd.get('nom')||'Client';
      const ville=fd.get('ville')||'CoteAzur';
      const dt=fd.get('date_rapport')||'2026';
      a.href=url; a.download=`Estimation_Azurkeys_${nom}_${ville}_${dt.replace(/-/g,'')}.pdf`;
      a.click(); URL.revokeObjectURL(url);
    })
    .catch(e=>{
      document.getElementById('loader').classList.remove('show');
      alert('Erreur: '+e.message.slice(0,300));
    });
}

async function autoCalculate(){
  const status=document.getElementById('calcStatus');
  status.textContent='Calcul en cours...'; status.style.color='#999';
  const payload={
    type_bien:document.querySelector('select[name="type_bien"]')?.value||'',
    ville:document.querySelector('select[name="ville"]')?.value||'',
    etat:document.querySelector('input[name="etat"]')?.value||'Bon',
    vue:document.querySelector('select[name="vue"]')?.value||'',
    superficie:document.querySelector('input[name="superficie"]')?.value||'60',
    piscine_priv:document.querySelector('.ci[onclick*="piscine_priv"]')?.classList.contains('on')||false,
    jacuzzi:document.querySelector('.ci[onclick*="jacuzzi"]')?.classList.contains('on')||false,
    clim:document.querySelector('.ci[onclick*="clim"]')?.classList.contains('on')||false,
  };
  try{
    const r=await fetch('/calculate',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)});
    const data=await r.json();
    if(data.rev_real){
      document.getElementById('pCons').value=data.rev_cons;
      document.getElementById('pReal').value=data.rev_real;
      document.getElementById('pOpti').value=data.rev_opti;
      document.getElementById('adrI') && (document.getElementById('adrI').value=data.adr);
      document.getElementById('tauxI') && (document.getElementById('tauxI').value=data.taux_occ);
      if(data.prix_haute){document.getElementById('pHaute').value=data.prix_haute;}
      if(data.prix_moy){document.getElementById('pMoy').value=data.prix_moy;}
      if(data.prix_basse){document.getElementById('pBasse').value=data.prix_basse;}
      updNets();
      status.textContent=`✓ Calculé — Score: ${data.score}/100 · Bien: ${data.bench_key}`;
      status.style.color='#2a7a2a';
    }
  }catch(e){
    status.textContent='⚠ Erreur de calcul'; status.style.color='#c00';
  }
}

updNav(); updNets();
</script>
</body>
</html>"""

if __name__ == '__main__':
    port = int(os.environ.get('PORT', 5050))
    on_server = bool(os.environ.get('RENDER'))
    if not on_server:
        def open_browser():
            import time; time.sleep(1.2)
            webbrowser.open(f'http://localhost:{port}')
        threading.Thread(target=open_browser, daemon=True).start()
        print("\n  AZURKEYS · Outil d'Estimation v2")
        print("  ─────────────────────────────────")
        print(f"  http://localhost:{port}\n")
    app.run(host='0.0.0.0' if on_server else '127.0.0.1', port=port, debug=False)
