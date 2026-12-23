#!/usr/bin/env python3
"""
Génère (UNE SEULE FOIS) les horodatages exacts verset par verset pour les fichiers MP3
locaux et les enregistre dans `data/bible.sqlite` (table `verse_timestamps`).

Moteurs supportés :
  1) `whisper-cli` (whisper.cpp — ultra-léger, rapide sur CPU, ~60 Mo, sans PyTorch)
  2) `faster-whisper` (optionnel, GPU/CPU Python)
  3) `--import-json` (import d'un JSON généré ailleurs, ex. Google Colab)

Une fois importés dans `data/bible.sqlite`, l'application n'a plus besoin d'aucune IA !

Exemples :
  # Tester Jean 1 avec whisper.cpp
  python3 scripts/align_audio_timestamps.py \\
    --engine whisper-cli --whisper-bin /chemin/whisper-cli --model-path /chemin/ggml-base-q5_1.bin \\
    --books 43 --chapter 1

  # Aligner toute la Bible (priorité : NT, Psaumes, Proverbes, Genèse, puis reste AT)
  python3 scripts/align_audio_timestamps.py \\
    --engine whisper-cli --whisper-bin /chemin/whisper-cli --model-path /chemin/ggml-base-q5_1.bin \\
    --books all --workers 3 --threads 4

  # Importer un JSON existant vers le serveur local
  python3 scripts/align_audio_timestamps.py --import-json timestamps.json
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
    list(range(40, 67))  # Nouveau Testament (27 livres, 260 chapitres)
    + [19, 20, 1]        # Psaumes, Proverbes, Genèse (231 chapitres)
    + list(range(2, 19)) # Exode à Job
    + list(range(21, 40))# Ecclésiaste à Malachie
)

ELISIONS_RE = re.compile(r"\b(?:l|d|qu|s|n|j|c|m|t)['’]")


def strip_accents(s: str) -> str:
    return "".join(
        ch for ch in unicodedata.normalize("NFD", s) if unicodedata.category(ch) != "Mn"
    )


def norm_words(text: str) -> list[str]:
    text = strip_accents(text.lower())
    text = ELISIONS_RE.sub(" ", text)
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return [w for w in text.split() if len(w) > 0]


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


def parse_whisper_cli_json(json_path: Path) -> tuple[list[tuple[str, int, int]], int]:
    """
    Parse la sortie JSON de `whisper-cli -ojf --max-len 1 --split-on-word`.
    Utilise directement les offsets de segments (déjà découpés mot par mot avec précision).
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
        seg_words = norm_words(raw_text)
        if not seg_words:
            continue
        span = max(1, seg_to - seg_from)
        step = span / len(seg_words)
        for idx, nw in enumerate(seg_words):
            ws = int(seg_from + idx * step)
            we = int(seg_from + (idx + 1) * step)
            words.append((nw, ws, we))

    return words, max_ms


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


