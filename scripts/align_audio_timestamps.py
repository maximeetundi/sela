#!/usr/bin/env python3
"""
Aligneur audio haute précision multi-versions (v2) pour Sela.
Génère (UNE SEULE FOIS) les horodatages exacts verset par verset pour toutes les
Bibles audio publiques (`ls1910`, `kjv`, `web`, `valera`) et les enregistre dans
`data/bible.sqlite` (table `verse_timestamps`, clé primaire multi-versions
`(version_id, book_nr, chapter, verse)`).

Améliorations v2 :
  1) Alignement global semi-global par programmation dynamique (Needleman-Wunsch à bande)
     sur TOUS les mots du chapitre (au lieu d'un simple matching de préfixe de 4 mots).
     → Ignore proprement le titre parlé du chapitre (intro) et la fin (outro).
     → Élimine les faux ancrages sur les débuts de verset répétitifs ("Et il dit...", "And he said...").
  2) Recalage acoustique sur les silences (`ffmpeg silencedetect`) pour placer chaque
     limite de verset dans la vraie pause respiratoire avant la première syllabe.
  3) Normalisation multilingue (`fr`, `en`, `es`) et support multi-versions entrelacé
     (toutes les versions progressent ensemble sur le NT en priorité).
  4) Support natif de `faster-whisper` (CTranslate2 int8, léger, sans PyTorch),
     `whisper-cli` (whisper.cpp) et `--import-json`.

Exemples :
  # Pilote de validation sur Jean 1 pour les 4 versions
  python3 scripts/align_audio_timestamps.py \
    --engine faster-whisper --model base --threads 2 \
    --db /home/max/sela/data/bible.sqlite --audio-dir /home/max/sela/data/audio \
    --versions ls1910,kjv,web,valera --books 43 --chapter 1 --force

  # Traitement complet en arrière-plan (ordre prioritaire NT → Ps/Pr/Ge → reste AT)
  python3 scripts/align_audio_timestamps.py \
    --engine faster-whisper --model base --threads 2 \
    --db /home/max/sela/data/bible.sqlite --audio-dir /home/max/sela/data/audio \
    --versions ls1910,kjv,web,valera --books all --force
"""
import argparse
import concurrent.futures
import difflib
import json
import re
import sqlite3
import subprocess
import sys
import tempfile
import threading
import time
import unicodedata
import urllib.request
from pathlib import Path

PRIORITY_ORDER = (
    list(range(40, 67))   # Nouveau Testament (27 livres, 260 chapitres)
    + [19, 20, 1]         # Psaumes, Proverbes, Genèse (231 chapitres)
    + list(range(2, 19))  # Exode à Job
    + list(range(21, 40)) # Ecclésiaste à Malachie
)

# version_id -> (sous-dossier dans audio_dir, code langue Whisper)
VERSION_CONFIG: dict[str, tuple[str, str]] = {
    "ls1910": ("", "fr"),
    "kjv": ("kjv", "en"),
    "web": ("web", "en"),
    "valera": ("valera", "es"),
}

FR_ELISIONS_RE = re.compile(r"\b(?:l|d|qu|s|n|j|c|m|t)['’]")
EN_APOSTROPHE_RE = re.compile(r"['’](?=s\b|t\b|re\b|ve\b|ll\b|d\b|m\b|st\b|rt\b)")
BRACKET_NOTES_RE = re.compile(r"\[[^\]]*\]")
SILENCE_START_RE = re.compile(r"silence_start:\s*([0-9.]+)")
SILENCE_END_RE = re.compile(r"silence_end:\s*([0-9.]+)")


def strip_accents(s: str) -> str:
    return "".join(
        ch for ch in unicodedata.normalize("NFD", s) if unicodedata.category(ch) != "Mn"
    )


def norm_words(text: str, lang: str = "fr") -> list[str]:
    text = BRACKET_NOTES_RE.sub(" ", text)
    text = strip_accents(text.lower())
    if lang == "fr":
        text = FR_ELISIONS_RE.sub(" ", text)
    elif lang == "en":
        text = text.replace("’", "'")
        text = re.sub(r"[^a-z0-9']+", " ", text)
        out: list[str] = []
        for tok in text.split():
            tok = tok.strip("'")
            if not tok:
                continue
            # Garde les contractions courantes compactes ou nettoyées (ex: don't -> dont, jesus' -> jesus)
            clean = tok.replace("'", "")
            if clean:
                out.append(clean)
        return out
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return [w for w in text.split() if w]


def spoken_weight(text: str) -> float:
    clean = text.strip()
    if not clean:
        return 16.0
    strong = len(re.findall(r"[.!?;:]", clean))
    light = len(re.findall(r"[,—–]", clean))
    return float(len(clean) + strong * 8 + light * 4 + 16)


def word_sim(a: str, b: str) -> float:
    if a == b:
        return 1.0
    if not a or not b:
        return 0.0
    if abs(len(a) - len(b)) > 3:
        return 0.0
    return difflib.SequenceMatcher(None, a, b).ratio()


