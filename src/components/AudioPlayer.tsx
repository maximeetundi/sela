import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  ChevronDown,
  ChevronsDown,
  ChevronUp,
  Download,
  HardDrive,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  SkipForward,
  Volume2,
  VolumeX,
  Wifi,
  X,
} from "./Icons";
import {
  api,
  formatTime,
  getAudioStreamUrl,
  getAudioVersionLabel,
  hasServerAudio,
  isWebRuntime,
} from "../lib/api";
import { useI18n } from "../lib/i18n";
import {
  getActiveVerseAtTime,
  getVerseSeekTime,
  resolveChapterVerseTimings,
} from "../lib/audioSync";
import { AudioInfo, AudioMode, VerseItem, VerseTimestamp } from "../lib/types";

declare global {
  interface Window {
    SelaAndroidMedia?: {
      updateState: (
        title: string,
        subtitle: string,
        playing: boolean,
        positionMs: number,
        durationMs: number,
        playbackRate: number,
      ) => void;
      stop: () => void;
    };
    __selaMediaAction?: (action: string, value?: number) => void;
  }
}

interface AudioPlayerProps {
  visible: boolean;
  minimized: boolean;
  onToggleMinimized: () => void;
  sidebarCollapsed: boolean;
  bookNr: number;
  bookName: string;
  chapter: number;
  currentVersionId: string;
  currentVersionShort: string;
  onSwitchToAudioVersion: () => void;
  verses: VerseItem[];
  verseTimestamps: VerseTimestamp[];
  audio: AudioInfo | null;
  autoPlaySignal: number;
  seekVerseRequest: { key: string; verse: number; seq: number } | null;
  autoAdvance: boolean;
  audioMode: AudioMode;
  onChangeAudioMode: (mode: AudioMode) => void;
  playbackRate: number;
  onChangePlaybackRate: (rate: number) => void;
  onToggleAutoAdvance: () => void;
  autoScrollEnabled: boolean;
  onToggleAutoScroll: () => void;
  onDurationChange?: (duration: number) => void;
  onActiveVerseChange?: (verse: number | null) => void;
  onPlayingChange: (playing: boolean) => void;
  onBufferingChange?: (buffering: boolean) => void;
  onPrevChapter?: () => void;
  onEndedNext: () => void;
  onChapterDownloaded: () => void;
  onClose: () => void;
}

const RATES = [0.5, 0.75, 1, 1.25, 1.5, 1.75, 2, 2.25, 2.5, 3];

