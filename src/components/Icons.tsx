import React from "react";
import {
  AndroidLogo as PhAndroidLogo,
  AppleLogo as PhAppleLogo,
  ArrowClockwise,
  ArrowCounterClockwise,
  ArrowDown as PhArrowDown,
  ArrowLeft as PhArrowLeft,
  ArrowRight as PhArrowRight,
  ArrowSquareOut,
  ArrowUp as PhArrowUp,
  ArrowUUpLeft,
  ArrowsClockwise,
  ArrowsInSimple,
  ArrowsOutSimple,
  BookBookmark,
  BookOpenText,
  BookmarkSimple,
  CalendarCheck,
  CaretDoubleDown,
  CaretDown,
  CaretLeft,
  CaretRight,
  CaretUp,
  ChatsCircle,
  Check as PhCheck,
  CheckCircle,
  CircleNotch,
  CloudArrowDown,
  CloudCheck,
  CompassRose,
  CopySimple,
  Cpu,
  CrownSimple,
  Desktop as PhDesktop,
  DeviceMobile as PhDeviceMobile,
  DotsThreeCircle,
  EnvelopeSimple,
  FadersHorizontal,
  FlagBannerFold,
  FloppyDisk,
  Folder as PhFolder,
  FolderOpen as PhFolderOpen,
  FolderPlus as PhFolderPlus,
  GearSix,
  GithubLogo as PhGithubLogo,
  GlobeHemisphereWest,
  HardDrives,
  HeartStraight,
  HouseLine,
  Info as PhInfo,
  Key,
  Keyboard as PhKeyboard,
  LightbulbFilament,
  LinkSimple,
  LinuxLogo as PhLinuxLogo,
  List as PhList,
  ListBullets,
  ListNumbers,
  LockKey,
  MagnifyingGlass,
  MapPinLine,
  MoonStars,
  NotePencil,
  Pause as PhPause,
  PencilSimpleLine,
  PlayCircle,
  Plus as PhPlus,
  PushPin,
  Quotes,
  Scroll,
  SealCheck,
  SidebarSimple,
  SignIn,
  SignOut,
  SkipForward as PhSkipForward,
  Sparkle,
  SpeakerHigh,
  SpeakerSlash,
  SplitHorizontal,
  Stop,
  SunHorizon,
  TextAlignJustify,
  TextAlignLeft,
  TextHThree,
  Translate,
  TrashSimple,
  TrayArrowDown,
  TreeStructure,
  UserCircle,
  WifiHigh,
  WifiSlash as PhWifiSlash,
  WindowsLogo as PhWindowsLogo,
  X as PhX,
  Minus as PhMinus,
  type Icon as PhosphorIcon,
  type IconWeight,
} from "@phosphor-icons/react";

export interface SelaIconProps extends Omit<React.SVGProps<SVGSVGElement>, "ref"> {
  size?: number | string;
  weight?: IconWeight;
  color?: string;
  mirrored?: boolean;
  strokeWidth?: number | string;
}

function makeIcon(Comp: PhosphorIcon, defaultWeight: IconWeight = "duotone"): React.FC<SelaIconProps> {
  const Wrapped: React.FC<SelaIconProps> = ({
    strokeWidth: _ignoredStrokeWidth,
    weight = defaultWeight,
    ...rest
  }) => <Comp weight={weight} {...rest} />;
  Wrapped.displayName = Comp.displayName || "SelaIcon";
  return Wrapped;
}

// Navigation & Bible (Duotone — identité visuelle propre à Sela)
export const Home = makeIcon(HouseLine, "duotone");
export const BookOpen = makeIcon(BookOpenText, "duotone");
export const BookText = makeIcon(Scroll, "duotone");
export const Bookmark = makeIcon(BookmarkSimple, "duotone");
export const Compass = makeIcon(CompassRose, "duotone");
export const Target = makeIcon(FlagBannerFold, "duotone");
export const CheckSquare = makeIcon(CalendarCheck, "duotone");
export const StickyNote = makeIcon(NotePencil, "duotone");

// Barre supérieure & lecture (Duotone)
export const Headphones = makeIcon(SpeakerHigh, "duotone");
export const Sparkles = makeIcon(Sparkle, "duotone");
export const Columns2 = makeIcon(SplitHorizontal, "duotone");
export const ChevronsDown = makeIcon(CaretDoubleDown, "duotone");
export const Sun = makeIcon(SunHorizon, "duotone");
export const Moon = makeIcon(MoonStars, "duotone");
export const Globe = makeIcon(GlobeHemisphereWest, "duotone");
export const Languages = makeIcon(Translate, "duotone");
export const Search = makeIcon(MagnifyingGlass, "duotone");
export const Menu = makeIcon(PhList, "duotone");
export const PanelLeft = makeIcon(SidebarSimple, "duotone");
export const PanelRight = makeIcon(BookBookmark, "duotone");
export const MoreHorizontal = makeIcon(DotsThreeCircle, "duotone");
export const SlidersHorizontal = makeIcon(FadersHorizontal, "duotone");
export const Settings = makeIcon(GearSix, "duotone");