def match_score(ref_w: str, hyp_w: str) -> tuple[float, bool]:
    """
    Retourne `(score, est_un_bon_match)`.
    Optimisé pour la boucle interne de la DP.
    """
    if ref_w == hyp_w:
        return 2.4, True
    lr, lh = len(ref_w), len(hyp_w)
    if abs(lr - lh) <= 3:
        # Filtre rapide : au moins la 1re lettre ou 2 lettres communes en début/fin
        if (
            ref_w[0] == hyp_w[0]
            or (lr >= 2 and lh >= 2 and ref_w[:2] == hyp_w[:2])
            or (lr >= 2 and lh >= 2 and ref_w[-2:] == hyp_w[-2:])
        ):
            sim = difflib.SequenceMatcher(None, ref_w, hyp_w).ratio()
            if sim >= 0.72:
                return 1.8 * sim, True
            if sim >= 0.55:
                return 0.25 * sim - 0.5, False
        # Cas très courts (1-2 lettres) ou noms propres légèrement altérés
        elif lr >= 4 and lh >= 4:
            sim = difflib.SequenceMatcher(None, ref_w, hyp_w).ratio()
            if sim >= 0.75:
                return 1.6 * sim, True
        return -1.0, False
    return -1.1, False


def get_audio_duration_ms(mp3_path: Path) -> int:
    try:
        res = subprocess.run(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_entries",
                "format=duration",
                "-of",
                "default=noprint_wrappers=1:nokey=1",
                str(mp3_path),
            ],
            capture_output=True,
            text=True,
            timeout=15,
            check=False,
        )
        val = float(res.stdout.strip())
        if val > 0:
            return int(val * 1000)
    except Exception:
        pass
    return 0


def detect_silences_ms(mp3_path: Path, noise_db: str = "-32dB", min_dur: str = "0.16") -> list[tuple[int, int]]:
    """
    Détecte les pauses acoustiques via ffmpeg silencedetect.
    Retourne une liste triée de `(silence_start_ms, silence_end_ms)`.
    """
    try:
        res = subprocess.run(
            [
                "ffmpeg",
                "-hide_banner",
                "-nostats",
                "-i",
                str(mp3_path),
                "-af",
                f"silencedetect=n={noise_db}:d={min_dur}",
                "-f",
                "null",
                "-",
            ],
            capture_output=True,
            text=True,
            timeout=90,
            check=False,
        )
        stderr = res.stderr or ""
        silences: list[tuple[int, int]] = []
        cur_start: int | None = None
        for line in stderr.splitlines():
            m_start = SILENCE_START_RE.search(line)
            if m_start:
                cur_start = int(float(m_start.group(1)) * 1000)
                continue
            m_end = SILENCE_END_RE.search(line)
            if m_end:
                end_ms = int(float(m_end.group(1)) * 1000)
                start_ms = cur_start if cur_start is not None else max(0, end_ms - 160)
                if end_ms > start_ms:
                    silences.append((start_ms, end_ms))
                cur_start = None
        return silences
    except Exception:
        return []


def banded_semiglobal_align(
    ref_tokens: list[str],
    hyp_tokens: list[str],
) -> list[tuple[int, int]]:
    """
    Alignement semi-global à bande (Needleman-Wunsch) de `ref_tokens` (M) sur `hyp_tokens` (N).
    - Coût d'insertion initial et final dans `hyp_tokens` = 0 (skip intro/outro).
    - Retourne la liste ordonnée des paires `(ref_idx, hyp_idx)` jugées fiables (`good_match`).
    """
    m = len(ref_tokens)
    n = len(hyp_tokens)
    if m == 0 or n == 0:
        return []

    gap_ref = -0.85   # mot du texte biblique manqué par Whisper
    gap_hyp = -0.85   # mot supplémentaire prononcé par le lecteur / halluciné
    neg_inf = -1e12

    # Bande suffisamment large pour absorber le titre d'intro + différences de débit
    half_band = max(120, abs(m - n) + 90)
    # Limite de sécurité mémoire/CPU sur les chapitres géants (ex. Psaume 119 ~2500 mots)
    if n < 2 * half_band:
        half_band = n

    row_lo: list[int] = [0] * (m + 1)
    row_hi: list[int] = [0] * (m + 1)
    ratio = n / max(1, m)
    for i in range(m + 1):
        center = int(round(i * ratio))
        lo = 0 if i == 0 else max(0, center - half_band)
        hi = n if (i == 0 or i == m) else min(n, center + half_band)
        row_lo[i] = lo
        row_hi[i] = hi

    # Traceback compact : 0 = stop, 1 = diag (match/mismatch), 2 = up (gap_ref), 3 = left (gap_hyp)
    tb_rows: list[bytearray] = [bytearray(row_hi[i] - row_lo[i] + 1) for i in range(m + 1)]
    good_rows: list[bytearray] = [bytearray(row_hi[i] - row_lo[i] + 1) for i in range(m + 1)]

    # Ligne 0 : skip gratuit de l'intro parlée dans `hyp_tokens`
    prev_lo = row_lo[0]
    prev_hi = row_hi[0]
    prev_dp = [0.0] * (prev_hi - prev_lo + 1)

    for i in range(1, m + 1):
        cur_lo = row_lo[i]
        cur_hi = row_hi[i]
        cur_len = cur_hi - cur_lo + 1
        cur_dp = [neg_inf] * cur_len
        tb = tb_rows[i]
        good = good_rows[i]
        rw = ref_tokens[i - 1]
        p_off = prev_lo

        for j in range(cur_lo, cur_hi + 1):
            idx = j - cur_lo
            best = neg_inf
            best_dir = 0
            best_good = 0

            # Up: ref[i-1] aligné avec un gap
            if prev_lo <= j <= prev_hi:
                cand_up = prev_dp[j - p_off] + gap_ref
                if cand_up > best:
                    best = cand_up
                    best_dir = 2
                    best_good = 0

            # Diag: ref[i-1] aligné avec hyp[j-1]
            if j > 0 and prev_lo <= j - 1 <= prev_hi:
                sc, is_good = match_score(rw, hyp_tokens[j - 1])
                cand_diag = prev_dp[j - 1 - p_off] + sc
                if cand_diag > best:
                    best = cand_diag
                    best_dir = 1
                    best_good = 1 if is_good else 0

            # Left: hyp[j-1] aligné avec un gap (gratuit si avant le 1er mot de ref? Non, géré par ligne 0)
            if j > cur_lo:
                cand_left = cur_dp[idx - 1] + gap_hyp
                if cand_left > best:
                    best = cand_left
                    best_dir = 3
                    best_good = 0

            cur_dp[idx] = best
            tb[idx] = best_dir
            good[idx] = best_good

        prev_dp = cur_dp
        prev_lo = cur_lo
        prev_hi = cur_hi

    # Skip gratuit de l'outro parlée : on choisit le meilleur j sur la dernière ligne
    best_j = prev_lo
    best_val = neg_inf
    for idx, val in enumerate(prev_dp):
        if val > best_val:
            best_val = val
            best_j = prev_lo + idx

    # Remontée du chemin optimal
    i = m
    j = best_j
    pairs: list[tuple[int, int]] = []
    while i > 0 and j >= 0:
        lo = row_lo[i]
        hi = row_hi[i]
        if j < lo or j > hi:
            break
        idx = j - lo
        direction = tb_rows[i][idx]
        if direction == 1:
            if good_rows[i][idx]:
                pairs.append((i - 1, j - 1))
            i -= 1
            j -= 1
        elif direction == 2:
            i -= 1
        elif direction == 3:
            j -= 1
        else:
            break

    pairs.reverse()
    return pairs


