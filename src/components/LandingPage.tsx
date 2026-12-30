import React, { useEffect } from "react";
import {
  AndroidLogo,
  AppleLogo,
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  Columns2,
  DesktopIcon,
  Download,
  GithubLogo,
  Globe,
  Headphones,
  LinuxLogo,
  Moon,
  Play,
  ShieldCheck,
  Sparkles,
  StickyNote,
  Sun,
  WifiSlash,
  WindowsLogo,
} from "./Icons";
import { useI18n } from "../lib/i18n";
import { ThemeMode } from "../lib/types";

export interface LandingPassageTarget {
  version?: string;
  bookNr: number;
  chapter: number;
}

interface LandingPageProps {
  theme: ThemeMode;
  onCycleTheme: () => void;
  onOpenLanguageModal: () => void;
  onEnterReader: (passage?: LandingPassageTarget) => void;
  onOpenAuth: () => void;
  isSignedIn: boolean;
  initialSection?: "top" | "download";
}

interface LandingCopy {
  navFeatures: string;
  navDownload: string;
  navFaq: string;
  navReadOnline: string;
  navSignIn: string;
  navAccount: string;
  eyebrow: string;
  heroTitleA: string;
  heroTitleAccent: string;
  heroTitleB: string;
  heroSubtitle: string;
  ctaAndroid: string;
  ctaReadWeb: string;
  quickLabel: string;
  quickPassages: Array<{ label: string; bookNr: number; chapter: number }>;
  previewRef: string;
  previewVersion: string;
  previewVerses: Array<{ num: number; text: string; active?: boolean }>;
  previewAiBadge: string;
  previewAiLine: string;
  previewAudioLabel: string;
  stats: Array<{ value: string; label: string }>;
  featuresEyebrow: string;
  featuresTitle: string;
  featuresSubtitle: string;
  features: Array<{ title: string; desc: string }>;
  downloadEyebrow: string;
  downloadTitle: string;
  downloadSubtitle: string;
  androidTag: string;
  androidTitle: string;
  androidMeta: string;
  androidDesc: string;
  androidSpecs: Array<{ label: string; value: string }>;
  androidBtn: string;
  androidSteps: string[];
  linuxTag: string;
  linuxTitle: string;
  linuxMeta: string;
  linuxDesc: string;
  linuxSpecs: Array<{ label: string; value: string }>;
  linuxBtn: string;
  linuxSteps: string[];
  webTag: string;
  webTitle: string;
  webMeta: string;
  webDesc: string;
  webSpecs: Array<{ label: string; value: string }>;
  webBtn: string;
  webSteps: string[];
  upcomingTitle: string;
  upcomingPlatforms: Array<{ os: string; arch: string; status: string }>;
  upcomingNote: string;
  githubLink: string;
  faqTitle: string;
  faq: Array<{ q: string; a: string }>;
  finalTitle: string;
  finalSubtitle: string;
  finalRead: string;
  finalDownload: string;
  footerTagline: string;
  footerRead: string;
  footerDownload: string;
  footerSitemap: string;
  footerGithub: string;
  themeLabel: Record<ThemeMode, string>;
}

