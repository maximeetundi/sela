<div align="center">
  <img src="public/icon.png" alt="Logo Sela" width="128" />
  <h1>Sela — Bible &amp; Audio Locale</h1>
  <p><strong>Lecture biblique confortable, audio synchronisé, comparaison multi-versions et assistant d'étude IA — 100 % local, zéro compte requis.</strong></p>
  <p>
    <img src="https://img.shields.io/badge/Rust-bible--core-orange?style=flat-square&amp;logo=rust" alt="Rust" />
    <img src="https://img.shields.io/badge/Tauri-v2-24C8DB?style=flat-square&amp;logo=tauri&amp;logoColor=white" alt="Tauri v2" />
    <img src="https://img.shields.io/badge/React-19-61DAFB?style=flat-square&amp;logo=react&amp;logoColor=black" alt="React 19" />
    <img src="https://img.shields.io/badge/SQLite-FTS5-003B57?style=flat-square&amp;logo=sqlite&amp;logoColor=white" alt="SQLite FTS5" />
    <img src="https://img.shields.io/badge/100%25-Local-22c55e?style=flat-square" alt="100% Local" />
    <img src="https://img.shields.io/badge/Textes-Domaine%20public-6366f1?style=flat-square" alt="Domaine public" />
  </p>
  <p>
    <img src="docs/sela-social-preview.png" alt="Aperçu Sela — Bible &amp; Audio Locale" width="100%" />
  </p>
</div>

Application de lecture biblique française inspirée du confort visuel de `bible.com/fr/bible/`, enrichie d'un **mode Clair / Sépia / Sombre**, de **références croisées**, de **notes personnelles et surlignages colorés**, d'une section **Explorer** (verset du jour, thèmes, parcours locaux), d'une **recherche instantanée hors-ligne (SQLite FTS5)**, d'un **mode lecture parallèle** et d'un **lecteur audio MP3 avec gestionnaire hors-ligne**.

**100 % local, zéro compte utilisateur requis.**

## Contenu inclus (Domaine Public / Légal)
- **6 traductions écrites pré-installées (66 livres chacune)** dans `data/bible.sqlite` + **catalogue intégré de 21 versions curatées et du catalogue complet gratuit (`bolls.life`)** (FR, EN, ES, PT, DE, NL, RU, AR/RTL, HE/RTL, EL, SW, ZH, KO, LA...) téléchargeables en 1 clic directement depuis l'interface :
  - **Louis Segond 1910 (`ls1910`, FR)**
  - **Darby (`darby`, FR)**
  - **Martin 1744 (`martin`, FR)**
  - **Crampon 1923 (`crampon`, FR)**
  - **King James Version (`kjv`, EN)** — idéal pour la lecture parallèle bilingue !
  - **World English Bible (`web`, EN)**