def align_verses_to_words(
    verses: list[tuple[int, str]],
    words: list[tuple[str, int, int]],
    total_ms: int,
    lang: str = "fr",
    silences: list[tuple[int, int]] | None = None,
) -> tuple[list[dict], int, float]:
    """
    Aligne les versets d'un chapitre sur les mots horodatés de Whisper via DP semi-globale
    + recalage acoustique sur les pauses (`silences`).
    Retourne `(items, nb_versets_ancrés, pct_mots_alignés)`.
    """
    n_verses = len(verses)
    if n_verses == 0:
        return [], 0, 0.0

    duration_ms = max(total_ms, words[-1][2] if words else 0, 1000)
    weights = [spoken_weight(t) for _, t in verses]
    total_weight = sum(weights) or 1.0
    cum_ratios: list[float] = []
    acc = 0.0
    for w in weights:
        cum_ratios.append(acc / total_weight)
        acc += w

    # Aplatit tous les mots de la référence biblique
    ref_tokens: list[str] = []
    ref_meta: list[tuple[int, int]] = []  # (verse_idx, word_pos_in_verse)
    verse_word_counts: list[int] = [0] * n_verses
    for vi, (_, vtext) in enumerate(verses):
        wlist = norm_words(vtext, lang=lang)
        verse_word_counts[vi] = len(wlist)
        for wp, tok in enumerate(wlist):
            ref_tokens.append(tok)
            ref_meta.append((vi, wp))

    hyp_tokens = [w[0] for w in words]
    matched_pairs = banded_semiglobal_align(ref_tokens, hyp_tokens)
    matched_pct = (len(matched_pairs) / max(1, len(ref_tokens))) * 100.0

    # Estime la durée moyenne d'un mot parlé à partir des mots alignés (pour back-step fiable)
    word_durs = [
        words[hi][2] - words[hi][1]
        for _, hi in matched_pairs
        if 40 <= (words[hi][2] - words[hi][1]) <= 1200
    ]
    if word_durs:
        word_durs.sort()
        avg_word_ms = max(180.0, min(480.0, float(word_durs[len(word_durs) // 2])))
    else:
        avg_word_ms = 290.0

    # Regroupe les matches par verset
    matches_by_verse: list[list[tuple[int, int]]] = [[] for _ in range(n_verses)]
    for ri, hi in matched_pairs:
        vi, wp = ref_meta[ri]
        matches_by_verse[vi].append((wp, hi))

    anchors: list[int | None] = [None] * n_verses
    prev_end_ms = 0
    for vi in range(n_verses):
        m_list = matches_by_verse[vi]
        if not m_list:
            continue
        first_wp, first_hi = m_list[0]
        last_hi = m_list[-1][1]
        if first_wp == 0:
            anchors[vi] = max(0, int(words[first_hi][1]))
        elif first_wp <= 5:
            est_start = int(words[first_hi][1] - first_wp * avg_word_ms)
            anchors[vi] = max(prev_end_ms, est_start)
        prev_end_ms = max(prev_end_ms, int(words[last_hi][2]))

    # Vérification de monotonie stricte sur les ancres brutes
    last_anchor_ms = -1
    for vi in range(n_verses):
        a = anchors[vi]
        if a is not None:
            if a <= last_anchor_ms:
                anchors[vi] = None
            else:
                last_anchor_ms = a

    anchor_count = sum(1 for a in anchors if a is not None)

    # Interpolation proportionnelle locale entre les 2 ancres immédiatement voisines
    start_ms_list: list[int] = [0] * n_verses
    known_indices = [i for i, a in enumerate(anchors) if a is not None]

    if not known_indices:
        intro_ms = min(3000, int(duration_ms * 0.04))
        usable_ms = max(1000, duration_ms - intro_ms - 500)
        for i in range(n_verses):
            start_ms_list[i] = 0 if i == 0 else int(intro_ms + cum_ratios[i] * usable_ms)
    else:
        for i in known_indices:
            start_ms_list[i] = int(anchors[i])  # type: ignore[arg-type]

        # Avant la 1re ancre
        first_k = known_indices[0]
        if first_k > 0:
            first_ms = start_ms_list[first_k]
            w_before = sum(weights[:first_k]) or 1.0
            est_before_ms = int(min(first_ms, w_before * (avg_word_ms / 5.2)))
            base_start = max(0, first_ms - est_before_ms)
            acc_w = 0.0
            for i in range(first_k):
                start_ms_list[i] = int(base_start + (acc_w / w_before) * (first_ms - base_start))
                acc_w += weights[i]

        # Entre deux ancres consécutives
        for idx_k in range(len(known_indices) - 1):
            a_i = known_indices[idx_k]
            b_i = known_indices[idx_k + 1]
            if b_i - a_i <= 1:
                continue
            t_a = start_ms_list[a_i]
            t_b = start_ms_list[b_i]
            span_w = sum(weights[a_i:b_i]) or 1.0
            acc_w = weights[a_i]
            for i in range(a_i + 1, b_i):
                start_ms_list[i] = int(t_a + (acc_w / span_w) * max(200, t_b - t_a))
                acc_w += weights[i]

        # Après la dernière ancre
        last_k = known_indices[-1]
        if last_k < n_verses - 1:
            t_last = start_ms_list[last_k]
            outro_pad = min(1000, int(duration_ms * 0.015))
            end_limit = max(t_last + 500, duration_ms - outro_pad)
            span_w = sum(weights[last_k:]) or 1.0
            acc_w = weights[last_k]
            for i in range(last_k + 1, n_verses):
                start_ms_list[i] = int(t_last + (acc_w / span_w) * (end_limit - t_last))
                acc_w += weights[i]

    # Recalage acoustique sur les pauses (`silencedetect`)
    if silences:
        # Calcule la fin du dernier mot connu du verset précédent pour ne jamais empiéter dessus
        prev_verse_last_end = [0] * n_verses
        cur_last = 0
        for vi in range(n_verses):
            prev_verse_last_end[vi] = cur_last
            if matches_by_verse[vi]:
                cur_last = max(cur_last, int(words[matches_by_verse[vi][-1][1]][2]))

        for vi in range(n_verses):
            cur = start_ms_list[vi]
            if vi == 0 and cur < 400:
                continue
            min_allowed = max(0, prev_verse_last_end[vi] - 80) if vi > 0 else 0
            best_snap: int | None = None
            best_dist = 999999
            for s_start, s_end in silences:
                if s_end < cur - 380:
                    continue
                if s_end > cur + 240:
                    break
                if s_end < min_allowed:
                    continue
                dist = abs(s_end - cur)
                if dist < best_dist:
                    best_dist = dist
                    # Place la borne dans le souffle juste avant la première syllabe
                    best_snap = max(s_start, s_end - 110)
            if best_snap is not None:
                start_ms_list[vi] = max(0, int(best_snap))

    # Monotonie finale stricte (+200 ms minimum par verset)
    for i in range(1, n_verses):
        if start_ms_list[i] < start_ms_list[i - 1] + 200:
            start_ms_list[i] = start_ms_list[i - 1] + 200

    # Borne dans la durée totale du fichier
    max_start = max(0, duration_ms - 150)
    for i in range(n_verses):
        if start_ms_list[i] > max_start:
            start_ms_list[i] = max_start

    items: list[dict] = []
    for i, (verse_nr, _) in enumerate(verses):
        s_ms = int(start_ms_list[i])
        if i + 1 < n_verses:
            e_ms = max(s_ms + 100, int(start_ms_list[i + 1]))
        else:
            e_ms = max(s_ms + 100, int(duration_ms))
        items.append(
            {
                "verse": int(verse_nr),
                "start_ms": s_ms,
                "end_ms": e_ms,
            }
        )
    return items, anchor_count, matched_pct


def parse_whisper_cli_json(json_path: Path, lang: str = "fr") -> tuple[list[tuple[str, int, int]], int]:
    """
    Parse la sortie JSON de `whisper-cli -ojf --max-len 1 --split-on-word`.
    """
    data = json.loads(json_path.read_text(encoding="utf-8", errors="replace"))
    transcription = data.get("transcription") or []
    words: list[tuple[str, int, int]] = []
    max_ms = 0

    for seg in transcription:
        offsets = seg.get("offsets") or {}
        seg_from = int(offsets.get("from", 0))
        seg_to = int(offsets.get("to", seg_from))
        if seg_to > max_ms:
            max_ms = seg_to
        raw_text = (seg.get("text") or "").strip()
        if not raw_text or (raw_text.startswith("[") and raw_text.endswith("]")):
            continue
        seg_words = norm_words(raw_text, lang=lang)
        if not seg_words:
            continue
        span = max(1, seg_to - seg_from)
        step = span / len(seg_words)
        for idx, nw in enumerate(seg_words):
            ws = int(seg_from + idx * step)
            we = int(seg_from + (idx + 1) * step)
            words.append((nw, ws, we))

    return words, max_ms


def ensure_timestamps_schema(conn: sqlite3.Connection) -> None:
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute("PRAGMA busy_timeout=30000")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS verse_timestamps (
            version_id TEXT NOT NULL DEFAULT 'ls1910',
            book_nr INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            start_ms INTEGER NOT NULL,
            end_ms INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (version_id, book_nr, chapter, verse)
        )
        """
    )
    cols = [r[1] for r in conn.execute("PRAGMA table_info(verse_timestamps)").fetchall()]
    if "version_id" not in cols:
        conn.executescript(
            """
            BEGIN IMMEDIATE;
            ALTER TABLE verse_timestamps RENAME TO verse_timestamps_old;
            CREATE TABLE verse_timestamps (
                version_id TEXT NOT NULL DEFAULT 'ls1910',
                book_nr INTEGER NOT NULL,
                chapter INTEGER NOT NULL,
                verse INTEGER NOT NULL,
                start_ms INTEGER NOT NULL,
                end_ms INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (version_id, book_nr, chapter, verse)
            );
            INSERT INTO verse_timestamps (version_id, book_nr, chapter, verse, start_ms, end_ms)
            SELECT 'ls1910', book_nr, chapter, verse, start_ms, end_ms FROM verse_timestamps_old;
            DROP TABLE verse_timestamps_old;
            COMMIT;
            """
        )
    conn.execute(
        "CREATE INDEX IF NOT EXISTS idx_verse_timestamps_lookup ON verse_timestamps (version_id, book_nr, chapter)"
    )
    conn.commit()


def save_items_sqlite(conn: sqlite3.Connection, lock: threading.Lock, items: list[dict]) -> None:
    if not items:
        return
    with lock:
        conn.executemany(
            """
            INSERT INTO verse_timestamps (version_id, book_nr, chapter, verse, start_ms, end_ms)
            VALUES (?, ?, ?, ?, ?, ?)
            ON CONFLICT(version_id, book_nr, chapter, verse)
            DO UPDATE SET start_ms = excluded.start_ms, end_ms = excluded.end_ms
            """,
            [
                (
                    it.get("version_id", "ls1910"),
                    it["book_nr"],
                    it["chapter"],
                    it["verse"],
                    it["start_ms"],
                    it["end_ms"],
                )
                for it in items
            ],
        )
        conn.commit()


def resolve_version_audio_path(
    audio_dir: Path,
    version_id: str,
    book_nr: int,
    chapter: int,
    track_filenames: dict[tuple[int, int], str] | None = None,
) -> Path:
    subdir, _ = VERSION_CONFIG.get(version_id, (version_id, "fr"))
    if version_id == "ls1910" and track_filenames:
        mapped = track_filenames.get((book_nr, chapter))
        if mapped:
            candidate = audio_dir / mapped
            if candidate.is_file():
                return candidate
    fname = f"{book_nr:02d}_{chapter:03d}.mp3"
    return (audio_dir / subdir / fname) if subdir else (audio_dir / fname)


def build_interleaved_tasks(
    conn: sqlite3.Connection,
    audio_dir: Path,
    versions: list[str],
    book_nrs: list[int],
    only_chapter: int | None,
    force: bool,
) -> tuple[list[tuple[str, int, int, Path]], dict[tuple[str, int, int], list[tuple[int, str]]], int]:
    """
    Construit la file de tâches entrelacée par livre (NT des 4 versions en premier,
    puis Psaumes/Proverbes/Genèse, puis reste AT) sans dépendre de `audio_tracks`.
    """
    existing_done: set[tuple[str, int, int]] = set()
    if not force:
        for vid in versions:
            rows = conn.execute(
                "SELECT DISTINCT book_nr, chapter FROM verse_timestamps WHERE version_id = ?",
                (vid,),
            ).fetchall()
            for b, c in rows:
                existing_done.add((vid, int(b), int(c)))

    # Charge le mapping filename des pistes ls1910 (format ex: 01_Genese_021.mp3)
    ls_track_filenames: dict[tuple[int, int], str] = {}
    if "ls1910" in versions:
        try:
            for b, c, fn in conn.execute("SELECT book_nr, chapter, filename FROM audio_tracks").fetchall():
                if fn:
                    ls_track_filenames[(int(b), int(c))] = str(fn)
        except Exception:
            pass

    chapters_by_book_ver: dict[tuple[str, int], list[int]] = {}
    for vid in versions:
        for b_nr in book_nrs:
            if only_chapter is not None:
                ch_rows = [(only_chapter,)]
            else:
                ch_rows = conn.execute(
                    "SELECT DISTINCT chapter FROM verses WHERE version_id = ? AND book_nr = ? ORDER BY chapter ASC",
                    (vid, b_nr),
                ).fetchall()
            chapters_by_book_ver[(vid, b_nr)] = [int(r[0]) for r in ch_rows]

    tasks: list[tuple[str, int, int, Path]] = []
    verses_by_task: dict[tuple[str, int, int], list[tuple[int, str]]] = {}
    skipped_done = 0

    for b_nr in book_nrs:
        all_chs = sorted({c for vid in versions for c in chapters_by_book_ver.get((vid, b_nr), [])})
        for ch in all_chs:
            for vid in versions:
                if ch not in chapters_by_book_ver.get((vid, b_nr), []):
                    continue
                key = (vid, b_nr, ch)
                if key in existing_done:
                    skipped_done += 1
                    continue
                mp3_path = resolve_version_audio_path(
                    audio_dir, vid, b_nr, ch, ls_track_filenames if vid == "ls1910" else None
                )
                if not mp3_path.is_file() or mp3_path.stat().st_size < 10_240:
                    continue
                v_rows = conn.execute(
                    "SELECT verse, text FROM verses WHERE version_id = ? AND book_nr = ? AND chapter = ? ORDER BY verse ASC",
                    (vid, b_nr, ch),
                ).fetchall()
                if not v_rows:
                    continue
                tasks.append((vid, b_nr, ch, mp3_path))
                verses_by_task[key] = [(int(v), str(t)) for v, t in v_rows]

    return tasks, verses_by_task, skipped_done


def align_one_chapter_whisper_cli(
    task: tuple[str, int, int, Path],
    verses: list[tuple[int, str]],
    whisper_bin: Path,
    model_path: Path,
    lang: str,
    threads: int,
    use_silencedetect: bool,
) -> tuple[str, int, int, list[dict], int, float, float, str]:
    vid, book_nr, chapter, mp3_path = task
    t0 = time.monotonic()
    with tempfile.TemporaryDirectory(prefix="sela_align_") as tmp:
        wav_path = Path(tmp) / "audio.wav"
        out_prefix = Path(tmp) / "out"
        try:
            conv = subprocess.run(
                [
                    "ffmpeg",
                    "-y",
                    "-loglevel",
                    "error",
                    "-i",
                    str(mp3_path),
                    "-ar",
                    "16000",
                    "-ac",
                    "1",
                    "-c:a",
                    "pcm_s16le",
                    str(wav_path),
                ],
                capture_output=True,
                text=True,
                timeout=90,
                check=False,
            )
            if conv.returncode != 0 or not wav_path.is_file():
                return vid, book_nr, chapter, [], 0, 0.0, time.monotonic() - t0, f"ffmpeg: {conv.stderr.strip()[:160]}"

            wh = subprocess.run(
                [
                    str(whisper_bin),
                    "-m",
                    str(model_path),
                    "-f",
                    str(wav_path),
                    "-l",
                    lang,
                    "-t",
                    str(max(1, threads)),
                    "-ojf",
                    "-of",
                    str(out_prefix),
                    "--max-len",
                    "1",
                    "--split-on-word",
                    "--no-prints",
                ],
                capture_output=True,
                text=True,
                timeout=600,
                check=False,
            )
            json_path = Path(f"{out_prefix}.json")
            if wh.returncode != 0 or not json_path.is_file():
                return vid, book_nr, chapter, [], 0, 0.0, time.monotonic() - t0, f"whisper-cli: {wh.stderr.strip()[:160]}"

            words, max_ms = parse_whisper_cli_json(json_path, lang=lang)
            total_ms = get_audio_duration_ms(mp3_path) or max_ms
            silences = detect_silences_ms(mp3_path) if use_silencedetect else []
            items, anchor_cnt, matched_pct = align_verses_to_words(
                verses, words, total_ms, lang=lang, silences=silences
            )
            for it in items:
                it["version_id"] = vid
                it["book_nr"] = book_nr
                it["chapter"] = chapter
            return vid, book_nr, chapter, items, anchor_cnt, matched_pct, time.monotonic() - t0, ""
        except Exception as e:
            return vid, book_nr, chapter, [], 0, 0.0, time.monotonic() - t0, str(e)


def run_whisper_cli_batch(args: argparse.Namespace) -> int:
    db_path = Path(args.db)
    audio_dir = Path(args.audio_dir)
    whisper_bin = Path(args.whisper_bin)
    model_path = Path(args.model_path)

    if not whisper_bin.is_file():
        print(f"Binaire whisper-cli introuvable : {whisper_bin}", file=sys.stderr)
        return 1
    if not model_path.is_file():
        print(f"Modèle introuvable : {model_path}", file=sys.stderr)
        return 1

    conn = sqlite3.connect(str(db_path), timeout=30.0, check_same_thread=False)
    ensure_timestamps_schema(conn)
    db_lock = threading.Lock()

    versions = [v.strip() for v in args.versions.split(",") if v.strip()]
    book_nrs = PRIORITY_ORDER if args.books.strip().lower() == "all" else [
        int(x.strip()) for x in args.books.split(",") if x.strip()
    ]

    tasks, verses_by_task, skipped_done = build_interleaved_tasks(
        conn, audio_dir, versions, book_nrs, args.chapter, args.force
    )
    total = len(tasks)
    print(
        f"==> [whisper-cli] {total} chapitre(s) à aligner (versions={versions}, "
        f"ignorés déjà faits={skipped_done}, workers={args.workers}, threads={args.threads})",
        flush=True,
    )
    if total == 0:
        conn.close()
        return 0

    all_out_items: list[dict] = []
    t_start = time.monotonic()
    completed = 0
    errors = 0

    def _run_one(task: tuple[str, int, int, Path]):
        vid, b_nr, ch, _ = task
        lang = args.language or VERSION_CONFIG.get(vid, ("", "fr"))[1]
        return align_one_chapter_whisper_cli(
            task,
            verses_by_task[(vid, b_nr, ch)],
            whisper_bin,
            model_path,
            lang,
            args.threads,
            not args.no_silencedetect,
        )

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        future_map = {pool.submit(_run_one, t): t for t in tasks}
        for fut in concurrent.futures.as_completed(future_map):
            vid, book_nr, chapter, items, anchor_cnt, matched_pct, elapsed, err = fut.result()
            completed += 1
            if err:
                errors += 1
                print(f"[{completed}/{total}] ERREUR {vid} {book_nr}:{chapter} — {err}", flush=True)
                continue
            save_items_sqlite(conn, db_lock, items)
            if completed % 10 == 0:
                with db_lock:
                    conn.execute("PRAGMA wal_checkpoint(PASSIVE)")
            if args.out:
                all_out_items.extend(items)
            avg = (time.monotonic() - t_start) / completed
            eta_min = (total - completed) * avg / 60.0
            print(
                f"[{completed}/{total}] {vid} {book_nr}:{chapter} OK — "
                f"{len(items)} versets ({anchor_cnt}/{len(items)} ancres, {matched_pct:.1f}% mots) "
                f"en {elapsed:.1f}s | ETA ~{eta_min:.1f} min",
                flush=True,
            )

    with db_lock:
        conn.execute("PRAGMA wal_checkpoint(PASSIVE)")
    conn.close()
    if args.out:
        out_path = Path(args.out)
        out_path.write_text(json.dumps(all_out_items, ensure_ascii=False), encoding="utf-8")
        print(f"JSON écrit : {out_path} ({len(all_out_items)} horodatages)", flush=True)

    print(
        f"==> Terminé : {completed - errors}/{total} chapitres réussis, {errors} erreurs, "
        f"durée totale {(time.monotonic() - t_start) / 60.0:.1f} min",
        flush=True,
    )
    return 0 if errors == 0 else 2


def run_faster_whisper_batch(args: argparse.Namespace) -> int:
    from faster_whisper import WhisperModel  # type: ignore

    print(
        f"==> Chargement faster-whisper modèle='{args.model}' device=cpu compute_type=int8 threads={args.threads}...",
        flush=True,
    )
    model = WhisperModel(
        args.model,
        device="cpu",
        compute_type="int8",
        cpu_threads=max(1, args.threads),
        num_workers=1,
    )

    conn = sqlite3.connect(str(args.db), timeout=30.0)
    ensure_timestamps_schema(conn)
    db_lock = threading.Lock()

    versions = [v.strip() for v in args.versions.split(",") if v.strip()]
    book_nrs = PRIORITY_ORDER if args.books.strip().lower() == "all" else [
        int(x.strip()) for x in args.books.split(",") if x.strip()
    ]
    audio_dir = Path(args.audio_dir)

    tasks, verses_by_task, skipped_done = build_interleaved_tasks(
        conn, audio_dir, versions, book_nrs, args.chapter, args.force
    )
    total = len(tasks)
    print(
        f"==> [faster-whisper] {total} chapitre(s) à aligner (versions={versions}, "
        f"ignorés déjà faits={skipped_done})",
        flush=True,
    )
    if total == 0:
        conn.close()
        return 0

    all_items: list[dict] = []
    t_start = time.monotonic()
    completed = 0
    errors = 0

    for vid, book_nr, chapter, mp3_path in tasks:
        t0 = time.monotonic()
        lang = args.language or VERSION_CONFIG.get(vid, ("", "fr"))[1]
        verses = verses_by_task[(vid, book_nr, chapter)]
        try:
            segments, info = model.transcribe(
                str(mp3_path),
                language=lang,
                word_timestamps=True,
                vad_filter=True,
                vad_parameters={"min_silence_duration_ms": 350},
                beam_size=1,
                condition_on_previous_text=False,
            )
            words: list[tuple[str, int, int]] = []
            for seg in segments:
                for w in seg.words or []:
                    tokens = norm_words(w.word, lang=lang)
                    if not tokens:
                        continue
                    ws = int(w.start * 1000)
                    we = int(w.end * 1000)
                    span = max(1, we - ws)
                    step = span / len(tokens)
                    for idx, tok in enumerate(tokens):
                        words.append((tok, int(ws + idx * step), int(ws + (idx + 1) * step)))

            total_ms = get_audio_duration_ms(mp3_path) or int((info.duration or 0) * 1000)
            silences = [] if args.no_silencedetect else detect_silences_ms(mp3_path)
            items, anchor_cnt, matched_pct = align_verses_to_words(
                verses, words, total_ms, lang=lang, silences=silences
            )
            for it in items:
                it["version_id"] = vid
                it["book_nr"] = int(book_nr)
                it["chapter"] = int(chapter)
            save_items_sqlite(conn, db_lock, items)
            if args.out:
                all_items.extend(items)
            completed += 1
            if completed % 10 == 0:
                conn.execute("PRAGMA wal_checkpoint(PASSIVE)")
            elapsed = time.monotonic() - t0
            avg = (time.monotonic() - t_start) / completed
            eta_min = (total - completed) * avg / 60.0
            preview = ", ".join(f"v{it['verse']}={it['start_ms']}ms" for it in items[:4])
            print(
                f"[{completed}/{total}] {vid} {book_nr}:{chapter} OK — "
                f"{len(items)}v ({anchor_cnt}/{len(items)} ancres, {matched_pct:.1f}% mots, "
                f"{len(silences)} sil.) en {elapsed:.1f}s | {preview} | ETA ~{eta_min:.1f}m",
                flush=True,
            )
        except Exception as e:
            completed += 1
            errors += 1
            print(f"[{completed}/{total}] ERREUR {vid} {book_nr}:{chapter} — {e}", flush=True)

    conn.execute("PRAGMA wal_checkpoint(PASSIVE)")
    conn.close()
    if args.out:
        Path(args.out).write_text(json.dumps(all_items, ensure_ascii=False), encoding="utf-8")
        print(f"JSON écrit : {args.out} ({len(all_items)} horodatages)", flush=True)
    print(
        f"==> Terminé : {completed - errors}/{total} chapitres réussis, {errors} erreurs, "
        f"durée totale {(time.monotonic() - t_start) / 60.0:.1f} min",
        flush=True,
    )
    return 0 if errors == 0 else 2


def import_json_to_server(json_path: Path, api_url: str) -> None:
    items = json.loads(json_path.read_text(encoding="utf-8"))
    if not isinstance(items, list):
        raise ValueError("Le JSON doit contenir une liste d'horodatages.")
    url = api_url.rstrip("/") + "/api/audio/timestamps/import"
    chunk_size = 500
    total = 0
    for start in range(0, len(items), chunk_size):
        chunk = items[start : start + chunk_size]
        req = urllib.request.Request(
            url,
            data=json.dumps({"items": chunk}).encode("utf-8"),
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=30) as resp:
            body = json.loads(resp.read().decode("utf-8"))
            total += int(body.get("imported", 0))
    print(f"Importé {total} horodatages vers {url}")


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Alignement audio haute précision multi-versions (v2) pour Sela"
    )
    parser.add_argument(
        "--engine",
        choices=["whisper-cli", "faster-whisper"],
        default="faster-whisper",
        help="Moteur d'alignement (défaut: faster-whisper)",
    )
    parser.add_argument("--whisper-bin", default="whisper-cli", help="Chemin vers whisper-cli")
    parser.add_argument("--model-path", default="ggml-base-q5_1.bin", help="Modèle ggml pour whisper-cli")
    parser.add_argument("--db", default="data/bible.sqlite", help="Chemin vers bible.sqlite")
    parser.add_argument("--audio-dir", default="data/audio", help="Dossier contenant les MP3")
    parser.add_argument(
        "--versions",
        default="",
        help="Liste de versions séparées par virgules (ex. ls1910,kjv,web,valera)",
    )
    parser.add_argument("--version", default="ls1910", help="Alias mono-version (rétrocompatibilité)")
    parser.add_argument(
        "--language",
        default="",
        help="Forcer un code langue Whisper (sinon auto-détecté par version)",
    )
    parser.add_argument("--model", default="base", help="Taille du modèle faster-whisper (base, small, tiny)")
    parser.add_argument("--books", help="Numéros de livres (ex. 43 ou 40,41,42,43) ou 'all'")
    parser.add_argument("--chapter", type=int, default=None, help="Limiter à un seul chapitre (test)")
    parser.add_argument("--workers", type=int, default=2, help="Nombre de chapitres en parallèle (whisper-cli)")
    parser.add_argument("--threads", type=int, default=2, help="Threads CPU")
    parser.add_argument("--force", action="store_true", help="Ré-aligner même les chapitres déjà faits")
    parser.add_argument("--no-silencedetect", action="store_true", help="Désactiver le recalage acoustique sur pauses")
    parser.add_argument("--out", default="", help="Optionnel : écrire aussi un JSON de sortie")
    parser.add_argument("--import-json", help="Importer un JSON existant vers le serveur local")
    parser.add_argument("--api", default="http://127.0.0.1:3421", help="URL du serveur local")
    args = parser.parse_args()

    if not args.versions:
        args.versions = args.version

    if args.import_json:
        import_json_to_server(Path(args.import_json), args.api)
        return 0

    if not args.books:
        print("Indique --books (ex. --books 43 ou --books all) ou --import-json fichier.json", file=sys.stderr)
        return 1

    if args.engine == "whisper-cli":
        return run_whisper_cli_batch(args)
    return run_faster_whisper_batch(args)


if __name__ == "__main__":
    raise SystemExit(main())