export const AudioPlayer: React.FC<AudioPlayerProps> = ({
  visible,
  minimized,
  onToggleMinimized,
  sidebarCollapsed,
  bookNr,
  bookName,
  chapter,
  currentVersionId,
  verses,
  verseTimestamps,
  audio,
  autoPlaySignal,
  seekVerseRequest,
  autoAdvance,
  audioMode,
  onChangeAudioMode,
  playbackRate,
  onChangePlaybackRate,
  onToggleAutoAdvance,
  autoScrollEnabled,
  onToggleAutoScroll,
  onDurationChange,
  onActiveVerseChange,
  onPlayingChange,
  onBufferingChange,
  onPrevChapter,
  onEndedNext,
  onChapterDownloaded,
  onClose,
}) => {
  const { t } = useI18n();
  const audioRef = useRef<HTMLAudioElement>(null);
  const [trackSrc, setTrackSrc] = useState<{ key: string; url: string } | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [buffering, setBuffering] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume] = useState(1);
  const [muted, setMuted] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [speedOpen, setSpeedOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pendingAutoPlayKeyRef = useRef<string | null>(null);
  const pendingSeekVerseRef = useRef<{ key: string; verse: number } | null>(null);
  const transitioningNextRef = useRef<boolean>(false);
  const transitionTimerRef = useRef<number | null>(null);
  const lastSignalRef = useRef<number>(0);
  const lastSeekSeqRef = useRef<number>(0);
  const lastActiveVerseRef = useRef<number | null>(null);
  const lastMediaPosPushRef = useRef<number>(0);
  const wantedPlayingRef = useRef<boolean>(false);
  const lastTimeAdvanceAtRef = useRef<number>(0);
  const lastObservedTimeRef = useRef<number>(0);
  const retryCountRef = useRef<number>(0);
  const retryTimerRef = useRef<number | null>(null);
  const resumeAtSecRef = useRef<number | null>(null);
  const bufferingRef = useRef<boolean>(false);
  const onPrevChapterRef = useRef(onPrevChapter);
  const onEndedNextRef = useRef(onEndedNext);
  const onCloseRef = useRef(onClose);
  const currentTimeRef = useRef(currentTime);
  const durationRef = useRef(duration);
  const playbackRateRef = useRef(playbackRate);
  const playingRef = useRef(playing);
  const metadataRef = useRef({ title: "", subtitle: "", artist: "" });

  useEffect(() => {
    onPrevChapterRef.current = onPrevChapter;
  }, [onPrevChapter]);
  useEffect(() => {
    onEndedNextRef.current = onEndedNext;
  }, [onEndedNext]);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);
  useEffect(() => {
    currentTimeRef.current = currentTime;
  }, [currentTime]);
  useEffect(() => {
    durationRef.current = duration;
  }, [duration]);
  useEffect(() => {
    playbackRateRef.current = playbackRate;
  }, [playbackRate]);
  useEffect(() => {
    playingRef.current = playing;
  }, [playing]);
  useEffect(() => {
    bufferingRef.current = buffering;
    onBufferingChange?.(buffering);
  }, [buffering, onBufferingChange]);

  const trackKey = `${currentVersionId}:${bookNr}:${chapter}`;
  const srcUrl = trackSrc?.key === trackKey ? trackSrc.url : "";

  const verseTimings = useMemo(
    () => resolveChapterVerseTimings(verses, duration, verseTimestamps),
    [verses, duration, verseTimestamps],
  );

  const activeVerseInfo = useMemo(
    () => (playing && verseTimings.length > 0 ? getActiveVerseAtTime(verseTimings, currentTime) : null),
    [playing, verseTimings, currentTime],
  );

  useEffect(() => {
    const nextVerse = visible && playing ? (activeVerseInfo?.verse ?? null) : null;
    if (lastActiveVerseRef.current !== nextVerse) {
      lastActiveVerseRef.current = nextVerse;
      onActiveVerseChange?.(nextVerse);
    }
  }, [visible, playing, activeVerseInfo, onActiveVerseChange]);

  useEffect(() => {
    if (!seekVerseRequest || seekVerseRequest.seq <= lastSeekSeqRef.current) return;
    lastSeekSeqRef.current = seekVerseRequest.seq;
    const el = audioRef.current;
    if (
      visible &&
      trackSrc?.key === seekVerseRequest.key &&
      el &&
      Number.isFinite(el.duration) &&
      el.duration > 0
    ) {
      const { timeSec } = getVerseSeekTime(
        verses,
        el.duration,
        seekVerseRequest.verse,
        verseTimestamps,
      );
      el.currentTime = timeSec;
      setCurrentTime(timeSec);
      pendingSeekVerseRef.current = null;
      pendingAutoPlayKeyRef.current = null;
      el.play().catch(() => {});
    } else {
      pendingSeekVerseRef.current = { key: seekVerseRequest.key, verse: seekVerseRequest.verse };
      pendingAutoPlayKeyRef.current = seekVerseRequest.key;
    }
  }, [seekVerseRequest, visible, trackSrc, verses, verseTimestamps]);

  const beginChapterTransition = () => {
    transitioningNextRef.current = true;
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
    }
    transitionTimerRef.current = window.setTimeout(() => {
      transitioningNextRef.current = false;
      transitionTimerRef.current = null;
    }, 15000);
  };

  const endChapterTransition = () => {
    transitioningNextRef.current = false;
    if (transitionTimerRef.current !== null) {
      window.clearTimeout(transitionTimerRef.current);
      transitionTimerRef.current = null;
    }
  };

  const tryPendingAutoPlay = (expectedKey?: string) => {
    const targetKey = expectedKey ?? trackSrc?.key ?? null;
    if (!visible || !targetKey || pendingAutoPlayKeyRef.current !== targetKey) return;
    const el = audioRef.current;
    if (!el || !el.getAttribute("src")) return;
    el.play()
      .then(() => {
        if (pendingAutoPlayKeyRef.current === targetKey) {
          pendingAutoPlayKeyRef.current = null;
        }
        endChapterTransition();
      })
      .catch(() => {
        // Garde pendingAutoPlayKeyRef pour réessayer sur loadedmetadata / loadeddata / canplay
      });
  };

  const clearRetryTimer = () => {
    if (retryTimerRef.current !== null) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  };

  const recoverStalledStream = (reason: "stall" | "online" | "error") => {
    if (!visible || !audio || audio.downloaded) return;
    if (audio.book_nr !== bookNr || audio.chapter !== chapter) return;
    if (reason === "online") {
      retryCountRef.current = 0;
    } else if (retryCountRef.current >= 5) {
      setBuffering(false);
      setLoading(false);
      setError(t("audio.errRemoteOffline"));
      return;
    }

    const saved = audioRef.current?.currentTime;
    resumeAtSecRef.current =
      typeof saved === "number" && Number.isFinite(saved) && saved > 0
        ? saved
        : currentTimeRef.current;

    retryCountRef.current += 1;
    const attempt = retryCountRef.current;
    lastTimeAdvanceAtRef.current = Date.now();
    setError(null);
    setBuffering(true);
    setLoading(true);
    pendingAutoPlayKeyRef.current = trackKey;
    setTrackSrc((prev) => {
      if (!prev || prev.key !== trackKey) return prev;
      const base = prev.url.replace(/([?&])r=\d+(&?)/g, (_, p1, p2) =>
        p2 ? p1 : "",
      );
      const sep = base.includes("?") ? "&" : "?";
      return { key: trackKey, url: `${base}${sep}r=${attempt}` };
    });
  };

  useEffect(() => {
    let cancelled = false;
    clearRetryTimer();
    retryCountRef.current = 0;
    resumeAtSecRef.current = null;
    lastObservedTimeRef.current = 0;
    lastTimeAdvanceAtRef.current = Date.now();
    setBuffering(false);
    setError(null);
    setCurrentTime(0);
    setDuration(0);
    onDurationChange?.(0);

    if (!visible) {
      wantedPlayingRef.current = false;
      setTrackSrc(null);
      return;
    }
    if (!audio) {
      if (!transitioningNextRef.current) {
        setTrackSrc(null);
      }
      return;
    }
    // Évite la course critique où chapter.audio appartient encore au chapitre précédent
    if (audio.book_nr !== bookNr || audio.chapter !== chapter) {
      return;
    }

    getAudioStreamUrl(currentVersionId, bookNr, chapter, {
      downloaded: Boolean(audio.downloaded),
      audioMode,
    }).then((url) => {
      if (!cancelled) {
        setTrackSrc({
          key: trackKey,
          url: `${url}?local=${audio.downloaded ? 1 : 0}`,
        });
      }
    });

    return () => {
      cancelled = true;
    };
  }, [visible, currentVersionId, bookNr, chapter, trackKey, audio?.book_nr, audio?.chapter, audio?.downloaded, audioMode]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.playbackRate = playbackRate;
  }, [playbackRate, srcUrl]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = muted ? 0 : volume;
  }, [volume, muted]);

  useEffect(() => {
    if (autoPlaySignal > lastSignalRef.current && visible) {
      lastSignalRef.current = autoPlaySignal;
      wantedPlayingRef.current = true;
      pendingAutoPlayKeyRef.current = trackKey;
    }
  }, [autoPlaySignal, visible, trackKey]);

  // Surveillance de blocage réseau (connexion instable) : relance automatiquement le flux au même endroit
  useEffect(() => {
    if (!visible || !playing || !audio || audio.downloaded) return;
    const id = window.setInterval(() => {
      const el = audioRef.current;
      if (!el || el.paused || el.ended) return;
      const stalledForMs = Date.now() - lastTimeAdvanceAtRef.current;
      const thresholdMs = 7000 + retryCountRef.current * 4000;
      if (el.readyState < 3 && stalledForMs > thresholdMs) {
        recoverStalledStream("stall");
      }
    }, 2000);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, playing, audio?.downloaded, audio?.book_nr, audio?.chapter, trackKey]);

  // Reconnexion automatique dès que le réseau revient
  useEffect(() => {
    if (!visible || !audio || audio.downloaded) return;
    const handleOnline = () => {
      if (wantedPlayingRef.current || error) {
        recoverStalledStream("online");
      }
    };
    window.addEventListener("online", handleOnline);
    return () => window.removeEventListener("online", handleOnline);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, audio?.downloaded, audio?.book_nr, audio?.chapter, trackKey, error]);

  useEffect(() => {
    if (!visible || !trackSrc || !srcUrl || pendingAutoPlayKeyRef.current !== trackSrc.key) return;
    // Démarre immédiatement play() même si readyState === 0 (indispensable en arrière-plan Desktop & Android)
    tryPendingAutoPlay(trackSrc.key);
    const retryTimer = window.setTimeout(() => {
      tryPendingAutoPlay(trackSrc.key);
    }, 1200);
    return () => window.clearTimeout(retryTimer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trackSrc, srcUrl, visible]);

  useEffect(() => {
    onPlayingChange(playing);
  }, [playing, onPlayingChange]);

  const sendDesktopMediaState = (payload: {
    active: boolean;
    title: string;
    subtitle: string;
    playing: boolean;
    position_ms: number;
    duration_ms: number;
    playback_rate: number;
  }) => {
    api.updateDesktopMediaState(payload);
  };

  const pushNativeMediaState = (
    overridePlaying?: boolean,
    overridePosSec?: number,
    overrideDurSec?: number,
  ) => {
    const isPlaying = overridePlaying ?? playingRef.current;
    const durSec = overrideDurSec ?? durationRef.current;
    const posSec = Math.max(
      0,
      Math.min(
        durSec > 0 ? durSec : Number.MAX_SAFE_INTEGER,
        overridePosSec ?? (audioRef.current?.currentTime ?? currentTimeRef.current),
      ),
    );
    const rate = playbackRateRef.current || 1;
    const { title, subtitle, artist } = metadataRef.current;
    if (!title) return;

    const posMs = Math.round(posSec * 1000);
    const durMs = Math.round(Math.max(0, durSec) * 1000);

    try {
      window.SelaAndroidMedia?.updateState(
        title,
        subtitle,
        isPlaying,
        posMs,
        durMs,
        rate,
      );
    } catch {
      // ignore bridge errors
    }

    sendDesktopMediaState({
      active: true,
      title,
      subtitle,
      playing: isPlaying,
      position_ms: posMs,
      duration_ms: durMs,
      playback_rate: rate,
    });

    if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
      try {
        navigator.mediaSession.playbackState = isPlaying ? "playing" : "paused";
        if (durSec > 0 && Number.isFinite(durSec) && "setPositionState" in navigator.mediaSession) {
          navigator.mediaSession.setPositionState({
            duration: durSec,
            playbackRate: rate,
            position: Math.min(durSec, posSec),
          });
        }
      } catch {
        // ignore unsupported browser API
      }
    }
    void artist;
  };

  // Gestion centralisée des actions média (widget notification Android + MediaSession Web/Desktop)
  useEffect(() => {
    const handleMediaAction = (action: string, value?: number) => {
      const el = audioRef.current;
      switch (action) {
        case "play":
          if (el) el.play().catch(() => {});
          break;
        case "pause":
          if (el) el.pause();
          break;
        case "toggle":
          if (el) {
            if (el.paused) el.play().catch(() => {});
            else el.pause();
          }
          break;
        case "seek_back":
          if (el) {
            const next = Math.max(0, el.currentTime - (typeof value === "number" ? value : 10));
            el.currentTime = next;
            setCurrentTime(next);
            pushNativeMediaState(undefined, next);
          }
          break;
        case "seek_fwd":
          if (el) {
            const d = Number.isFinite(el.duration) ? el.duration : durationRef.current;
            const next = Math.max(
              0,
              Math.min(d || el.currentTime + 10, el.currentTime + (typeof value === "number" ? value : 10)),
            );
            el.currentTime = next;
            setCurrentTime(next);
            pushNativeMediaState(undefined, next);
          }
          break;
        case "seek_to":
          if (el && typeof value === "number" && Number.isFinite(value)) {
            const d = Number.isFinite(el.duration) ? el.duration : durationRef.current;
            const targetSec = Math.max(0, Math.min(d || value / 1000, value / 1000));
            el.currentTime = targetSec;
            setCurrentTime(targetSec);
            pushNativeMediaState(undefined, targetSec);
          }
          break;
        case "prev":
          if (el && el.currentTime > 4) {
            el.currentTime = 0;
            setCurrentTime(0);
            pushNativeMediaState(undefined, 0);
          } else {
            beginChapterTransition();
            pushNativeMediaState(true, 0, durationRef.current);
            onPrevChapterRef.current?.();
          }
          break;
        case "next":
          beginChapterTransition();
          pushNativeMediaState(true, 0, durationRef.current);
          onEndedNextRef.current();
          break;
        case "stop":
          endChapterTransition();
          if (el) el.pause();
          try {
            window.SelaAndroidMedia?.stop();
          } catch {
            // ignore
          }
          sendDesktopMediaState({
            active: false,
            title: "",
            subtitle: "",
            playing: false,
            position_ms: 0,
            duration_ms: 0,
            playback_rate: 1,
          });
          onCloseRef.current();
          break;
        default:
          break;
      }
    };

    window.__selaMediaAction = handleMediaAction;

    if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
      const ms = navigator.mediaSession;
      const safeSet = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
        try {
          ms.setActionHandler(action, handler);
        } catch {
          // ignore unsupported action
        }
      };
      safeSet("play", () => handleMediaAction("play"));
      safeSet("pause", () => handleMediaAction("pause"));
      safeSet("previoustrack", () => handleMediaAction("prev"));
      safeSet("nexttrack", () => handleMediaAction("next"));
      safeSet("seekbackward", (d) => handleMediaAction("seek_back", d.seekOffset ?? 10));
      safeSet("seekforward", (d) => handleMediaAction("seek_fwd", d.seekOffset ?? 10));
      safeSet("seekto", (d) => {
        if (typeof d.seekTime === "number") {
          handleMediaAction("seek_to", d.seekTime * 1000);
        }
      });
      safeSet("stop", () => handleMediaAction("stop"));
    }

    return () => {
      if (window.__selaMediaAction === handleMediaAction) {
        delete window.__selaMediaAction;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Synchronise métadonnées + état + widget de notification natif Android & MediaSession Web/Desktop
  const activeVerseLabel = activeVerseInfo
    ? activeVerseInfo.exact
      ? `v.${activeVerseInfo.verse}`
      : `≈ v.${activeVerseInfo.verse}`
    : "";

  useEffect(() => {
    const isSupported = hasServerAudio(currentVersionId);
    if (!visible || !isSupported) {
      metadataRef.current = { title: "", subtitle: "", artist: "" };
      try {
        window.SelaAndroidMedia?.stop();
      } catch {
        // ignore
      }
      sendDesktopMediaState({
        active: false,
        title: "",
        subtitle: "",
        playing: false,
        position_ms: 0,
        duration_ms: 0,
        playback_rate: 1,
      });
      if (typeof navigator !== "undefined" && "mediaSession" in navigator) {
        try {
          navigator.mediaSession.playbackState = "none";
        } catch {
          // ignore
        }
      }
      return;
    }

    const versionLabel = getAudioVersionLabel(currentVersionId);
    const title = bookName ? `${bookName} ${chapter}` : `Sela • ${chapter}`;
    const subtitle = activeVerseLabel ? `${versionLabel} • ${activeVerseLabel}` : versionLabel;
    metadataRef.current = { title, subtitle, artist: `Sela • ${versionLabel}` };

    if (typeof navigator !== "undefined" && "mediaSession" in navigator && typeof MediaMetadata !== "undefined") {
      try {
        const artworkUrl =
          typeof window !== "undefined" ? new URL("/icon.png", window.location.origin).href : "/icon.png";
        navigator.mediaSession.metadata = new MediaMetadata({
          title,
          artist: subtitle,
          album: "Sela — Bible & Audio",
          artwork: [{ src: artworkUrl, sizes: "512x512", type: "image/png" }],
        });
      } catch {
        // ignore
      }
    }

    const effectivePlaying = playing || transitioningNextRef.current;
    pushNativeMediaState(effectivePlaying, audioRef.current?.currentTime ?? currentTime, duration);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [visible, currentVersionId, bookName, chapter, activeVerseLabel, playing, playbackRate, duration]);

  // Nettoyage du widget si le lecteur est démonté
  useEffect(() => {
    return () => {
      clearRetryTimer();
      endChapterTransition();
      try {
        window.SelaAndroidMedia?.stop();
      } catch {
        // ignore
      }
      sendDesktopMediaState({
        active: false,
        title: "",
        subtitle: "",
        playing: false,
        position_ms: 0,
        duration_ms: 0,
        playback_rate: 1,
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!visible) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.code !== "Space") return;
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || tag === "BUTTON") return;
      e.preventDefault();
      togglePlay();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const togglePlay = () => {
    const el = audioRef.current;
    if (!el || !srcUrl) return;
    if (el.paused) {
      setError(null);
      el.play().catch(() => {
        setError(t("audio.errUnavailable"));
      });
    } else {
      el.pause();
    }
  };

  const skip = (delta: number) => {
    const el = audioRef.current;
    if (!el) return;
    el.currentTime = Math.max(0, Math.min(el.duration || 0, el.currentTime + delta));
  };

  const handleSeek = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = Number(e.target.value);
    setCurrentTime(val);
    if (audioRef.current) audioRef.current.currentTime = val;
    const d = audioRef.current?.duration;
    pushNativeMediaState(
      undefined,
      val,
      Number.isFinite(d) && d && d > 0 ? d : duration,
    );
  };

  const handleDownloadCurrent = async () => {
    if (!audio || downloading) return;
    setDownloading(true);
    setError(null);
    const savedTime = audioRef.current?.currentTime ?? 0;
    const wasPlaying = audioRef.current ? !audioRef.current.paused : false;
    try {
      await api.downloadChapterAudio(bookNr, chapter, currentVersionId);
      onChapterDownloaded();
      window.setTimeout(() => {
        const el = audioRef.current;
        if (el) {
          el.currentTime = savedTime;
          if (wasPlaying) el.play().catch(() => {});
        }
      }, 250);
    } catch (e) {
      setError(e instanceof Error ? e.message : t("audio.errDownload"));
    } finally {
      setDownloading(false);
    }
  };

  const isSupportedAudioVersion = hasServerAudio(currentVersionId);

  useEffect(() => {
    if (!isSupportedAudioVersion) {
      audioRef.current?.pause();
      setPlaying(false);
    }
  }, [isSupportedAudioVersion]);

  if (!visible || !isSupportedAudioVersion) return null;

  const pct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const trackBg = `linear-gradient(to right, var(--accent) 0%, var(--accent) ${pct}%, var(--border-subtle) ${pct}%, var(--border-subtle) 100%)`;

  return (
    <>
      {/* Élément <audio> toujours monté tant que visible=true : réduire ne coupe jamais la lecture ! */}
      <audio
        ref={audioRef}
        src={srcUrl || undefined}
        preload="auto"
        onLoadStart={() => setLoading(true)}
        onWaiting={() => {
          if (
            playingRef.current ||
            wantedPlayingRef.current ||
            pendingAutoPlayKeyRef.current === trackKey
          ) {
            setBuffering(true);
            setLoading(true);
          }
        }}
        onStalled={() => {
          if (playingRef.current || wantedPlayingRef.current) {
            setBuffering(true);
          }
        }}
        onPlaying={() => {
          clearRetryTimer();
          retryCountRef.current = 0;
          lastTimeAdvanceAtRef.current = Date.now();
          setBuffering(false);
          setLoading(false);
          setError(null);
        }}
        onCanPlayThrough={() => {
          setBuffering(false);
          setLoading(false);
        }}
        onLoadedData={() => {
          setLoading(false);
          tryPendingAutoPlay();
        }}
        onCanPlay={(e) => {
          setLoading(false);
          if (e.currentTarget.readyState >= 3) {
            setBuffering(false);
          }
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
            onDurationChange?.(d);
          }
          tryPendingAutoPlay();
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
            onDurationChange?.(d);
            pushNativeMediaState(
              playingRef.current || transitioningNextRef.current,
              e.currentTarget.currentTime,
              d,
            );
          }
        }}
        onPlay={(e) => {
          endChapterTransition();
          wantedPlayingRef.current = true;
          lastTimeAdvanceAtRef.current = Date.now();
          e.currentTarget.playbackRate = playbackRate;
          setPlaying(true);
          const d = e.currentTarget.duration;
          pushNativeMediaState(
            true,
            e.currentTarget.currentTime,
            Number.isFinite(d) && d > 0 ? d : durationRef.current,
          );
        }}
        onPause={(e) => {
          // Ne pas couper le ForegroundService / WakeLock pendant l'enchaînement automatique ou une reconnexion réseau
          if (
            (e.currentTarget.ended && autoAdvance) ||
            transitioningNextRef.current ||
            resumeAtSecRef.current !== null
          ) {
            return;
          }
          wantedPlayingRef.current = false;
          setBuffering(false);
          setPlaying(false);
          const d = e.currentTarget.duration;
          pushNativeMediaState(
            false,
            e.currentTarget.currentTime,
            Number.isFinite(d) && d > 0 ? d : durationRef.current,
          );
        }}
        onTimeUpdate={(e) => {
          const tNow = e.currentTarget.currentTime;
          setCurrentTime(tNow);
          if (Math.abs(tNow - lastObservedTimeRef.current) > 0.04) {
            lastObservedTimeRef.current = tNow;
            lastTimeAdvanceAtRef.current = Date.now();
            if (bufferingRef.current) {
              setBuffering(false);
              setLoading(false);
            }
          }
          const nowMs = Date.now();
          if (playingRef.current && nowMs - lastMediaPosPushRef.current > 5000) {
            lastMediaPosPushRef.current = nowMs;
            pushNativeMediaState(true, tNow);
          }
        }}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration || 0;
          setDuration(d);
          onDurationChange?.(d);
          e.currentTarget.playbackRate = playbackRate;
          if (d > 0 && resumeAtSecRef.current !== null) {
            const targetSec = Math.min(Math.max(0, d - 0.5), Math.max(0, resumeAtSecRef.current));
            resumeAtSecRef.current = null;
            e.currentTarget.currentTime = targetSec;
            setCurrentTime(targetSec);
            lastObservedTimeRef.current = targetSec;
            if (wantedPlayingRef.current) {
              pendingAutoPlayKeyRef.current = trackKey;
            }
          } else if (
            d > 0 &&
            trackSrc &&
            pendingSeekVerseRef.current?.key === trackSrc.key
          ) {
            const targetVerse = pendingSeekVerseRef.current.verse;
            pendingSeekVerseRef.current = null;
            const { timeSec } = getVerseSeekTime(verses, d, targetVerse, verseTimestamps);
            e.currentTarget.currentTime = timeSec;
            setCurrentTime(timeSec);
          }
          if (Number.isFinite(d) && d > 0) {
            pushNativeMediaState(
              playingRef.current || transitioningNextRef.current,
              e.currentTarget.currentTime,
              d,
            );
          }
          tryPendingAutoPlay();
        }}
        onEnded={() => {
          clearRetryTimer();
          setBuffering(false);
          if (autoAdvance) {
            beginChapterTransition();
            pushNativeMediaState(true, 0, durationRef.current);
            onEndedNextRef.current();
          } else {
            endChapterTransition();
            wantedPlayingRef.current = false;
            setPlaying(false);
            pushNativeMediaState(false, durationRef.current, durationRef.current);
          }
        }}
        onError={() => {
          if (
            srcUrl &&
            audio &&
            !audio.downloaded &&
            wantedPlayingRef.current &&
            retryCountRef.current < 3
          ) {
            const delayMs = 2500 * (retryCountRef.current + 1);
            setBuffering(true);
            setLoading(true);
            clearRetryTimer();
            retryTimerRef.current = window.setTimeout(() => {
              retryTimerRef.current = null;
              recoverStalledStream("error");
            }, delayMs);
            return;
          }
          endChapterTransition();
          setBuffering(false);
          setLoading(false);
          setPlaying(false);
          if (srcUrl) {
            setError(
              audio?.downloaded
                ? t("audio.errLocalMp3")
                : t("audio.errRemoteOffline"),
            );
          }
        }}
      />

      {minimized ? (
        /* Mini-pilule flottante compacte (lecture continue en arrière-plan) */
        <div
          data-audio-bar
          className="fixed bottom-4 right-3 z-30 flex items-center gap-1.5 overflow-hidden rounded-full border pl-1.5 pr-2 py-1.5 backdrop-blur-md lg:bottom-5 lg:right-5"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-subtle)",
            boxShadow: "var(--shadow-soft)",
          }}
        >
          <button
            type="button"
            onClick={togglePlay}
            disabled={!audio}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full disabled:opacity-40"
            style={{
              backgroundColor: playing ? "var(--accent)" : "var(--bg-secondary)",
              color: playing ? "#ffffff" : "var(--text-primary)",
            }}
            aria-label={playing ? "Pause" : "Lire"}
          >
            {buffering ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : playing ? (
              <Pause className="h-3.5 w-3.5 fill-current" />
            ) : (
              <Play className="h-3.5 w-3.5 translate-x-0.5 fill-current" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleMinimized}
            className="flex flex-col items-start px-1 text-left"
            title={t("audio.expand")}
          >
            <span className="flex items-center gap-1.5 text-xs font-bold leading-tight whitespace-nowrap">
              {playing && (
                <span
                  className="h-1.5 w-1.5 rounded-full animate-pulse"
                  style={{ backgroundColor: "var(--accent)" }}
                />
              )}
              {bookName} {chapter}
            </span>
            <span className="text-[10px] tabular-nums leading-tight" style={{ color: "var(--text-muted)" }}>
              {formatTime(currentTime)} / {formatTime(duration)} • {playbackRate}x
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleMinimized}
            className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10"
            style={{ color: "var(--text-primary)" }}
            title={t("audio.expand")}
            aria-label={t("audio.expand")}
          >
            <ChevronUp className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              audioRef.current?.pause();
              onClose();
            }}
            className="flex h-7 w-7 items-center justify-center rounded-full hover:bg-white/10"
            style={{ color: "var(--text-secondary)" }}
            title={t("audio.stopClose")}
            aria-label={t("audio.closePlayer")}
          >
            <X className="h-3.5 w-3.5" />
          </button>

          {/* Fine ligne de progression rouge en bas de la pilule */}
          <span
            className="pointer-events-none absolute bottom-0 left-0 h-[2px] transition-all"
            style={{ width: `${pct}%`, backgroundColor: "var(--accent)" }}
          />
        </div>
      ) : (
        <div
          data-audio-bar
          className={`fixed bottom-0 left-0 right-0 z-30 border-t backdrop-blur-md transition-[left] duration-200 ${
            sidebarCollapsed ? "lg:left-[64px]" : "lg:left-[220px]"
          }`}
          style={{
            backgroundColor: "var(--player-bg)",
            borderColor: "var(--border-subtle)",
          }}
        >

      {/* 3-Zone Horizontal Layout exact bible.com (81px desktop) */}
      <div className="mx-auto flex max-w-[1160px] flex-col gap-1.5 px-4 py-2.5 sm:h-[81px] sm:flex-row sm:items-center sm:justify-between sm:gap-6 sm:px-8 sm:py-0">
        {/* Gauche : -10s, Play/Pause blanc épuré, +10s */}
        <div className="flex items-center justify-between sm:justify-start sm:gap-1">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => skip(-10)}
              className="relative flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10"
              style={{ color: "var(--text-primary)" }}
              title={t("audio.back10")}
              aria-label={t("audio.back10")}
            >
              <RotateCcw className="h-[19px] w-[19px]" />
              <span className="absolute text-[7px] font-black mt-0.5">10</span>
            </button>

            <button
              type="button"
              onClick={togglePlay}
              disabled={!audio}
              className="flex h-11 w-11 items-center justify-center rounded-full transition-transform active:scale-95 hover:bg-white/10 disabled:opacity-40"
              style={{ color: "var(--text-primary)" }}
              aria-label={playing ? t("audio.pause") : t("audio.play")}
            >
              {buffering || (loading && playing) ? (
                <Loader2 className="h-5 w-5 animate-spin" />
              ) : playing ? (
                <Pause className="h-6 w-6 fill-current" />
              ) : (
                <Play className="h-6 w-6 translate-x-0.5 fill-current" />
              )}
            </button>

            <button
              type="button"
              onClick={() => skip(10)}
              className="relative flex h-10 w-10 items-center justify-center rounded-full hover:bg-white/10"
              style={{ color: "var(--text-primary)" }}
              title={t("audio.fwd10")}
              aria-label={t("audio.fwd10")}
            >
              <RotateCw className="h-[19px] w-[19px]" />
              <span className="absolute text-[7px] font-black mt-0.5">10</span>
            </button>
          </div>

          {/* Mobile mode, speed, title & close */}
          <div className="flex items-center gap-1.5 sm:hidden">
            <span className="text-xs font-bold truncate max-w-[96px]">
              {bookName} {chapter}
            </span>
            {!isWebRuntime() && (
              <button
                type="button"
                onClick={() => onChangeAudioMode(audioMode === "online" ? "offline" : "online")}
                className="flex h-7 items-center gap-1 rounded-full px-2 text-[10px] font-bold"
                style={{
                  backgroundColor:
                    audioMode === "online" ? "var(--blue-soft)" : "var(--green-soft)",
                  color: audioMode === "online" ? "var(--blue)" : "var(--green)",
                }}
                title={t("audio.toggleModeTip")}
              >
                {audioMode === "online" ? (
                  <Wifi className="h-3 w-3 shrink-0" />
                ) : (
                  <HardDrive className="h-3 w-3 shrink-0" />
                )}
                <span>{audioMode === "online" ? t("audio.online") : t("audio.local")}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => {
                const idx = RATES.indexOf(playbackRate);
                onChangePlaybackRate(RATES[(idx + 1) % RATES.length]);
              }}
              className="rounded-full px-2 py-1 text-[11px] font-bold tabular-nums"
              style={{
                backgroundColor: "var(--bg-secondary)",
                color: playbackRate !== 1 ? "var(--accent)" : "var(--text-primary)",
              }}
              title={t("audio.speed")}
            >
              {playbackRate}x
            </button>
            <button
              type="button"
              onClick={onToggleMinimized}
              className="flex h-8 w-8 items-center justify-center rounded-full border"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
              title={t("audio.minimize")}
              aria-label={t("audio.minimize")}
            >
              <ChevronDown className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={() => {
                audioRef.current?.pause();
                onClose();
              }}
              className="flex h-8 w-8 items-center justify-center rounded-full border"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-secondary)" }}
              aria-label={t("ai.close")}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {/* Centre : Titre empilé + scrubber rouge #F04C59 */}
        <div className="flex flex-1 flex-col items-center justify-center gap-1.5 min-w-0">
          <div className="hidden text-center sm:block">
            <div className="text-[13px] font-bold leading-tight" style={{ color: "var(--text-primary)" }}>
              {getAudioVersionLabel(currentVersionId)} — {bookName} {chapter}
            </div>
            <div className="text-[11px] leading-tight" style={{ color: "var(--text-muted)" }}>
              {audio
                ? isWebRuntime() || !audio.downloaded
                  ? t("audio.onlineSource")
                  : t("audio.offlineSource")
                : t("audio.unavailableNow")}
              {activeVerseInfo && (
                <span style={{ color: "var(--accent)" }}>
                  {" "}
                  • {activeVerseInfo.exact ? `v.${activeVerseInfo.verse}` : `≈ v.${activeVerseInfo.verse}`}
                </span>
              )}
            </div>
          </div>

          <div className="flex w-full max-w-[460px] items-center gap-2.5">
            <span className="w-9 text-right text-[11px] tabular-nums" style={{ color: "var(--text-secondary)" }}>
              {formatTime(currentTime)}
            </span>
            <input
              type="range"
              min={0}
              max={duration || 100}
              step={0.5}
              value={Math.min(currentTime, duration || 100)}
              onChange={handleSeek}
              className="audio-range flex-1"
              style={{ background: trackBg }}
              aria-label={t("audio.playbackPos")}
            />
            <span className="w-9 text-[11px] tabular-nums" style={{ color: "var(--text-secondary)" }}>
              {formatTime(duration)}
            </span>
          </div>

          {error && (
            <p className="text-[11px]" style={{ color: "var(--accent)" }}>
              {error}
            </p>
          )}
        </div>

        {/* Droite : Vitesse popover, Volume, Hors-ligne / Télécharger, Auto-suivant, × */}
        <div className="hidden items-center gap-1 sm:flex">
          <div className="relative">
            <button
              type="button"
              onClick={() => setSpeedOpen((o) => !o)}
              className="flex h-9 w-10 items-center justify-center rounded-full text-xs font-bold tabular-nums hover:bg-white/10"
              style={{ color: "var(--text-primary)" }}
              title={t("audio.speed")}
            >
              {playbackRate}x
            </button>
            {speedOpen && (
              <div
                className="absolute bottom-full right-0 mb-2 grid w-36 grid-cols-2 gap-1 rounded-xl border p-1.5"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-subtle)",
                  boxShadow: "var(--shadow-soft)",
                }}
              >
                {RATES.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => {
                      onChangePlaybackRate(r);
                      setSpeedOpen(false);
                    }}
                    className="block w-full rounded-lg px-2 py-1.5 text-center text-xs font-semibold hover:bg-white/10"
                    style={{
                      backgroundColor: r === playbackRate ? "var(--bg-secondary)" : "transparent",
                      color: r === playbackRate ? "var(--accent)" : "var(--text-primary)",
                    }}
                  >
                    {r}x
                  </button>
                ))}
              </div>
            )}
          </div>

          {!isWebRuntime() && (
            <button
              type="button"
              onClick={() => onChangeAudioMode(audioMode === "online" ? "offline" : "online")}
              className="flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-bold transition-colors hover:opacity-90"
              style={{
                backgroundColor:
                  audioMode === "online" ? "var(--blue-soft)" : "var(--green-soft)",
                color: audioMode === "online" ? "var(--blue)" : "var(--green)",
              }}
              title={t("audio.toggleModeTip")}
            >
              {audioMode === "online" ? (
                <Wifi className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <HardDrive className="h-3.5 w-3.5 shrink-0" />
              )}
              <span className="hidden md:inline">
                {audioMode === "online" ? t("audio.online") : t("audio.offline")}
              </span>
            </button>
          )}

          {!isWebRuntime() &&
            (audio && audio.downloaded ? (
              <span
                className="flex h-9 w-9 items-center justify-center rounded-full"
                style={{ color: "var(--green)" }}
                title={t("audio.availableOffline")}
              >
                <HardDrive className="h-4 w-4" />
              </span>
            ) : (
              audio && (
                <button
                  type="button"
                  onClick={handleDownloadCurrent}
                  disabled={downloading}
                  className="flex h-9 w-9 items-center justify-center rounded-full hover:bg-white/10 disabled:opacity-50"
                  style={{ color: "var(--text-primary)" }}
                  title={t("audio.downloadChapterTip")}
                >
                  {downloading ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                </button>
              )
            ))}

          <button
            type="button"
            onClick={onToggleAutoScroll}
            data-autoscroll-trigger
            className="flex h-9 items-center justify-center gap-1 rounded-full px-2 hover:bg-white/10"
            style={{ color: autoScrollEnabled ? "var(--accent)" : "var(--text-muted)" }}
            title={t("topbar.autoScrollStatusTip", { state: autoScrollEnabled ? t("topbar.stateOn") : t("topbar.stateOff") })}
            aria-label={t("nav.autoScroll")}
          >
            <ChevronsDown className="h-4 w-4" />
            <span className="hidden text-[10px] font-bold uppercase tracking-wide md:inline">
              {t("audio.scrollShort")}
            </span>
          </button>

          <button
            type="button"
            onClick={onToggleAutoAdvance}
            className="flex h-9 items-center justify-center gap-1 rounded-full px-2 hover:bg-white/10"
            style={{ color: autoAdvance ? "var(--accent)" : "var(--text-muted)" }}
            title={t("audio.autoAdvanceTip", { state: autoAdvance ? t("topbar.stateOn") : t("topbar.stateOff") })}
          >
            <SkipForward className="h-4 w-4" />
            <span className="hidden text-[10px] font-bold uppercase tracking-wide md:inline">
              Auto
            </span>
          </button>

          <button
            type="button"
            onClick={() => {
              if (muted) setMuted(false);
              else setMuted(true);
            }}
            className="hidden h-9 w-9 items-center justify-center rounded-full hover:bg-white/10 md:flex"
            style={{ color: "var(--text-primary)" }}
            title={t("audio.volume")}
          >
            {muted || volume === 0 ? (
              <VolumeX className="h-4 w-4" />
            ) : (
              <Volume2 className="h-4 w-4" />
            )}
          </button>

          <button
            type="button"
            onClick={onToggleMinimized}
            className="ml-1 flex h-8 w-8 items-center justify-center rounded-full border hover:bg-white/10"
            style={{
              borderColor: "var(--border-subtle)",
              color: "var(--text-primary)",
            }}
            title={t("audio.minimize")}
            aria-label={t("audio.minimize")}
          >
            <ChevronDown className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => {
              audioRef.current?.pause();
              onClose();
            }}
            className="flex h-8 w-8 items-center justify-center rounded-full border hover:bg-white/10"
            style={{
              borderColor: "var(--border-subtle)",
              color: "var(--text-secondary)",
            }}
            title={t("audio.closePlayer")}
            aria-label={t("audio.closePlayer")}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>
        </div>
      )}
    </>
  );
};