// Audio & lecteur (Duotone)
export const Play = makeIcon(PlayCircle, "duotone");
export const Pause = makeIcon(PhPause, "duotone");
export const SkipForward = makeIcon(PhSkipForward, "duotone");
export const RotateCcw = makeIcon(ArrowCounterClockwise, "duotone");
export const RotateCw = makeIcon(ArrowClockwise, "duotone");
export const Volume2 = makeIcon(SpeakerHigh, "duotone");
export const VolumeX = makeIcon(SpeakerSlash, "duotone");
export const Wifi = makeIcon(WifiHigh, "duotone");
export const Download = makeIcon(CloudArrowDown, "duotone");
export const HardDrive = makeIcon(HardDrives, "duotone");
export const HardDriveDownload = makeIcon(TrayArrowDown, "duotone");

// Compte, sécurité & édition (Duotone)
export const User = makeIcon(UserCircle, "duotone");
export const LogIn = makeIcon(SignIn, "duotone");
export const LogOut = makeIcon(SignOut, "duotone");
export const Lock = makeIcon(LockKey, "duotone");
export const KeyRound = makeIcon(Key, "duotone");
export const ShieldCheck = makeIcon(SealCheck, "duotone");
export const Crown = makeIcon(CrownSimple, "duotone");
export const Mail = makeIcon(EnvelopeSimple, "duotone");
export const Cloud = makeIcon(CloudCheck, "duotone");
export const Server = makeIcon(Cpu, "duotone");
export const Save = makeIcon(FloppyDisk, "duotone");
export const Pencil = makeIcon(PencilSimpleLine, "duotone");
export const SquarePen = makeIcon(NotePencil, "duotone");
export const Copy = makeIcon(CopySimple, "duotone");
export const Trash2 = makeIcon(TrashSimple, "duotone");
export const Pin = makeIcon(PushPin, "duotone");
export const Heart = makeIcon(HeartStraight, "duotone");
export const Lightbulb = makeIcon(LightbulbFilament, "duotone");
export const Quote = makeIcon(Quotes, "duotone");
export const Link2 = makeIcon(LinkSimple, "duotone");
export const ExternalLink = makeIcon(ArrowSquareOut, "duotone");
export const Folder = makeIcon(PhFolder, "duotone");
export const FolderOpen = makeIcon(PhFolderOpen, "duotone");
export const FolderPlus = makeIcon(PhFolderPlus, "duotone");
export const MessageSquare = makeIcon(ChatsCircle, "duotone");
export const Info = makeIcon(PhInfo, "duotone");
export const CheckCircle2 = makeIcon(CheckCircle, "duotone");
export const MapPin = makeIcon(MapPinLine, "duotone");
export const CornerUpLeft = makeIcon(ArrowUUpLeft, "duotone");
export const Keyboard = makeIcon(PhKeyboard, "duotone");
export const Maximize2 = makeIcon(ArrowsOutSimple, "duotone");
export const Minimize2 = makeIcon(ArrowsInSimple, "duotone");
export const RefreshCw = makeIcon(ArrowsClockwise, "duotone");
export const Square = makeIcon(Stop, "duotone");
export const AlignLeft = makeIcon(TextAlignLeft, "duotone");
export const AlignJustify = makeIcon(TextAlignJustify, "duotone");
export const Heading3 = makeIcon(TextHThree, "duotone");
export const List = makeIcon(ListBullets, "duotone");
export const ListOrdered = makeIcon(ListNumbers, "duotone");
export const ListTree = makeIcon(TreeStructure, "duotone");

// Plateformes & landing (Duotone)
export const DeviceMobile = makeIcon(PhDeviceMobile, "duotone");
export const DesktopIcon = makeIcon(PhDesktop, "duotone");
export const AndroidLogo = makeIcon(PhAndroidLogo, "duotone");
export const LinuxLogo = makeIcon(PhLinuxLogo, "duotone");
export const WindowsLogo = makeIcon(PhWindowsLogo, "duotone");
export const AppleLogo = makeIcon(PhAppleLogo, "duotone");
export const GithubLogo = makeIcon(PhGithubLogo, "duotone");
export const WifiSlash = makeIcon(PhWifiSlash, "duotone");

// Glyphes de contrôle (Bold pour netteté à 12–16 px)
export const X = makeIcon(PhX, "bold");
export const Check = makeIcon(PhCheck, "bold");
export const Plus = makeIcon(PhPlus, "bold");
export const Minus = makeIcon(PhMinus, "bold");
export const ChevronLeft = makeIcon(CaretLeft, "bold");
export const ChevronRight = makeIcon(CaretRight, "bold");
export const ChevronDown = makeIcon(CaretDown, "bold");
export const ChevronUp = makeIcon(CaretUp, "bold");
export const ArrowLeft = makeIcon(PhArrowLeft, "bold");
export const ArrowRight = makeIcon(PhArrowRight, "bold");
export const ArrowUp = makeIcon(PhArrowUp, "bold");
export const ArrowDown = makeIcon(PhArrowDown, "bold");
export const Loader2 = makeIcon(CircleNotch, "bold");