def align_verses_to_words(
    verses: list[tuple[int, str]],
    words: list[tuple[str, int, int]],
    total_ms: int,
) -> tuple[list[dict], int]:
    """
    Alignement monotone robuste par ancres multi-mots + interpolation proportionnelle.
    Retourne `(items, nb_ancres_trouvées)`.
    """
    n_verses = len(verses)
    if n_verses == 0:
        return [], 0

    duration_ms = max(total_ms, words[-1][2] if words else 0, 1000)
    weights = [spoken_weight(t) for _, t in verses]
    total_weight = sum(weights) or 1.0
    cum_ratios: list[float] = []
    acc = 0.0
    for w in weights:
        cum_ratios.append(acc / total_weight)
        acc += w

    # Positions attendues dans `words`
    n_words = len(words)
    anchors: list[int | None] = [None] * n_verses  # start_ms ou None
    anchor_word_idx: list[int | None] = [None] * n_verses

    if n_words >= 4:
        # Construit la liste complète des mots normalisés par verset (ratio + débuts)
        verse_word_lists = [norm_words(vtext) for _, vtext in verses]
        total_v_words = sum(max(1, len(wl)) for wl in verse_word_lists) or 1
        cum_word_ratios: list[float] = []
        acc_vw = 0
        for wl in verse_word_lists:
            cum_word_ratios.append(acc_vw / total_v_words)
            acc_vw += max(1, len(wl))

        # 1) Pour chaque verset, collecte les TOP-K positions candidates dans une fenêtre raisonnable
        candidates: list[list[tuple[int, int, float]]] = []  # (word_idx, start_ms, match_score)
        for i in range(n_verses):
            prefix = verse_word_lists[i][:6]
            if not prefix:
                candidates.append([])
                continue

            if i == 0:
                win_start, win_end = 0, min(n_words, 28)
                expected_idx = 5
            else:
                expected_idx = int(cum_word_ratios[i] * n_words)
                half_win = max(25, n_words // 7)
                win_start = max(0, expected_idx - half_win)
                win_end = min(n_words, expected_idx + half_win)

            k = min(len(prefix), 4)
            scored_list: list[tuple[float, int, int, float]] = []
            for wi in range(win_start, win_end):
                first_sim = word_sim(prefix[0], words[wi][0])
                if first_sim < 0.68:
                    continue
                hits = first_sim
                w_pos = wi + 1
                for m in range(1, k):
                    local_best = 0.0
                    local_pos = w_pos
                    for off in range(0, min(3, max(0, n_words - w_pos))):
                        s = word_sim(prefix[m], words[w_pos + off][0])
                        if s > local_best:
                            local_best = s
                            local_pos = w_pos + off
                    hits += local_best
                    w_pos = min(n_words, local_pos + 1)

                score = hits / k
                min_threshold = 0.68 if k >= 3 else (0.80 if k == 2 else 0.92)
                if score < min_threshold:
                    continue

                dist_pen = abs(wi - expected_idx) / max(30.0, n_words * 0.35)
                rank = score - 0.16 * min(1.0, dist_pen)
                scored_list.append((rank, wi, max(0, int(words[wi][1])), score))

            # Garde les 6 meilleures positions espacées (évite les doublons voisins)
            scored_list.sort(key=lambda x: x[0], reverse=True)
            picked: list[tuple[int, int, float]] = []
            for _, wi, start_ms, raw_score in scored_list:
                if all(abs(wi - p_wi) >= 3 for p_wi, _, _ in picked):
                    picked.append((wi, start_ms, raw_score))
                if len(picked) >= 6:
                    break
            candidates.append(picked)

        # 2) Programmation dynamique globale : chaîne monotone maximale en qualité + cohérence de débit
        # Chaque état = (verset_i, cand_j) -> (meilleur_score_total, (prev_i, prev_j))
        dp: list[list[tuple[float, tuple[int, int] | None]]] = [
            [(0.0, None) for _ in cands] for cands in candidates
        ]
        # Bonus d'ancrage par verset (0.5..1.0+) moins pénalité si le débit entre 2 ancres dévie
        for i in range(n_verses):
            for j, (wi, start_ms, raw_score) in enumerate(candidates[i]):
                base_val = raw_score
                best_val = base_val
                best_prev: tuple[int, int] | None = None

                # Compare avec les ancres précédentes (jusqu'à 8 versets en arrière)
                lookback_start = max(0, i - 8)
                for pi in range(lookback_start, i):
                    for pj, (pwi, p_ms, _) in enumerate(candidates[pi]):
                        if pwi >= wi or p_ms >= start_ms:
                            continue
                        dt_sec = (start_ms - p_ms) / 1000.0
                        chars = sum(len(verses[x][1]) for x in range(pi, i))
                        # Débit moyen attendu ~14 car./s ; pénalise fort les écarts absurdes
                        expected_sec = max(1.0, chars / 14.5)
                        ratio = dt_sec / expected_sec
                        if ratio < 0.38 or ratio > 2.6:
                            continue
                        # Pénalité douce autour de ratio == 1.0 + légère pénalité de saut
                        rate_pen = 0.45 * abs(ratio - 1.0)
                        if ratio > 1.45:
                            rate_pen += 0.35 * (ratio - 1.45)
                        elif ratio < 0.65:
                            rate_pen += 0.45 * (0.65 - ratio)
                        cand_val = dp[pi][pj][0] + base_val - rate_pen
                        if cand_val > best_val:
                            best_val = cand_val
                            best_prev = (pi, pj)

                dp[i][j] = (best_val, best_prev)

        # Remonte la meilleure chaîne globale
        best_end_val = -1e9
        best_end: tuple[int, int] | None = None
        for i in range(n_verses):
            for j in range(len(candidates[i])):
                if dp[i][j][0] > best_end_val:
                    best_end_val = dp[i][j][0]
                    best_end = (i, j)

        cur = best_end
        while cur is not None:
            ci, cj = cur
            wi, start_ms, _ = candidates[ci][cj]
            anchors[ci] = start_ms
            anchor_word_idx[ci] = wi
            cur = dp[ci][cj][1]

    # Nettoyage de monotonie stricte sur les ancres (évite tout croisement)
    prev_ms = -1
    for i in range(n_verses):
        if anchors[i] is not None:
            if anchors[i] <= prev_ms:
                anchors[i] = None
            else:
                prev_ms = anchors[i]  # type: ignore[assignment]

    # Compte des vraies ancres
    anchor_count = sum(1 for a in anchors if a is not None)

    # Interpolation proportionnelle pour les versets non ancrés
    start_ms_list: list[int] = [0] * n_verses
    known_indices = [i for i, a in enumerate(anchors) if a is not None]

    if not known_indices:
        # Aucune ancre : fallback proportionnel complet
        intro_ms = min(3000, int(duration_ms * 0.04))
        usable_ms = max(1000, duration_ms - intro_ms - 500)
        for i in range(n_verses):
            start_ms_list[i] = 0 if i == 0 else int(intro_ms + cum_ratios[i] * usable_ms)
    else:
        for i in known_indices:
            start_ms_list[i] = anchors[i]  # type: ignore[assignment]

        # Avant la première ancre
        first_k = known_indices[0]
        if first_k > 0:
            first_ms = start_ms_list[first_k]
            span_w = sum(weights[:first_k]) or 1.0
            acc_w = 0.0
            for i in range(first_k):
                start_ms_list[i] = int((acc_w / span_w) * first_ms)
                acc_w += weights[i]

        # Entre deux ancres successives
        for pos in range(len(known_indices) - 1):
            a_idx = known_indices[pos]
            b_idx = known_indices[pos + 1]
            if b_idx - a_idx <= 1:
                continue
            a_ms = start_ms_list[a_idx]
            b_ms = start_ms_list[b_idx]
            span_w = sum(weights[a_idx:b_idx]) or 1.0
            acc_w = weights[a_idx]
            for i in range(a_idx + 1, b_idx):
                start_ms_list[i] = int(a_ms + (acc_w / span_w) * max(0, b_ms - a_ms))
                acc_w += weights[i]

        # Après la dernière ancre
        last_k = known_indices[-1]
        if last_k < n_verses - 1:
            last_ms = start_ms_list[last_k]
            end_cap = max(last_ms + 500, duration_ms - 500)
            span_w = sum(weights[last_k:]) or 1.0
            acc_w = weights[last_k]
            for i in range(last_k + 1, n_verses):
                start_ms_list[i] = int(last_ms + (acc_w / span_w) * (end_cap - last_ms))
                acc_w += weights[i]

    # Garantie monotone stricte finale
    for i in range(1, n_verses):
        if start_ms_list[i] < start_ms_list[i - 1]:
            start_ms_list[i] = start_ms_list[i - 1]

    items: list[dict] = []
    for i, (verse_nr, _) in enumerate(verses):
        s_ms = max(0, min(duration_ms, start_ms_list[i]))
        e_ms = start_ms_list[i + 1] if i + 1 < n_verses else duration_ms
        e_ms = max(s_ms, min(duration_ms, e_ms))
        items.append(
            {
                "book_nr": 0,  # renseigné par l'appelant
                "chapter": 0,
                "verse": int(verse_nr),
                "start_ms": s_ms,
                "end_ms": e_ms,
            }
        )
    return items, anchor_count


def align_one_chapter_whisper_cli(
    task: tuple[int, int, str],
    audio_dir: Path,
    verses: list[tuple[int, str]],
    whisper_bin: Path,
    model_path: Path,
    language: str,
    threads: int,
) -> tuple[int, int, list[dict], int, float, str | None]:
    book_nr, chapter, filename = task
    t0 = time.monotonic()
    mp3_path = audio_dir / filename
    if not mp3_path.is_file():
        return book_nr, chapter, [], 0, 0.0, f"MP3 introuvable : {filename}"

    total_ms = get_audio_duration_ms(mp3_path)

    with tempfile.TemporaryDirectory(prefix="bible_align_") as tmpdir:
        tmp = Path(tmpdir)
        wav_path = tmp / "chapter.wav"
        out_prefix = tmp / "out"
        json_path = tmp / "out.json"

        ff = subprocess.run(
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
            timeout=120,
            check=False,
        )
        if ff.returncode != 0 or not wav_path.is_file():
            return book_nr, chapter, [], 0, time.monotonic() - t0, f"ffmpeg error: {ff.stderr.strip()}"

        wh = subprocess.run(
            [
                str(whisper_bin),
                "-m",
                str(model_path),
                "-l",
                language,
                "-t",
                str(threads),
                "--max-len",
                "1",
                "--split-on-word",
                "--no-prints",
                "-ojf",
                "-of",
                str(out_prefix),
                "-f",
                str(wav_path),
            ],
            capture_output=True,
            text=True,
            timeout=600,
            check=False,
        )
        if wh.returncode != 0 or not json_path.is_file():
            # Fallback si `-ojf` non supporté : tenter `-oj`
            wh2 = subprocess.run(
                [
                    str(whisper_bin),
                    "-m",
                    str(model_path),
                    "-l",
                    language,
                    "-t",
                    str(threads),
                    "--max-len",
                    "1",
                    "--split-on-word",
                    "-oj",
                    "-of",
                    str(out_prefix),
                    "-f",
                    str(wav_path),
                ],
                capture_output=True,
                text=True,
                timeout=600,
                check=False,
            )
            if wh2.returncode != 0 or not json_path.is_file():
                return (
                    book_nr,
                    chapter,
                    [],
                    0,
                    time.monotonic() - t0,
                    f"whisper-cli error: {(wh2.stderr or wh.stderr).strip()[:240]}",
                )

        words, json_max_ms = parse_whisper_cli_json(json_path)
        items, anchor_cnt = align_verses_to_words(verses, words, max(total_ms, json_max_ms))
        for it in items:
            it["book_nr"] = int(book_nr)
            it["chapter"] = int(chapter)
        return book_nr, chapter, items, anchor_cnt, time.monotonic() - t0, None


def import_json_to_server(json_path: Path, api_url: str) -> None:
    items = json.loads(json_path.read_text(encoding="utf-8"))
    payload = json.dumps({"items": items}).encode("utf-8")
    req = urllib.request.Request(
        f"{api_url.rstrip('/')}/api/audio/timestamps/import",
        data=payload,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=60) as resp:
        print("Réponse serveur :", resp.read().decode("utf-8"))


def save_items_sqlite(conn: sqlite3.Connection, lock: threading.Lock, items: list[dict]) -> None:
    if not items:
        return
    with lock:
        conn.executemany(
            """
            INSERT INTO verse_timestamps (book_nr, chapter, verse, start_ms, end_ms)
            VALUES (?, ?, ?, ?, ?)
            ON CONFLICT(book_nr, chapter, verse)
            DO UPDATE SET start_ms = excluded.start_ms, end_ms = excluded.end_ms
            """,
            [
                (it["book_nr"], it["chapter"], it["verse"], it["start_ms"], it["end_ms"])
                for it in items
            ],
        )
        conn.commit()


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
    conn.execute("PRAGMA journal_mode=WAL")
    conn.execute(
        """
        CREATE TABLE IF NOT EXISTS verse_timestamps (
            book_nr INTEGER NOT NULL,
            chapter INTEGER NOT NULL,
            verse INTEGER NOT NULL,
            start_ms INTEGER NOT NULL,
            end_ms INTEGER NOT NULL DEFAULT 0,
            PRIMARY KEY (book_nr, chapter, verse)
        )
        """
    )
    conn.commit()
    db_lock = threading.Lock()

    if args.books.strip().lower() == "all":
        book_nrs = PRIORITY_ORDER
    else:
        book_nrs = [int(x.strip()) for x in args.books.split(",") if x.strip()]

    existing_done: set[tuple[int, int]] = set()
    if not args.force:
        rows = conn.execute(
            "SELECT DISTINCT book_nr, chapter FROM verse_timestamps"
        ).fetchall()
        existing_done = {(int(b), int(c)) for b, c in rows}

    # Prépare la liste ordonnée des tâches + versets
    tasks: list[tuple[int, int, str]] = []
    verses_by_task: dict[tuple[int, int], list[tuple[int, str]]] = {}

    for b_nr in book_nrs:
        if args.chapter is not None:
            tr_rows = conn.execute(
                "SELECT chapter, filename FROM audio_tracks WHERE book_nr = ? AND chapter = ? AND downloaded = 1",
                (b_nr, args.chapter),
            ).fetchall()
        else:
            tr_rows = conn.execute(
                "SELECT chapter, filename FROM audio_tracks WHERE book_nr = ? AND downloaded = 1 ORDER BY chapter ASC",
                (b_nr,),
            ).fetchall()

        for ch, fname in tr_rows:
            key = (int(b_nr), int(ch))
            if key in existing_done:
                continue
            v_rows = conn.execute(
                "SELECT verse, text FROM verses WHERE version_id = ? AND book_nr = ? AND chapter = ? ORDER BY verse ASC",
                (args.version, b_nr, ch),
            ).fetchall()
            if not v_rows:
                continue
            tasks.append((int(b_nr), int(ch), fname))
            verses_by_task[key] = [(int(v), str(t)) for v, t in v_rows]

    total = len(tasks)
    print(
        f"==> {total} chapitre(s) à aligner (ignorés déjà faits : {len(existing_done)}, "
        f"workers={args.workers}, threads={args.threads})",
        flush=True,
    )
    if total == 0:
        conn.close()
        return 0

    all_out_items: list[dict] = []
    t_start = time.monotonic()
    completed = 0
    errors = 0

    def _run_one(task: tuple[int, int, str]):
        return align_one_chapter_whisper_cli(
            task,
            audio_dir,
            verses_by_task[(task[0], task[1])],
            whisper_bin,
            model_path,
            args.language,
            args.threads,
        )

    with concurrent.futures.ThreadPoolExecutor(max_workers=max(1, args.workers)) as pool:
        future_map = {pool.submit(_run_one, t): t for t in tasks}
        for fut in concurrent.futures.as_completed(future_map):
            book_nr, chapter, items, anchor_cnt, elapsed, err = fut.result()
            completed += 1
            if err:
                errors += 1
                print(f"[{completed}/{total}] ERREUR {book_nr}:{chapter} — {err}", flush=True)
                continue
            save_items_sqlite(conn, db_lock, items)
            if args.out:
                all_out_items.extend(items)
            avg = (time.monotonic() - t_start) / completed
            eta_min = (total - completed) * avg / 60.0
            print(
                f"[{completed}/{total}] {book_nr}:{chapter} OK — "
                f"{len(items)} versets ({anchor_cnt} ancres exactes) en {elapsed:.1f}s "
                f"| ETA ~{eta_min:.1f} min",
                flush=True,
            )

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

    model = WhisperModel(args.model, device="auto", compute_type="int8")
    conn = sqlite3.connect(str(args.db), timeout=30.0)
    conn.execute("PRAGMA journal_mode=WAL")
    db_lock = threading.Lock()

    book_nrs = PRIORITY_ORDER if args.books.strip().lower() == "all" else [
        int(x.strip()) for x in args.books.split(",") if x.strip()
    ]
    all_items: list[dict] = []

    for book_nr in book_nrs:
        tracks = conn.execute(
            "SELECT chapter, filename FROM audio_tracks WHERE book_nr = ? AND downloaded = 1 ORDER BY chapter ASC",
            (book_nr,),
        ).fetchall()
        for chapter, filename in tracks:
            mp3_path = Path(args.audio_dir) / filename
            if not mp3_path.is_file():
                continue
            verses = conn.execute(
                "SELECT verse, text FROM verses WHERE version_id = ? AND book_nr = ? AND chapter = ? ORDER BY verse ASC",
                (args.version, book_nr, chapter),
            ).fetchall()
            if not verses:
                continue
            print(f"Alignement {book_nr}:{chapter} ({filename})...", flush=True)
            segments, info = model.transcribe(
                str(mp3_path),
                language=args.language,
                word_timestamps=True,
                vad_filter=True,
            )
            words = []
            for seg in segments:
                for w in seg.words or []:
                    for token in norm_words(w.word):
                        words.append((token, int(w.start * 1000), int(w.end * 1000)))
            total_ms = int((info.duration or 0) * 1000)
            items, anchor_cnt = align_verses_to_words(
                [(int(v), str(t)) for v, t in verses], words, total_ms
            )
            for it in items:
                it["book_nr"] = int(book_nr)
                it["chapter"] = int(chapter)
            save_items_sqlite(conn, db_lock, items)
            all_items.extend(items)
            print(f"  -> {len(items)} versets ({anchor_cnt} ancres exactes)", flush=True)

    conn.close()
    if args.out:
        Path(args.out).write_text(json.dumps(all_items, ensure_ascii=False), encoding="utf-8")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Alignement audio → horodatages versets pour Bible Locale"
    )
    parser.add_argument(
        "--engine",
        choices=["whisper-cli", "faster-whisper"],
        default="whisper-cli",
        help="Moteur d'alignement",
    )
    parser.add_argument("--whisper-bin", default="whisper-cli", help="Chemin vers whisper-cli")
    parser.add_argument("--model-path", default="ggml-base-q5_1.bin", help="Modèle ggml pour whisper-cli")
    parser.add_argument("--db", default="data/bible.sqlite", help="Chemin vers bible.sqlite")
    parser.add_argument("--audio-dir", default="data/audio", help="Dossier contenant les MP3")
    parser.add_argument("--version", default="ls1910", help="ID de la traduction (ex. ls1910)")
    parser.add_argument("--language", default="fr", help="Code langue Whisper (ex. fr, en)")
    parser.add_argument("--model", default="base", help="Taille du modèle faster-whisper")
    parser.add_argument("--books", help="Numéros de livres (ex. 43 ou 40,41,42,43) ou 'all'")
    parser.add_argument("--chapter", type=int, default=None, help="Limiter à un seul chapitre (test)")
    parser.add_argument("--workers", type=int, default=2, help="Nombre de chapitres en parallèle")
    parser.add_argument("--threads", type=int, default=6, help="Threads CPU par processus whisper-cli")
    parser.add_argument("--force", action="store_true", help="Ré-aligner même les chapitres déjà faits")
    parser.add_argument("--out", default="", help="Optionnel : écrire aussi un JSON de sortie")
    parser.add_argument("--import-json", help="Importer un JSON existant vers le serveur Bible Locale")
    parser.add_argument("--api", default="http://127.0.0.1:3421", help="URL du serveur Bible Locale")
    args = parser.parse_args()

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