const COPY_FR: LandingCopy = {
  navFeatures: "Fonctionnalités",
  navDownload: "Télécharger",
  navFaq: "FAQ",
  navReadOnline: "Lire en ligne",
  navSignIn: "Connexion",
  navAccount: "Mon compte",
  eyebrow: "Gratuit • Multi-versions • Audio synchronisé • Hors-ligne",
  heroTitleA: "La Parole de Dieu, ",
  heroTitleAccent: "vivante et synchronisée",
  heroTitleB: " partout avec vous.",
  heroSubtitle:
    "Lisez, écoutez verset par verset et étudiez la Bible en profondeur avec un assistant IA fidèle aux Écritures, des notes colorées, la comparaison parallèle et le mode hors-ligne sur mobile et ordinateur.",
  ctaAndroid: "Télécharger APK Android",
  ctaReadWeb: "Ouvrir la Bible en ligne",
  quickLabel: "Accès direct :",
  quickPassages: [
    { label: "Jean 3", bookNr: 43, chapter: 3 },
    { label: "Psaume 23", bookNr: 19, chapter: 23 },
    { label: "Romains 8", bookNr: 45, chapter: 8 },
    { label: "Genèse 1", bookNr: 1, chapter: 1 },
  ],
  previewRef: "Jean 1",
  previewVersion: "LSG 1910",
  previewVerses: [
    { num: 1, text: "Au commencement était la Parole, et la Parole était avec Dieu, et la Parole était Dieu." },
    { num: 4, text: "En elle était la vie, et la vie était la lumière des hommes.", active: true },
    { num: 5, text: "La lumière luit dans les ténèbres, et les ténèbres ne l’ont point reçue." },
  ],
  previewAiBadge: "Étude IA • Grec",
  previewAiLine: "« Logos » (Λόγος) : la Parole créatrice et révélée de Dieu.",
  previewAudioLabel: "Audio synchronisé • Arrière-plan actif",
  stats: [
    { value: "4", label: "Bibles audio alignées verset par verset (LSG 1910, KJV, WEB, RV 1909)" },
    { value: "66", label: "Livres canoniques avec lecture parallèle multi-versions" },
    { value: "10", label: "Langues d'interface, thème Sombre / Clair / Sépia" },
    { value: "IA", label: "Étude biblique guidée avec hébreu et grec mot à mot" },
  ],
  featuresEyebrow: "Conçue pour la méditation quotidienne",
  featuresTitle: "Tout ce qu'il faut pour lire, écouter et approfondir",
  featuresSubtitle:
    "Une expérience épurée, rapide et sans distraction — sur le web comme hors connexion.",
  features: [
    {
      title: "Audio synchronisé & arrière-plan",
      desc: "Écoutez LSG 1910, KJV, WEB et Reina-Valera avec suivi exact verset par verset, défilement intelligent, reconnexion automatique et contrôles sur l'écran de verrouillage.",
    },
    {
      title: "Assistant d'étude biblique IA",
      desc: "Posez vos questions sur un verset ou un chapitre entier, demandez une analyse mot à mot en hébreu ou grec, dans un cadre strictement centré sur la Parole de Dieu.",
    },
    {
      title: "Lecture parallèle multi-versions",
      desc: "Affichez jusqu'à plusieurs traductions côte à côte ou verset par verset pour comparer instantanément les nuances du texte.",
    },
    {
      title: "Vrai mode hors-ligne",
      desc: "Sur Android et Linux Desktop, téléchargez vos Bibles et vos chapitres audio pour continuer à lire et écouter même sans connexion Internet.",
    },
    {
      title: "Notes, surlignages & objectifs",
      desc: "Surlignez en 5 couleurs, rédigez vos méditations, suivez vos plans et objectifs de lecture et synchronisez tout avec votre compte Sela.",
    },
    {
      title: "Confort de lecture absolu",
      desc: "Modes Sombre, Clair et Sépia, typographie éditoriale Source Serif 4, défilement automatique réglable et navigation clavier rapide.",
    },
  ],
  downloadEyebrow: "Disponible maintenant",
  downloadTitle: "Téléchargez Sela sur vos appareils",
  downloadSubtitle:
    "Installez l'application native pour le hors-ligne et l'audio en arrière-plan, ou ouvrez la version web instantanément.",
  androidTag: "Recommandé • Mobile",
  androidTitle: "Android",
  androidMeta: "38,6 Mo • Android 7.0+ (API 24+)",
  androidDesc:
    "Application native avec téléchargement hors-ligne, barre de progression, audio en arrière-plan et notification média.",
  androidSpecs: [
    { label: "Système", value: "Android 7.0+ (API 24+)" },
    { label: "Architectures", value: "arm64-v8a · armeabi-v7a · x86_64 · x86" },
    { label: "Format & taille", value: "APK universel signé v2/v3 · 38,6 Mo" },
  ],
  androidBtn: "Télécharger l'APK",
  androidSteps: [
    "Téléchargez Sela-Bible-Android.apk",
    "Ouvrez le fichier et autorisez la source",
    "Profitez de la lecture hors-ligne et de l'audio",
  ],
  linuxTag: "Ordinateur",
  linuxTitle: "Linux Desktop",
  linuxMeta: "6,8 Mo • x86_64 / amd64 (64 bits)",
  linuxDesc:
    "Application native avec icône dans la zone de notification, fermeture vers le tray et contrôles multimédia système MPRIS2.",
  linuxSpecs: [
    { label: "Système", value: "Ubuntu 24.04+ · Mint 22+ · Debian 13+ · Fedora 40+ · Arch (glibc 2.39+)" },
    { label: "Architecture", value: "x86_64 / amd64 (64 bits)" },
    { label: "Format & taille", value: "Archive .tar.gz + install.sh · 6,8 Mo" },
  ],
  linuxBtn: "Télécharger (.tar.gz)",
  linuxSteps: [
    "Extrayez l'archive téléchargée",
    "Lancez ./install.sh dans le dossier",
    "Ouvrez « Sela » depuis vos applications",
  ],
  webTag: "Instantané • Sans installation",
  webTitle: "Version Web / PWA",
  webMeta: "0 Mo • Tous systèmes & architectures",
  webDesc:
    "Aucun téléchargement requis : lisez, écoutez en streaming, étudiez avec l'IA et ajoutez Sela à votre écran d'accueil.",
  webSpecs: [
    { label: "Systèmes", value: "Windows · macOS · iOS · iPadOS · Android · Linux" },
    { label: "Architectures", value: "Toutes (x86_64, ARM64, Apple Silicon)" },
    { label: "Navigateurs", value: "Chrome · Safari · Firefox · Edge (0 Mo)" },
  ],
  webBtn: "Ouvrir la Bible Web",
  webSteps: [
    "Cliquez sur « Ouvrir la Bible Web »",
    "Connectez-vous pour synchroniser vos notes",
    "Ajoutez à l'écran d'accueil si souhaité",
  ],
  upcomingTitle: "Installateurs natifs en préparation",
  upcomingPlatforms: [
    { os: "Windows 10/11", arch: "x64 & ARM64", status: "Bientôt" },
    { os: "macOS", arch: "Apple Silicon & Intel", status: "Bientôt" },
    { os: "iOS / iPadOS", arch: "ARM64", status: "Bientôt" },
  ],
  upcomingNote:
    "En attendant les versions natives, utilisez la version Web / PWA complète sur ces systèmes.",
  githubLink: "Code source sur GitHub",
  faqTitle: "Questions fréquentes",
  faq: [
    {
      q: "Sela est-il gratuit ?",
      a: "Oui, la lecture de la Bible, l'audio synchronisé, la comparaison parallèle, le mode hors-ligne et les objectifs de lecture sont gratuits. Un quota généreux d'étude IA est également inclus avec chaque compte gratuit.",
    },
    {
      q: "Comment installer l'APK Android en toute sécurité ?",
      a: "L'APK est compilé directement depuis le projet Sela et signé (v2/v3). Après le téléchargement, appuyez sur le fichier et autorisez votre navigateur à installer des applications si Android le demande.",
    },
    {
      q: "Puis-je écouter la Bible écran éteint ou hors connexion ?",
      a: "Oui. Sur Android et Linux Desktop, l'audio continue en arrière-plan avec passage automatique au chapitre suivant et contrôles dans la notification. En téléchargeant un livre, la lecture fonctionne sans Internet.",
    },
    {
      q: "Mes notes et surlignages sont-ils sauvegardés ?",
      a: "Sur ordinateur et mobile, vos données sont conservées localement. En vous connectant avec votre compte Sela (e-mail + PIN + code OTP), elles sont synchronisées entre le Web, Desktop et Android.",
    },
  ],
  finalTitle: "Commencez votre lecture aujourd'hui",
  finalSubtitle: "Ouvrez un chapitre en ligne instantanément ou installez Sela sur votre téléphone.",
  finalRead: "Lire la Bible maintenant",
  finalDownload: "Télécharger l'APK",
  footerTagline: "La Bible lue, écoutée et étudiée en profondeur.",
  footerRead: "Lecteur Web",
  footerDownload: "Téléchargements",
  footerSitemap: "Sitemap",
  footerGithub: "GitHub",
  themeLabel: { dark: "Sombre", light: "Clair", sepia: "Sépia" },
};