- **Références croisées** (liens vers d'autres versets) importées depuis [OpenBible.info](https://www.openbible.info/labs/cross-references/) (licence CC-BY), classées par pertinence et affichées avec le texte du verset cible dans la traduction active.
- **Notes personnelles & surlignages colorés** (5 couleurs : jaune, bleu, vert, rose, violet) enregistrés dans SQLite avec filtrage **Tout / Notes / Surlignages**.
- **Explorer (sans compte)** : Verset du jour, passages incontournables, 10 thèmes bibliques et 4 parcours de lecture locaux avec progression sauvegardée dans SQLite.
- **Mode lecture parallèle illimité** (3 versions de la même langue par défaut, puis ajout/retrait libre d'autant de versions que souhaité avec défilement horizontal fluide sur mobile et desktop).
- **Objectifs de lecture indépendants** (modèles rapides ou sélection libre parmi les 66 livres, version dédiée par objectif, reprise exacte même après un détour vers d'autres versets).
- **Éditeur de notes d'étude complet** (modale spacieuse/plein écran, outils d'insertion, citation du verset, recherche et filtres dans l'onglet Notes).
- **Assistant IA d'étude biblique (chat style ChatGPT, local & distant)** : interface conversationnelle complète avec **mémoire multi-tours**, **historique persistant dans SQLite** (barre latérale repliable, recherche, groupement par date, renommage et suppression), **Projets / Groupes de méditation** (rattachement automatique des nouveaux chats + instructions dédiées), **page dédiée / mode ancré en côté / bulle réduite**, **références bibliques cliquables**, étude par verset(s) ou **chapitre entier** (`✨`), **cadre strict 100 % Parole de Dieu + protection anti prompt-injection**, et enregistrement des réponses en notes. Compatible **Ollama**, **LM Studio / serveur local**, **Google Gemini**, **OpenAI**, **Anthropic Claude**, **Mistral AI**, **Groq**, **OpenRouter** et tout serveur OpenAI personnalisé (clés et modèles configurables dans *Paramètres IA* et stockés uniquement en local).
- **Synchronisation audio verset par verset** (hybride : horodatages exacts stockés dans SQLite `verse_timestamps` + estimation proportionnelle instantanée, bouton **`Écouter`** sur chaque verset, surlignage et défilement synchronisé en direct). Script autonome pour générer de nouveaux horodatages une seule fois : `scripts/align_audio_timestamps.py`.
- **Audio Bible français complet (Louis Segond 1910) — 100 % optionnel (0 Mo embarqué par défaut)** : 1 189 chapitres MP3 référencés depuis [Internet Archive — french_audiobible](https://archive.org/details/french_audiobible) (Domaine Public Mark 1.0).
  - Écoute immédiate en streaming sans occuper le disque, ou téléchargement local **à la demande** (par chapitre, par livre, Nouveau Testament ou Bible complète) selon le stockage disponible.
  - Import d'un dossier local de fichiers MP3 déjà présents sur disque, et réconciliation automatique au démarrage si des fichiers locaux sont absents.

## Architecture
- `bible-core/` : crate Rust indépendant (SQLite FTS5, import JSON, téléchargement audio atomique, serveur HTTP Axum avec streaming `Range 206`). Compile et se teste sur tous les OS **sans WebKitGTK**.
- `src/` : interface responsive **React + TypeScript + Tailwind CSS v4 + Vite**, avec polices **Source Serif 4** et **Inter** embarquées en local (100 % hors-ligne).
- `src-tauri/` : wrapper desktop multiplateforme **Tauri v2** (Linux, Windows, macOS) qui réutilise directement `bible-core` et lance un serveur audio local éphémère sur `127.0.0.1:0`.

## Lancement immédiat (Linux desktop installé sans WebKitGTK)
L'application **Sela** est installée dans le menu d'applications Ubuntu (icône **Sela**) et via la commande :
```bash
sela-bible
```
Ou en mode serveur web local :
```bash
cd /home/max/work/bible-locale
./start-local.sh
```
Puis ouvrez `http://127.0.0.1:3421` dans votre navigateur (PC, ou mobile sur le même réseau).

## Compilation en application Desktop native (Tauri v2)

### Ubuntu / Debian
Installez les dépendances système WebKitGTK / GTK3 une seule fois :
```bash
sudo apt update && sudo apt install -y \
  libwebkit2gtk-4.1-dev \
  libgtk-3-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev
```
Puis lancez en développement ou créez l'exécutable :
```bash
cd /home/max/work/bible-locale
npm run tauri dev      # mode fenêtre native dev
npm run tauri build    # génère .deb / .AppImage
```

### Windows & macOS
Avec Rust et Node.js installés :
```bash
npm install
npm run tauri build    # génère .msi/.exe sur Windows, .dmg/.app sur macOS
```

## Ré-initialiser ou mettre à jour la base locale
```bash
cd /home/max/work/bible-locale/bible-core
BIBLE_DATA_DIR=/home/max/work/bible-locale/data cargo run --release --bin bible-seed
```
Par défaut, `bible-seed` n'inclut **aucun fichier audio** (uniquement les 6 traductions écrites, les références croisées et le manifeste léger). Ajoutez `INCLUDE_DEMO_AUDIO=1` uniquement pour pré-télécharger Jean 1–3.

## Tests
```bash
cd /home/max/work/bible-locale/bible-core
cargo test
```

## Raccourcis clavier
- `Ctrl+K` / `⌘K` : ouvrir la recherche instantanée
- `←` / `→` : chapitre précédent / suivant
- `Espace` : lecture / pause audio (quand le lecteur est ouvert)

---

<div align="center">
  <img src="public/favicon.png" alt="Sela" width="24" />
  <br />
  <sub><strong>Sela</strong> — Lecture biblique locale &amp; sereine. Image de prévisualisation GitHub : <code>docs/sela-social-preview.png</code> (1280×640).</sub>
</div>