const COPY_EN: LandingCopy = {
  navFeatures: "Features",
  navDownload: "Download",
  navFaq: "FAQ",
  navReadOnline: "Read online",
  navSignIn: "Sign in",
  navAccount: "Account",
  eyebrow: "Free • Multi-version • Synced audio • Offline",
  heroTitleA: "God's Word, ",
  heroTitleAccent: "alive and in sync",
  heroTitleB: " wherever you go.",
  heroSubtitle:
    "Read, listen verse by verse, and study Scripture deeply with a Scripture-grounded AI assistant, color highlights, parallel comparison, and full offline support on mobile and desktop.",
  ctaAndroid: "Download Android APK",
  ctaReadWeb: "Open Web Bible",
  quickLabel: "Jump right in:",
  quickPassages: [
    { label: "John 3", bookNr: 43, chapter: 3 },
    { label: "Psalm 23", bookNr: 19, chapter: 23 },
    { label: "Romans 8", bookNr: 45, chapter: 8 },
    { label: "Genesis 1", bookNr: 1, chapter: 1 },
  ],
  previewRef: "John 1",
  previewVersion: "KJV",
  previewVerses: [
    { num: 1, text: "In the beginning was the Word, and the Word was with God, and the Word was God." },
    { num: 4, text: "In him was life; and the life was the light of men.", active: true },
    { num: 5, text: "And the light shineth in darkness; and the darkness comprehended it not." },
  ],
  previewAiBadge: "AI Study • Greek",
  previewAiLine: "“Logos” (Λόγος): the creative, eternal Word of God revealed.",
  previewAudioLabel: "Synced audio • Background ready",
  stats: [
    { value: "4", label: "Verse-aligned audio Bibles (LSG 1910, KJV, WEB, RV 1909)" },
    { value: "66", label: "Canonical books with parallel multi-version reading" },
    { value: "10", label: "Interface languages with Dark, Light & Sepia themes" },
    { value: "AI", label: "Guided Bible study with Hebrew & Greek word-by-word" },
  ],
  featuresEyebrow: "Built for daily devotion",
  featuresTitle: "Everything to read, listen, and go deeper",
  featuresSubtitle: "Clean, fast, distraction-free — online or completely offline.",
  features: [
    {
      title: "Synced audio & background play",
      desc: "Listen to LSG 1910, KJV, WEB, and Reina-Valera with verse-by-verse alignment, smart auto-scroll, stall recovery, and lock-screen controls.",
    },
    {
      title: "Scripture-focused AI assistant",
      desc: "Explore any verse or chapter with word-by-word Hebrew and Greek analysis, safeguarded to stay strictly centered on the Bible.",
    },
    {
      title: "Parallel multi-version reading",
      desc: "View translations side by side or aligned verse by verse to compare every nuance instantaneously.",
    },
    {
      title: "True offline mode",
      desc: "On Android and Linux Desktop, download Bibles and audio chapters to read and listen with zero internet connection.",
    },
    {
      title: "Notes, highlights & goals",
      desc: "Highlight in 5 colors, journal reflections, track reading goals, and sync across devices with your Sela account.",
    },
    {
      title: "Reading comfort perfected",
      desc: "Dark, Light, and Sepia themes, Source Serif 4 editorial typography, smooth auto-scroll, and keyboard shortcuts.",
    },
  ],
  downloadEyebrow: "Available now",
  downloadTitle: "Get Sela on your devices",
  downloadSubtitle:
    "Install the native app for offline downloads and background audio, or launch the web reader instantly.",
  androidTag: "Recommended • Mobile",
  androidTitle: "Android",
  androidMeta: "38.6 MB • Android 7.0+ (API 24+)",
  androidDesc:
    "Native app with offline downloads, live progress bar, background playback, and lock-screen media widget.",
  androidSpecs: [
    { label: "System", value: "Android 7.0+ (API 24+)" },
    { label: "Architectures", value: "arm64-v8a · armeabi-v7a · x86_64 · x86" },
    { label: "Package & size", value: "Universal APK (v2/v3 signed) · 38.6 MB" },
  ],
  androidBtn: "Download APK",
  androidSteps: [
    "Download Sela-Bible-Android.apk",
    "Open the file and allow installation",
    "Enjoy offline reading and background audio",
  ],
  linuxTag: "Desktop",
  linuxTitle: "Linux Desktop",
  linuxMeta: "6.8 MB • x86_64 / amd64 (64-bit)",
  linuxDesc:
    "Native desktop app with system tray icon, close-to-tray background playback, and MPRIS2 media controls.",
  linuxSpecs: [
    { label: "System", value: "Ubuntu 24.04+ · Mint 22+ · Debian 13+ · Fedora 40+ · Arch (glibc 2.39+)" },
    { label: "Architecture", value: "x86_64 / amd64 (64-bit)" },
    { label: "Package & size", value: ".tar.gz archive + install.sh · 6.8 MB" },
  ],
  linuxBtn: "Download (.tar.gz)",
  linuxSteps: [
    "Extract the downloaded archive",
    "Run ./install.sh inside the folder",
    "Launch “Sela” from your app menu",
  ],
  webTag: "Instant • No install",
  webTitle: "Web App / PWA",
  webMeta: "0 MB • All OS & architectures",
  webDesc:
    "Zero downloads needed: read, stream audio, study with AI, and add Sela to your home screen.",
  webSpecs: [
    { label: "Systems", value: "Windows · macOS · iOS · iPadOS · Android · Linux" },
    { label: "Architectures", value: "All (x86_64, ARM64, Apple Silicon)" },
    { label: "Browsers", value: "Chrome · Safari · Firefox · Edge (0 MB)" },
  ],
  webBtn: "Open Web Bible",
  webSteps: [
    "Click “Open Web Bible”",
    "Sign in to sync notes and highlights",
    "Optionally add to your home screen",
  ],
  upcomingTitle: "Native installers on the roadmap",
  upcomingPlatforms: [
    { os: "Windows 10/11", arch: "x64 & ARM64", status: "Soon" },
    { os: "macOS", arch: "Apple Silicon & Intel", status: "Soon" },
    { os: "iOS / iPadOS", arch: "ARM64", status: "Soon" },
  ],
  upcomingNote:
    "In the meantime, use the full Web App / PWA on these platforms.",
  githubLink: "Source code on GitHub",
  faqTitle: "Frequently asked questions",
  faq: [
    {
      q: "Is Sela free?",
      a: "Yes. Reading, synced audio, parallel view, offline downloads, and reading goals are free. A generous AI study quota is also included with every free account.",
    },
    {
      q: "How do I safely install the Android APK?",
      a: "The APK is built directly from the Sela repository and signed (v2/v3). Tap the downloaded file and allow your browser to install apps if prompted by Android.",
    },
    {
      q: "Can I listen with the screen off or offline?",
      a: "Yes. On Android and Linux Desktop, audio plays in the background with auto-next chapter and lock-screen controls. Downloaded books work fully offline.",
    },
    {
      q: "Are my notes and highlights synced?",
      a: "Desktop and mobile store data locally first. Sign in with your Sela account (email + PIN + OTP) to sync seamlessly across Web, Desktop, and Android.",
    },
  ],
  finalTitle: "Start reading today",
  finalSubtitle: "Open any chapter online instantly or install Sela on your phone.",
  finalRead: "Read the Bible now",
  finalDownload: "Download APK",
  footerTagline: "Read, listen, and study the Bible deeply.",
  footerRead: "Web Reader",
  footerDownload: "Downloads",
  footerSitemap: "Sitemap",
  footerGithub: "GitHub",
  themeLabel: { dark: "Dark", light: "Light", sepia: "Sepia" },
};

const COPY_ES: LandingCopy = {
  ...COPY_EN,
  navFeatures: "Funciones",
  navDownload: "Descargar",
  navFaq: "Preguntas",
  navReadOnline: "Leer en línea",
  navSignIn: "Entrar",
  navAccount: "Mi cuenta",
  eyebrow: "Gratis • Multiversión • Audio sincronizado • Sin conexión",
  heroTitleA: "La Palabra de Dios, ",
  heroTitleAccent: "viva y sincronizada",
  heroTitleB: " dondequiera que vayas.",
  heroSubtitle:
    "Lee, escucha versículo a versículo y profundiza en las Escrituras con un asistente de IA centrado en la Biblia, notas, comparación paralela y modo sin conexión.",
  ctaAndroid: "Descargar APK Android",
  ctaReadWeb: "Abrir Biblia Web",
  quickLabel: "Acceso rápido:",
  quickPassages: [
    { label: "Juan 3", bookNr: 43, chapter: 3 },
    { label: "Salmo 23", bookNr: 19, chapter: 23 },
    { label: "Romanos 8", bookNr: 45, chapter: 8 },
    { label: "Génesis 1", bookNr: 1, chapter: 1 },
  ],
  downloadEyebrow: "Disponible ahora",
  downloadTitle: "Descarga Sela en tus dispositivos",
  downloadSubtitle:
    "Instala la app nativa para leer y escuchar sin conexión, o abre la versión web al instante.",
  androidSpecs: [
    { label: "Sistema", value: "Android 7.0+ (API 24+)" },
    { label: "Arquitecturas", value: "arm64-v8a · armeabi-v7a · x86_64 · x86" },
    { label: "Formato y tamaño", value: "APK universal firmado v2/v3 · 38,6 MB" },
  ],
  linuxSpecs: [
    { label: "Sistema", value: "Ubuntu 24.04+ · Mint 22+ · Debian 13+ · Fedora 40+ · Arch (glibc 2.39+)" },
    { label: "Arquitectura", value: "x86_64 / amd64 (64 bits)" },
    { label: "Formato y tamaño", value: "Archivo .tar.gz + install.sh · 6,8 MB" },
  ],
  webSpecs: [
    { label: "Sistemas", value: "Windows · macOS · iOS · iPadOS · Android · Linux" },
    { label: "Arquitecturas", value: "Todas (x86_64, ARM64, Apple Silicon)" },
    { label: "Navegadores", value: "Chrome · Safari · Firefox · Edge (0 MB)" },
  ],
  upcomingTitle: "Instaladores nativos en camino",
  upcomingPlatforms: [
    { os: "Windows 10/11", arch: "x64 & ARM64", status: "Pronto" },
    { os: "macOS", arch: "Apple Silicon & Intel", status: "Pronto" },
    { os: "iOS / iPadOS", arch: "ARM64", status: "Pronto" },
  ],
  upcomingNote:
    "Mientras tanto, usa la versión Web / PWA completa en estas plataformas.",
  androidBtn: "Descargar APK",
  linuxBtn: "Descargar (.tar.gz)",
  webBtn: "Abrir Biblia Web",
  finalTitle: "Empieza a leer hoy",
  finalRead: "Leer ahora",
  finalDownload: "Descargar APK",
  themeLabel: { dark: "Oscuro", light: "Claro", sepia: "Sepia" },
};

const FEATURE_ICONS = [
  Headphones,
  Sparkles,
  Columns2,
  WifiSlash,
  StickyNote,
  BookOpen,
];

export const LandingPage: React.FC<LandingPageProps> = ({
  theme,
  onCycleTheme,
  onOpenLanguageModal,
  onEnterReader,
  onOpenAuth,
  isSignedIn,
  initialSection = "top",
}) => {
  const { lang, meta } = useI18n();
  const copy = lang === "fr" ? COPY_FR : lang === "es" ? COPY_ES : COPY_EN;

  useEffect(() => {
    if (initialSection === "download") {
      const t = window.setTimeout(() => {
        document.getElementById("download")?.scrollIntoView({ behavior: "smooth" });
      }, 60);
      return () => window.clearTimeout(t);
    }
    window.scrollTo({ top: 0, left: 0, behavior: "instant" as ScrollBehavior });
  }, [initialSection]);

  const scrollToSection = (id: string) => {
    document.getElementById(id)?.scrollIntoView({ behavior: "smooth" });
  };

  return (
    <div
      className="relative min-h-screen w-full overflow-x-clip"
      style={{ backgroundColor: "var(--bg-canvas)", color: "var(--text-primary)" }}
    >
      {/* Halo ambiant discret */}
      <div
        className="pointer-events-none fixed inset-x-0 top-0 h-[560px] opacity-40"
        style={{
          background:
            "radial-gradient(ellipse 68% 55% at 50% -10%, rgba(168, 42, 36, 0.34), transparent 72%), radial-gradient(ellipse 35% 40% at 82% 18%, rgba(217, 164, 65, 0.18), transparent 70%)",
        }}
      />

      {/* En-tête collant */}
      <header
        className="sticky top-0 z-40 border-b backdrop-blur-xl"
        style={{
          backgroundColor: "var(--player-bg)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="mx-auto flex h-16 max-w-6xl items-center justify-between gap-3 px-4 sm:px-6">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })}
            className="flex shrink-0 items-center gap-2.5 text-left"
          >
            <img
              src="/icon.png"
              alt="Sela"
              className="h-9 w-9 rounded-xl object-cover shadow-sm"
            />
            <span className="text-lg font-extrabold tracking-tight">Sela</span>
          </button>

          <nav className="hidden items-center gap-6 md:flex">
            <button
              type="button"
              onClick={() => scrollToSection("features")}
              className="text-sm font-medium transition-opacity hover:opacity-100 opacity-80"
              style={{ color: "var(--text-nav)" }}
            >
              {copy.navFeatures}
            </button>
            <button
              type="button"
              onClick={() => scrollToSection("download")}
              className="text-sm font-medium transition-opacity hover:opacity-100 opacity-80"
              style={{ color: "var(--text-nav)" }}
            >
              {copy.navDownload}
            </button>
            <button
              type="button"
              onClick={() => scrollToSection("faq")}
              className="text-sm font-medium transition-opacity hover:opacity-100 opacity-80"
              style={{ color: "var(--text-nav)" }}
            >
              {copy.navFaq}
            </button>
          </nav>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCycleTheme}
              className="flex h-9 w-9 items-center justify-center rounded-full border transition-colors hover:opacity-90"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--bg-elevated)",
                color: "var(--text-primary)",
              }}
              title={copy.themeLabel[theme]}
              aria-label={copy.themeLabel[theme]}
            >
              {theme === "dark" ? (
                <Moon className="h-4 w-4" />
              ) : (
                <Sun className="h-4 w-4" />
              )}
            </button>

            <button
              type="button"
              onClick={onOpenLanguageModal}
              className="flex h-9 items-center gap-1.5 rounded-full border px-3 text-xs font-bold transition-colors hover:opacity-90"
              style={{
                borderColor: "var(--border-subtle)",
                backgroundColor: "var(--bg-elevated)",
                color: "var(--text-primary)",
              }}
              title={meta.label}
            >
              <Globe className="h-4 w-4 shrink-0" />
              <span>{meta.short}</span>
            </button>

            <button
              type="button"
              onClick={onOpenAuth}
              className="hidden h-9 items-center rounded-full border px-3.5 text-xs font-semibold transition-colors hover:opacity-90 sm:flex"
              style={{
                borderColor: "var(--border-subtle)",
                color: "var(--text-nav)",
              }}
            >
              {isSignedIn ? copy.navAccount : copy.navSignIn}
            </button>

            <button
              type="button"
              onClick={() => onEnterReader()}
              className="flex h-9 items-center gap-1.5 rounded-full px-3.5 text-xs font-bold transition-transform active:scale-[0.98] sm:px-4"
              style={{
                backgroundColor: "var(--inverse-bg-pure)",
                color: "var(--inverse-fg)",
              }}
            >
              <span className="whitespace-nowrap">{copy.navReadOnline}</span>
              <ArrowRight className="h-3.5 w-3.5 hidden sm:inline" />
            </button>
          </div>
        </div>
      </header>

      <main className="relative z-10">
        {/* Hero */}
        <section className="mx-auto grid max-w-6xl items-center gap-10 px-4 pb-16 pt-12 sm:px-6 md:pt-20 lg:grid-cols-[1.08fr_0.92fr] lg:gap-12 lg:pb-24">
          <div className="text-center lg:text-left">
            <div
              className="mb-5 inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-[11px] font-semibold tracking-wide sm:text-xs"
              style={{
                borderColor: "rgba(217, 164, 65, 0.35)",
                backgroundColor: "var(--bg-elevated)",
                color: "var(--text-nav)",
              }}
            >
              <Sparkles className="h-3.5 w-3.5 shrink-0" style={{ color: "#d9a441" }} />
              <span>{copy.eyebrow}</span>
            </div>

            <h1
              className="font-serif-reader text-4xl font-bold leading-[1.12] tracking-tight sm:text-5xl lg:text-[56px]"
              style={{ color: "var(--text-primary)" }}
            >
              {copy.heroTitleA}
              <span style={{ color: "var(--accent)" }}>{copy.heroTitleAccent}</span>
              {copy.heroTitleB}
            </h1>

            <p
              className="mx-auto mt-5 max-w-xl text-base leading-relaxed sm:text-[17px] lg:mx-0"
              style={{ color: "var(--text-secondary)" }}
            >
              {copy.heroSubtitle}
            </p>

            <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center lg:justify-start">
              <a
                href="/downloads/sela-android-universal.apk"
                download="Sela-Bible-Android.apk"
                className="flex h-12 items-center justify-center gap-2.5 rounded-full px-6 text-sm font-bold text-white shadow-lg transition-transform hover:brightness-110 active:scale-[0.98]"
                style={{
                  background: "linear-gradient(135deg, #7d1f1a 0%, #c9332b 100%)",
                }}
              >
                <AndroidLogo className="h-5 w-5 shrink-0" />
                <span>{copy.ctaAndroid}</span>
                <Download className="h-4 w-4 shrink-0 opacity-90" />
              </a>

              <button
                type="button"
                onClick={() => onEnterReader()}
                className="flex h-12 items-center justify-center gap-2 rounded-full border px-6 text-sm font-bold transition-colors hover:opacity-90 active:scale-[0.98]"
                style={{
                  borderColor: "var(--border-strong)",
                  backgroundColor: "var(--bg-elevated)",
                  color: "var(--text-primary)",
                }}
              >
                <BookOpen className="h-4.5 w-4.5 shrink-0" />
                <span>{copy.ctaReadWeb}</span>
                <ArrowRight className="h-4 w-4 shrink-0" />
              </button>
            </div>

            {/* Raccourcis de lecture */}
            <div className="mt-7 flex flex-wrap items-center justify-center gap-2 lg:justify-start">
              <span className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                {copy.quickLabel}
              </span>
              {copy.quickPassages.map((p) => (
                <button
                  key={`${p.bookNr}:${p.chapter}`}
                  type="button"
                  onClick={() => onEnterReader({ bookNr: p.bookNr, chapter: p.chapter })}
                  className="rounded-full border px-3 py-1 text-xs font-semibold transition-colors hover:opacity-90"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--bg-elevated)",
                    color: "var(--text-nav)",
                  }}
                >
                  {p.label}
                </button>
              ))}
            </div>
          </div>

          {/* Maquette interactive de l'application */}
          <div className="mx-auto w-full max-w-[460px]">
            <div
              className="relative overflow-hidden rounded-[28px] border p-5 sm:p-6"
              style={{
                backgroundColor: "var(--bg-elevated)",
                borderColor: "var(--border-subtle)",
                boxShadow: "var(--shadow-soft)",
              }}
            >
              {/* Barre supérieure simulée */}
              <div
                className="mb-4 flex items-center justify-between border-b pb-3"
                style={{ borderColor: "var(--border-subtle)" }}
              >
                <div className="flex items-center gap-2">
                  <img
                    src="/icon.png"
                    alt="Sela"
                    className="h-6 w-6 rounded-md object-cover"
                  />
                  <span className="text-sm font-bold">{copy.previewRef}</span>
                  <span
                    className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                    style={{
                      backgroundColor: "var(--bg-secondary)",
                      color: "var(--text-secondary)",
                    }}
                  >
                    {copy.previewVersion}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-full"
                    style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                  >
                    <Headphones className="h-3.5 w-3.5" />
                  </span>
                  <span
                    className="flex h-7 w-7 items-center justify-center rounded-full"
                    style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                  </span>
                </div>
              </div>

              {/* Versets mis en forme */}
              <div className="space-y-3 font-serif-reader text-[16px] leading-[1.7] sm:text-[17px]">
                {copy.previewVerses.map((v) => (
                  <p
                    key={v.num}
                    className="rounded-xl px-3 py-2 transition-colors"
                    style={{
                      backgroundColor: v.active ? "var(--accent-soft)" : "transparent",
                      borderLeft: v.active ? "3px solid var(--accent)" : "3px solid transparent",
                      color: "var(--text-body)",
                    }}
                  >
                    <sup
                      className="mr-1.5 font-sans text-[11px] font-bold"
                      style={{ color: v.active ? "var(--accent)" : "var(--text-muted)" }}
                    >
                      {v.num}
                    </sup>
                    {v.text}
                  </p>
                ))}
              </div>

              {/* Pastille Étude IA */}
              <div
                className="mt-4 flex items-start gap-2.5 rounded-2xl border p-3"
                style={{
                  borderColor: "rgba(91, 151, 223, 0.3)",
                  backgroundColor: "var(--blue-soft)",
                }}
              >
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0" style={{ color: "var(--blue)" }} />
                <div className="min-w-0">
                  <div className="text-[11px] font-bold" style={{ color: "var(--blue)" }}>
                    {copy.previewAiBadge}
                  </div>
                  <p className="mt-0.5 text-xs leading-relaxed" style={{ color: "var(--text-body)" }}>
                    {copy.previewAiLine}
                  </p>
                </div>
              </div>

              {/* Mini lecteur audio */}
              <div
                className="mt-4 flex items-center gap-3 rounded-2xl border px-3.5 py-2.5"
                style={{
                  borderColor: "var(--border-subtle)",
                  backgroundColor: "var(--bg-canvas)",
                }}
              >
                <button
                  type="button"
                  onClick={() => onEnterReader({ bookNr: 43, chapter: 1 })}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white"
                  style={{ backgroundColor: "var(--accent)" }}
                  aria-label="Play"
                >
                  <Play className="h-4 w-4 translate-x-0.5" />
                </button>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[11px] font-semibold">
                    {copy.previewAudioLabel}
                  </div>
                  <div
                    className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full"
                    style={{ backgroundColor: "var(--bg-secondary)" }}
                  >
                    <div
                      className="h-full w-[42%] rounded-full"
                      style={{ backgroundColor: "var(--accent)" }}
                    />
                  </div>
                </div>
                <span className="text-[10px] font-semibold tabular-nums" style={{ color: "var(--text-muted)" }}>
                  1:18 / 3:06
                </span>
              </div>
            </div>
          </div>
        </section>

        {/* Barre de chiffres clés */}
        <section
          className="border-y"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="mx-auto grid max-w-6xl grid-cols-2 gap-6 px-4 py-9 sm:px-6 lg:grid-cols-4">
            {copy.stats.map((s) => (
              <div key={s.label} className="text-center lg:text-left">
                <div
                  className="font-serif-reader text-3xl font-bold tracking-tight sm:text-4xl"
                  style={{ color: "var(--accent)" }}
                >
                  {s.value}
                </div>
                <p
                  className="mt-1.5 text-xs leading-relaxed sm:text-[13px]"
                  style={{ color: "var(--text-secondary)" }}
                >
                  {s.label}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Fonctionnalités */}
        <section id="features" className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
          <div className="mx-auto max-w-2xl text-center">
            <div
              className="text-xs font-bold uppercase tracking-widest"
              style={{ color: "var(--accent)" }}
            >
              {copy.featuresEyebrow}
            </div>
            <h2 className="font-serif-reader mt-2.5 text-3xl font-bold tracking-tight sm:text-4xl">
              {copy.featuresTitle}
            </h2>
            <p className="mt-3 text-sm leading-relaxed sm:text-base" style={{ color: "var(--text-secondary)" }}>
              {copy.featuresSubtitle}
            </p>
          </div>

          <div className="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">
            {copy.features.map((f, idx) => {
              const Icon = FEATURE_ICONS[idx % FEATURE_ICONS.length];
              return (
                <article
                  key={f.title}
                  className="rounded-3xl border p-6 transition-transform duration-200 hover:-translate-y-0.5"
                  style={{
                    backgroundColor: "var(--bg-elevated)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div
                    className="mb-4 flex h-11 w-11 items-center justify-center rounded-2xl"
                    style={{
                      backgroundColor: idx === 1 ? "var(--blue-soft)" : idx === 3 ? "var(--green-soft)" : "var(--accent-soft)",
                      color: idx === 1 ? "var(--blue)" : idx === 3 ? "var(--green)" : "var(--accent)",
                    }}
                  >
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="text-base font-bold">{f.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                    {f.desc}
                  </p>
                </article>
              );
            })}
          </div>
        </section>

        {/* Section Téléchargements */}
        <section
          id="download"
          className="border-y"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="mx-auto max-w-6xl px-4 py-16 sm:px-6 lg:py-24">
            <div className="mx-auto max-w-2xl text-center">
              <div
                className="text-xs font-bold uppercase tracking-widest"
                style={{ color: "var(--accent)" }}
              >
                {copy.downloadEyebrow}
              </div>
              <h2 className="font-serif-reader mt-2.5 text-3xl font-bold tracking-tight sm:text-4xl">
                {copy.downloadTitle}
              </h2>
              <p className="mt-3 text-sm leading-relaxed sm:text-base" style={{ color: "var(--text-secondary)" }}>
                {copy.downloadSubtitle}
              </p>
            </div>

            <div className="mt-12 grid gap-5 lg:grid-cols-3">
              {/* Android (Mise en avant) */}
              <div
                className="flex flex-col rounded-3xl border-2 p-6"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--accent)",
                  boxShadow: "var(--shadow-soft)",
                }}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className="rounded-full px-3 py-1 text-[11px] font-bold"
                    style={{ backgroundColor: "var(--accent-soft)", color: "var(--accent)" }}
                  >
                    {copy.androidTag}
                  </span>
                  <ShieldCheck className="h-5 w-5" style={{ color: "var(--green)" }} />
                </div>

                <div className="mt-5 flex items-center gap-3">
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-2xl text-white"
                    style={{ background: "linear-gradient(135deg, #7d1f1a 0%, #c9332b 100%)" }}
                  >
                    <AndroidLogo className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold">{copy.androidTitle}</h3>
                    <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                      {copy.androidMeta}
                    </p>
                  </div>
                </div>

                <p className="mt-4 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  {copy.androidDesc}
                </p>

                <dl
                  className="mt-4 space-y-2 rounded-2xl border p-3.5 text-[11px]"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--bg-elevated)",
                  }}
                >
                  {copy.androidSpecs.map((spec) => (
                    <div key={spec.label} className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                      <dt className="shrink-0 font-semibold" style={{ color: "var(--text-muted)" }}>
                        {spec.label}
                      </dt>
                      <dd className="font-mono text-[11px] font-medium leading-snug sm:text-right" style={{ color: "var(--text-primary)" }}>
                        {spec.value}
                      </dd>
                    </div>
                  ))}
                </dl>

                <ul className="mt-4 space-y-2 text-xs" style={{ color: "var(--text-nav)" }}>
                  {copy.androidSteps.map((step) => (
                    <li key={step} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: "var(--green)" }} />
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>

                <a
                  href="/downloads/sela-android-universal.apk"
                  download="Sela-Bible-Android.apk"
                  className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-bold text-white transition-transform hover:brightness-110 active:scale-[0.98]"
                  style={{ background: "linear-gradient(135deg, #7d1f1a 0%, #c9332b 100%)" }}
                >
                  <Download className="h-4 w-4" />
                  <span>{copy.androidBtn}</span>
                </a>
              </div>

              {/* Linux Desktop */}
              <div
                className="flex flex-col rounded-3xl border p-6"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <div>
                  <span
                    className="rounded-full px-3 py-1 text-[11px] font-bold"
                    style={{ backgroundColor: "var(--bg-secondary)", color: "var(--text-secondary)" }}
                  >
                    {copy.linuxTag}
                  </span>
                </div>

                <div className="mt-5 flex items-center gap-3">
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-2xl"
                    style={{ backgroundColor: "var(--bg-secondary)", color: "var(--text-primary)" }}
                  >
                    <LinuxLogo className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold">{copy.linuxTitle}</h3>
                    <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                      {copy.linuxMeta}
                    </p>
                  </div>
                </div>

                <p className="mt-4 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  {copy.linuxDesc}
                </p>

                <dl
                  className="mt-4 space-y-2 rounded-2xl border p-3.5 text-[11px]"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--bg-elevated)",
                  }}
                >
                  {copy.linuxSpecs.map((spec) => (
                    <div key={spec.label} className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                      <dt className="shrink-0 font-semibold" style={{ color: "var(--text-muted)" }}>
                        {spec.label}
                      </dt>
                      <dd className="font-mono text-[11px] font-medium leading-snug sm:text-right" style={{ color: "var(--text-primary)" }}>
                        {spec.value}
                      </dd>
                    </div>
                  ))}
                </dl>

                <ul className="mt-4 space-y-2 text-xs" style={{ color: "var(--text-nav)" }}>
                  {copy.linuxSteps.map((step) => (
                    <li key={step} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: "var(--blue)" }} />
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>

                <a
                  href="/downloads/sela-linux-x86_64.tar.gz"
                  download="sela-linux-x86_64.tar.gz"
                  className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-full border text-sm font-bold transition-colors hover:opacity-90 active:scale-[0.98]"
                  style={{
                    borderColor: "var(--border-strong)",
                    backgroundColor: "var(--bg-elevated)",
                    color: "var(--text-primary)",
                  }}
                >
                  <Download className="h-4 w-4" />
                  <span>{copy.linuxBtn}</span>
                </a>
              </div>

              {/* Web / PWA */}
              <div
                className="flex flex-col rounded-3xl border p-6"
                style={{
                  backgroundColor: "var(--bg-canvas)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <div>
                  <span
                    className="rounded-full px-3 py-1 text-[11px] font-bold"
                    style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
                  >
                    {copy.webTag}
                  </span>
                </div>

                <div className="mt-5 flex items-center gap-3">
                  <div
                    className="flex h-12 w-12 items-center justify-center rounded-2xl"
                    style={{ backgroundColor: "var(--blue-soft)", color: "var(--blue)" }}
                  >
                    <DesktopIcon className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="text-xl font-bold">{copy.webTitle}</h3>
                    <p className="text-xs font-medium" style={{ color: "var(--text-muted)" }}>
                      {copy.webMeta}
                    </p>
                  </div>
                </div>

                <p className="mt-4 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  {copy.webDesc}
                </p>

                <dl
                  className="mt-4 space-y-2 rounded-2xl border p-3.5 text-[11px]"
                  style={{
                    borderColor: "var(--border-subtle)",
                    backgroundColor: "var(--bg-elevated)",
                  }}
                >
                  {copy.webSpecs.map((spec) => (
                    <div key={spec.label} className="flex flex-col gap-0.5 sm:flex-row sm:items-baseline sm:justify-between sm:gap-3">
                      <dt className="shrink-0 font-semibold" style={{ color: "var(--text-muted)" }}>
                        {spec.label}
                      </dt>
                      <dd className="font-mono text-[11px] font-medium leading-snug sm:text-right" style={{ color: "var(--text-primary)" }}>
                        {spec.value}
                      </dd>
                    </div>
                  ))}
                </dl>

                <ul className="mt-4 space-y-2 text-xs" style={{ color: "var(--text-nav)" }}>
                  {copy.webSteps.map((step) => (
                    <li key={step} className="flex items-start gap-2">
                      <Check className="mt-0.5 h-3.5 w-3.5 shrink-0" style={{ color: "var(--blue)" }} />
                      <span>{step}</span>
                    </li>
                  ))}
                </ul>

                <button
                  type="button"
                  onClick={() => onEnterReader()}
                  className="mt-6 flex h-12 w-full items-center justify-center gap-2 rounded-full text-sm font-bold transition-transform hover:opacity-90 active:scale-[0.98]"
                  style={{
                    backgroundColor: "var(--inverse-bg-pure)",
                    color: "var(--inverse-fg)",
                  }}
                >
                  <BookOpen className="h-4 w-4" />
                  <span>{copy.webBtn}</span>
                </button>
              </div>
            </div>

            {/* Plateformes à venir + GitHub */}
            <div
              className="mt-8 rounded-2xl border p-5"
              style={{ borderColor: "var(--border-subtle)", backgroundColor: "var(--bg-canvas)" }}
            >
              <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                    <WindowsLogo className="h-4 w-4 shrink-0" />
                    <AppleLogo className="h-4 w-4 shrink-0" />
                    <span>{copy.upcomingTitle}</span>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-2">
                    {copy.upcomingPlatforms.map((plat) => (
                      <div
                        key={plat.os}
                        className="inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs"
                        style={{
                          borderColor: "var(--border-subtle)",
                          backgroundColor: "var(--bg-elevated)",
                        }}
                      >
                        <span className="font-bold" style={{ color: "var(--text-primary)" }}>
                          {plat.os}
                        </span>
                        <span className="font-mono text-[11px]" style={{ color: "var(--text-muted)" }}>
                          {plat.arch}
                        </span>
                        <span
                          className="rounded-full px-2 py-0.5 text-[10px] font-bold"
                          style={{ backgroundColor: "var(--bg-secondary)", color: "var(--text-secondary)" }}
                        >
                          {plat.status}
                        </span>
                      </div>
                    ))}
                  </div>
                  <p className="mt-2.5 text-xs" style={{ color: "var(--text-secondary)" }}>
                    {copy.upcomingNote}
                  </p>
                </div>

                <a
                  href="https://github.com/maximeetundi/sela"
                  target="_blank"
                  rel="noreferrer"
                  className="flex shrink-0 items-center justify-center gap-2 rounded-full border px-4 py-2.5 text-xs font-bold transition-colors hover:opacity-90"
                  style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                >
                  <GithubLogo className="h-4 w-4" />
                  <span>{copy.githubLink}</span>
                </a>
              </div>
            </div>
          </div>
        </section>

        {/* FAQ */}
        <section id="faq" className="mx-auto max-w-3xl px-4 py-16 sm:px-6 lg:py-20">
          <h2 className="font-serif-reader text-center text-3xl font-bold tracking-tight sm:text-4xl">
            {copy.faqTitle}
          </h2>
          <div className="mt-8 space-y-3">
            {copy.faq.map((item) => (
              <details
                key={item.q}
                className="group rounded-2xl border p-5"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                <summary className="flex cursor-pointer list-none items-center justify-between gap-3 text-sm font-bold sm:text-base">
                  <span>{item.q}</span>
                  <ChevronDown className="h-4 w-4 shrink-0 transition-transform group-open:rotate-180" style={{ color: "var(--text-muted)" }} />
                </summary>
                <p className="mt-3 text-sm leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                  {item.a}
                </p>
              </details>
            ))}
          </div>
        </section>

        {/* Appel final */}
        <section className="mx-auto max-w-5xl px-4 pb-20 sm:px-6">
          <div
            className="overflow-hidden rounded-[32px] border px-6 py-12 text-center sm:px-12 sm:py-16"
            style={{
              background:
                "linear-gradient(135deg, rgba(107, 26, 22, 0.92) 0%, rgba(45, 16, 15, 0.96) 100%)",
              borderColor: "rgba(217, 164, 65, 0.35)",
              color: "#ffffff",
            }}
          >
            <h2 className="font-serif-reader text-3xl font-bold tracking-tight sm:text-4xl">
              {copy.finalTitle}
            </h2>
            <p className="mx-auto mt-3 max-w-xl text-sm leading-relaxed text-white/80 sm:text-base">
              {copy.finalSubtitle}
            </p>
            <div className="mt-8 flex flex-col items-stretch justify-center gap-3 sm:flex-row sm:items-center">
              <button
                type="button"
                onClick={() => onEnterReader()}
                className="flex h-12 items-center justify-center gap-2 rounded-full bg-white px-6 text-sm font-bold text-[#1f1211] transition-transform hover:opacity-95 active:scale-[0.98]"
              >
                <BookOpen className="h-4 w-4" />
                <span>{copy.finalRead}</span>
              </button>
              <a
                href="/downloads/sela-android-universal.apk"
                download="Sela-Bible-Android.apk"
                className="flex h-12 items-center justify-center gap-2 rounded-full border border-white/35 px-6 text-sm font-bold text-white transition-colors hover:bg-white/10 active:scale-[0.98]"
              >
                <Download className="h-4 w-4" />
                <span>{copy.finalDownload}</span>
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* Pied de page */}
      <footer
        className="border-t"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-subtle)",
        }}
      >
        <div className="mx-auto flex max-w-6xl flex-col items-center justify-between gap-4 px-4 py-8 text-center sm:flex-row sm:px-6 sm:text-left">
          <div className="flex items-center gap-2.5">
            <img src="/icon.png" alt="Sela" className="h-8 w-8 rounded-lg object-cover" />
            <div>
              <div className="text-sm font-bold">Sela — Bible &amp; Audio</div>
              <div className="text-xs" style={{ color: "var(--text-muted)" }}>
                {copy.footerTagline}
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-center gap-5 text-xs font-semibold" style={{ color: "var(--text-nav)" }}>
            <button type="button" onClick={() => onEnterReader()} className="hover:opacity-100 opacity-80">
              {copy.footerRead}
            </button>
            <button type="button" onClick={() => scrollToSection("download")} className="hover:opacity-100 opacity-80">
              {copy.footerDownload}
            </button>
            <a href="/sitemap.xml" className="hover:opacity-100 opacity-80">
              {copy.footerSitemap}
            </a>
            <a
              href="https://github.com/maximeetundi/sela"
              target="_blank"
              rel="noreferrer"
              className="hover:opacity-100 opacity-80"
            >
              {copy.footerGithub}
            </a>
          </div>
        </div>
      </footer>
    </div>
  );
};
