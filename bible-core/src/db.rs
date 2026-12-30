use crate::{
    AiConversationRecord, AiProjectRecord, AudioInfo, AudioStatsResponse, BookAudioStats, BookInfo,
    Bookmark, BookmarkInput, ChapterRef, ChapterResponse, CrossReferenceItem, PreferencesMap,
    SearchResult, VerseItem, VerseLookupItem, VerseTimestamp, VerseTimestampInput, VersionInfo,
    VersionTimestampStats,
};
use anyhow::{anyhow, Context, Result};
use chrono::Utc;
use rusqlite::{params, Connection, OpenFlags, OptionalExtension};
use std::collections::HashMap;
use std::path::{Path, PathBuf};

#[derive(Clone)]
pub struct Database {
    pub path: PathBuf,
    pub data_dir: PathBuf,
}

impl Database {
    pub fn open(data_dir: impl AsRef<Path>) -> Result<Self> {
        let data_dir = data_dir.as_ref().to_path_buf();
        std::fs::create_dir_all(&data_dir)
            .with_context(|| format!("Impossible de créer {:?}", data_dir))?;
        std::fs::create_dir_all(data_dir.join("audio"))
            .with_context(|| format!("Impossible de créer {:?}", data_dir.join("audio")))?;
        let path = data_dir.join("bible.sqlite");
        let db = Self { path, data_dir };
        db.init_schema()?;
        let _ = db.reconcile_audio_files()?;
        Ok(db)
    }

    pub fn conn(&self) -> Result<Connection> {
        let conn = Connection::open(&self.path)
            .with_context(|| format!("Impossible d'ouvrir SQLite {:?}", self.path))?;
        conn.pragma_update(None, "journal_mode", "WAL")?;
        conn.pragma_update(None, "synchronous", "NORMAL")?;
        conn.pragma_update(None, "foreign_keys", "ON")?;
        conn.busy_timeout(std::time::Duration::from_secs(10))?;
        Ok(conn)
    }

    pub fn conn_readonly(&self) -> Result<Connection> {
        let flags = OpenFlags::SQLITE_OPEN_READ_ONLY | OpenFlags::SQLITE_OPEN_NO_MUTEX;
        let conn = match Connection::open_with_flags(&self.path, flags) {
            Ok(c) => c,
            Err(_) => return self.conn(),
        };
        let _ = conn.pragma_update(None, "query_only", "ON");
        let _ = conn.pragma_update(None, "cache_size", -8000i32);
        let _ = conn.busy_timeout(std::time::Duration::from_secs(5));
        Ok(conn)
    }

    pub fn init_schema(&self) -> Result<()> {
        let conn = self.conn()?;
        conn.execute_batch(
            r#"
            CREATE TABLE IF NOT EXISTS versions (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                short_name TEXT NOT NULL,
                description TEXT NOT NULL,
                language TEXT NOT NULL,
                direction TEXT NOT NULL DEFAULT 'LTR',
                sort_order INTEGER NOT NULL DEFAULT 0
            );

            CREATE TABLE IF NOT EXISTS books (
                version_id TEXT NOT NULL,
                book_nr INTEGER NOT NULL,
                name TEXT NOT NULL,
                testament TEXT NOT NULL,
                chapter_count INTEGER NOT NULL,
                PRIMARY KEY (version_id, book_nr)
            );

            CREATE TABLE IF NOT EXISTS verses (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                version_id TEXT NOT NULL,
                book_nr INTEGER NOT NULL,
                chapter INTEGER NOT NULL,
                verse INTEGER NOT NULL,
                text TEXT NOT NULL
            );

            CREATE UNIQUE INDEX IF NOT EXISTS idx_verses_lookup
                ON verses (version_id, book_nr, chapter, verse);

            CREATE INDEX IF NOT EXISTS idx_verses_chapter
                ON verses (version_id, book_nr, chapter);

            CREATE VIRTUAL TABLE IF NOT EXISTS verses_fts USING fts5(
                version_id UNINDEXED,
                book_nr UNINDEXED,
                chapter UNINDEXED,
                verse UNINDEXED,
                text,
                tokenize = 'unicode61 remove_diacritics 2'
            );

            CREATE TABLE IF NOT EXISTS audio_tracks (
                book_nr INTEGER NOT NULL,
                chapter INTEGER NOT NULL,
                filename TEXT NOT NULL,
                remote_url TEXT NOT NULL,
                downloaded INTEGER NOT NULL DEFAULT 0,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (book_nr, chapter)
            );

            CREATE TABLE IF NOT EXISTS bookmarks (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                version_id TEXT NOT NULL,
                book_nr INTEGER NOT NULL,
                chapter INTEGER NOT NULL,
                verse INTEGER NOT NULL,
                note TEXT NOT NULL DEFAULT '',
                color TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                UNIQUE (version_id, book_nr, chapter, verse)
            );

            CREATE TABLE IF NOT EXISTS cross_references (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                from_book INTEGER NOT NULL,
                from_chapter INTEGER NOT NULL,
                from_verse INTEGER NOT NULL,
                to_book INTEGER NOT NULL,
                to_chapter INTEGER NOT NULL,
                to_verse_start INTEGER NOT NULL,
                to_verse_end INTEGER NOT NULL,
                votes INTEGER NOT NULL DEFAULT 0
            );

            CREATE INDEX IF NOT EXISTS idx_xref_from
                ON cross_references (from_book, from_chapter, from_verse, votes DESC);

            CREATE TABLE IF NOT EXISTS preferences (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS verse_timestamps (
                version_id TEXT NOT NULL DEFAULT 'ls1910',
                book_nr INTEGER NOT NULL,
                chapter INTEGER NOT NULL,
                verse INTEGER NOT NULL,
                start_ms INTEGER NOT NULL,
                end_ms INTEGER NOT NULL DEFAULT 0,
                PRIMARY KEY (version_id, book_nr, chapter, verse)
            );

            CREATE TABLE IF NOT EXISTS ai_projects (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                instructions TEXT NOT NULL DEFAULT '',
                color TEXT NOT NULL DEFAULT '#3b82f6',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_ai_projects_updated
                ON ai_projects (updated_at DESC);

            CREATE TABLE IF NOT EXISTS ai_conversations (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                project_id TEXT NOT NULL DEFAULT '',
                version_id TEXT NOT NULL DEFAULT '',
                version_short TEXT NOT NULL DEFAULT '',
                version_name TEXT NOT NULL DEFAULT '',
                book_nr INTEGER NOT NULL DEFAULT 0,
                book_name TEXT NOT NULL DEFAULT '',
                chapter INTEGER NOT NULL DEFAULT 0,
                verses_json TEXT NOT NULL DEFAULT '[]',
                scope TEXT NOT NULL DEFAULT 'chapter',
                passage_text TEXT NOT NULL DEFAULT '',
                surrounding_context TEXT NOT NULL DEFAULT '',
                chapter_full_text TEXT NOT NULL DEFAULT '',
                chapter_verse_count INTEGER NOT NULL DEFAULT 0,
                messages_json TEXT NOT NULL DEFAULT '[]',
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE INDEX IF NOT EXISTS idx_ai_conversations_updated
                ON ai_conversations (updated_at DESC);
            "#,
        )?;
        // Migration idempotente : ajoute `color` sur une base existante si absente
        let has_color: bool = {
            let mut stmt = conn.prepare("PRAGMA table_info(bookmarks)")?;
            let cols = stmt
                .query_map([], |r| r.get::<_, String>(1))?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            cols.iter().any(|c| c == "color")
        };
        if !has_color {
            conn.execute(
                "ALTER TABLE bookmarks ADD COLUMN color TEXT NOT NULL DEFAULT ''",
                [],
            )?;
        }
        // Migration idempotente : ajoute `direction` sur `versions` si absente
        let has_direction: bool = {
            let mut stmt = conn.prepare("PRAGMA table_info(versions)")?;
            let cols = stmt
                .query_map([], |r| r.get::<_, String>(1))?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            cols.iter().any(|c| c == "direction")
        };
        if !has_direction {
            conn.execute(
                "ALTER TABLE versions ADD COLUMN direction TEXT NOT NULL DEFAULT 'LTR'",
                [],
            )?;
        }
        // Migration idempotente : ajoute `project_id` sur `ai_conversations` si absente
        let has_project_id: bool = {
            let mut stmt = conn.prepare("PRAGMA table_info(ai_conversations)")?;
            let cols = stmt
                .query_map([], |r| r.get::<_, String>(1))?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            cols.iter().any(|c| c == "project_id")
        };
        if !has_project_id {
            conn.execute(
                "ALTER TABLE ai_conversations ADD COLUMN project_id TEXT NOT NULL DEFAULT ''",
                [],
            )?;
        }
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_ai_conversations_project ON ai_conversations (project_id, updated_at DESC)",
            [],
        )?;
        // Migration idempotente : passe `verse_timestamps` en multi-versions (`version_id`)
        let has_ts_version_id: bool = {
            let mut stmt = conn.prepare("PRAGMA table_info(verse_timestamps)")?;
            let cols = stmt
                .query_map([], |r| r.get::<_, String>(1))?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            cols.iter().any(|c| c == "version_id")
        };
        if !has_ts_version_id {
            conn.execute_batch(
                "BEGIN IMMEDIATE;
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
                 COMMIT;",
            )?;
        }
        conn.execute(
            "CREATE INDEX IF NOT EXISTS idx_verse_timestamps_lookup ON verse_timestamps (version_id, book_nr, chapter)",
            [],
        )?;
        // Purge unique côté client des anciens horodatages v1 ls1910 (calculés sur un enregistrement 2010 différent du VPS).
        // Cible uniquement les bases clientes héritées (>100 lignes ls1910 sans aucune autre version) pour ne jamais toucher au serveur ni aux tests.
        if std::env::var("SELA_AUDIO_ORIGIN").is_err() {
            let purged: Option<String> = conn
                .query_row(
                    "SELECT value FROM preferences WHERE key = 'timestamps_v2_purged'",
                    [],
                    |r| r.get(0),
                )
                .optional()?;
            if purged.as_deref() != Some("1") {
                let ls_count: i64 = conn.query_row(
                    "SELECT COUNT(*) FROM verse_timestamps WHERE version_id = 'ls1910'",
                    [],
                    |r| r.get(0),
                )?;
                let other_count: i64 = conn.query_row(
                    "SELECT COUNT(*) FROM verse_timestamps WHERE version_id != 'ls1910'",
                    [],
                    |r| r.get(0),
                )?;
                if ls_count > 100 && other_count == 0 {
                    conn.execute(
                        "DELETE FROM verse_timestamps WHERE version_id = 'ls1910'",
                        [],
                    )?;
                }
                conn.execute(
                    "INSERT OR REPLACE INTO preferences (key, value) VALUES ('timestamps_v2_purged', '1')",
                    [],
                )?;
            }
        }
        Ok(())
    }

    /// Remet à `downloaded = 0` les pistes audio marquées présentes en base mais absentes du disque.
    /// Permet de distribuer une base `bible.sqlite` légère (0 Mo d'audio embarqué) qui fonctionne
    /// immédiatement sur chaque appareil sans afficher de faux MP3 locaux.
    pub fn reconcile_audio_files(&self) -> Result<usize> {
        let mut conn = self.conn()?;
        let rows: Vec<(u32, u32, String)> = {
            let mut stmt = conn.prepare(
                "SELECT book_nr, chapter, filename FROM audio_tracks WHERE downloaded = 1",
            )?;
            let mapped = stmt.query_map([], |r| {
                Ok((
                    r.get::<_, u32>(0)?,
                    r.get::<_, u32>(1)?,
                    r.get::<_, String>(2)?,
                ))
            })?;
            mapped.collect::<std::result::Result<Vec<_>, _>>()?
        };

        let audio_dir = self.data_dir.join("audio");
        let missing: Vec<(u32, u32)> = rows
            .into_iter()
            .filter(|(_, _, filename)| {
                let path = audio_dir.join(filename);
                !path.is_file()
            })
            .map(|(book_nr, chapter, _)| (book_nr, chapter))
            .collect();

        if missing.is_empty() {
            return Ok(0);
        }

        let tx = conn.transaction()?;
        {
            let mut upd = tx.prepare(
                "UPDATE audio_tracks SET downloaded = 0, size_bytes = 0 WHERE book_nr = ?1 AND chapter = ?2",
            )?;
            for (book_nr, chapter) in &missing {
                upd.execute(params![book_nr, chapter])?;
            }
        }
        tx.commit()?;
        Ok(missing.len())
    }

    pub fn get_versions(&self) -> Result<Vec<VersionInfo>> {
        let conn = self.conn_readonly()?;
        let mut stmt = conn.prepare(
            "SELECT id, name, short_name, description, language, direction, sort_order
             FROM versions
             ORDER BY sort_order ASC, language ASC, name ASC",
        )?;
        let rows = stmt
            .query_map([], |row| {
                Ok(VersionInfo {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    short_name: row.get(2)?,
                    description: row.get(3)?,
                    language: row.get(4)?,
                    direction: row.get(5)?,
                    sort_order: row.get(6)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn delete_version(&self, version_id: &str) -> Result<bool> {
        let mut conn = self.conn()?;
        let total: i64 = conn.query_row("SELECT COUNT(*) FROM versions", [], |r| r.get(0))?;
        if total <= 1 {
            return Err(anyhow!(
                "Impossible de supprimer la dernière traduction installée."
            ));
        }
        let tx = conn.transaction()?;
        tx.execute("DELETE FROM verses_fts WHERE version_id = ?1", [version_id])?;
        tx.execute("DELETE FROM verses WHERE version_id = ?1", [version_id])?;
        tx.execute("DELETE FROM books WHERE version_id = ?1", [version_id])?;
        let affected = tx.execute("DELETE FROM versions WHERE id = ?1", [version_id])?;
        tx.commit()?;
        Ok(affected > 0)
    }

    pub fn get_books(&self, version_id: &str) -> Result<Vec<BookInfo>> {
        let conn = self.conn_readonly()?;
        let mut stmt = conn.prepare(
            "SELECT
                b.version_id,
                b.book_nr,
                b.name,
                b.testament,
                b.chapter_count,
                COALESCE(a.total_cnt, 0) AS audio_total,
                COALESCE(a.dl_cnt, 0) AS audio_downloaded
             FROM books b
             LEFT JOIN (
                 SELECT book_nr,
                        COUNT(*) AS total_cnt,
                        SUM(CASE WHEN downloaded = 1 THEN 1 ELSE 0 END) AS dl_cnt
                 FROM audio_tracks
                 GROUP BY book_nr
             ) a ON a.book_nr = b.book_nr
             WHERE b.version_id = ?1
             ORDER BY b.book_nr ASC",
        )?;
        let rows = stmt
            .query_map([version_id], |row| {
                Ok(BookInfo {
                    version_id: row.get(0)?,
                    book_nr: row.get(1)?,
                    name: row.get(2)?,
                    testament: row.get(3)?,
                    chapter_count: row.get(4)?,
                    audio_total: row.get(5)?,
                    audio_downloaded: row.get(6)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_audio_info(&self, book_nr: u32, chapter: u32) -> Result<Option<AudioInfo>> {
        let conn = self.conn_readonly()?;
        let row = conn
            .query_row(
                "SELECT filename, remote_url, downloaded, size_bytes
                 FROM audio_tracks
                 WHERE book_nr = ?1 AND chapter = ?2",
                params![book_nr, chapter],
                |r| {
                    Ok((
                        r.get::<_, String>(0)?,
                        r.get::<_, String>(1)?,
                        r.get::<_, i64>(2)?,
                        r.get::<_, i64>(3)?,
                    ))
                },
            )
            .optional()?;

        if let Some((filename, remote_url, downloaded_flag, size_bytes)) = row {
            let local_path = self.data_dir.join("audio").join(&filename);
            let file_exists = local_path.is_file();
            let actual_size = if file_exists {
                std::fs::metadata(&local_path)
                    .map(|m| m.len())
                    .unwrap_or(size_bytes.max(0) as u64)
            } else {
                0
            };
            let downloaded = downloaded_flag == 1 && file_exists && actual_size > 10_240;
            Ok(Some(AudioInfo {
                book_nr,
                chapter,
                filename,
                remote_url,
                downloaded,
                size_bytes: actual_size,
                stream_path: format!("/api/audio/stream/{}/{}", book_nr, chapter),
            }))
        } else {
            Ok(None)
        }
    }

    pub fn get_chapter(
        &self,
        version_id: &str,
        book_nr: u32,
        chapter: u32,
    ) -> Result<ChapterResponse> {
        let conn = self.conn_readonly()?;
        let (version_name, version_short_name, direction): (String, String, String) = conn
            .query_row(
                "SELECT name, short_name, direction FROM versions WHERE id = ?1",
                [version_id],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .map_err(|_| anyhow!("Version introuvable : {}", version_id))?;

        let (book_name, testament, total_chapters): (String, String, u32) = conn
            .query_row(
                "SELECT name, testament, chapter_count
                 FROM books
                 WHERE version_id = ?1 AND book_nr = ?2",
                params![version_id, book_nr],
                |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)),
            )
            .map_err(|_| anyhow!("Livre {} introuvable pour {}", book_nr, version_id))?;

        if chapter == 0 || chapter > total_chapters {
            return Err(anyhow!(
                "Chapitre {} invalide pour {} (1..={})",
                chapter,
                book_name,
                total_chapters
            ));
        }

        let mut stmt = conn.prepare(
            "SELECT chapter, verse, text
             FROM verses
             WHERE version_id = ?1 AND book_nr = ?2 AND chapter = ?3
             ORDER BY verse ASC",
        )?;
        let verses = stmt
            .query_map(params![version_id, book_nr, chapter], |r| {
                Ok(VerseItem {
                    chapter: r.get(0)?,
                    verse: r.get(1)?,
                    text: r.get(2)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;

        let prev = if chapter > 1 {
            Some(ChapterRef {
                book_nr,
                book_name: book_name.clone(),
                chapter: chapter - 1,
            })
        } else {
            conn.query_row(
                "SELECT book_nr, name, chapter_count
                 FROM books
                 WHERE version_id = ?1 AND book_nr < ?2
                 ORDER BY book_nr DESC
                 LIMIT 1",
                params![version_id, book_nr],
                |r| {
                    Ok(ChapterRef {
                        book_nr: r.get(0)?,
                        book_name: r.get(1)?,
                        chapter: r.get(2)?,
                    })
                },
            )
            .optional()?
        };

        let next = if chapter < total_chapters {
            Some(ChapterRef {
                book_nr,
                book_name: book_name.clone(),
                chapter: chapter + 1,
            })
        } else {
            conn.query_row(
                "SELECT book_nr, name
                 FROM books
                 WHERE version_id = ?1 AND book_nr > ?2
                 ORDER BY book_nr ASC
                 LIMIT 1",
                params![version_id, book_nr],
                |r| {
                    Ok(ChapterRef {
                        book_nr: r.get(0)?,
                        book_name: r.get(1)?,
                        chapter: 1,
                    })
                },
            )
            .optional()?
        };

        let mut xref_stmt = conn.prepare(
            "SELECT DISTINCT from_verse
             FROM cross_references
             WHERE from_book = ?1 AND from_chapter = ?2
             ORDER BY from_verse ASC",
        )?;
        let verses_with_refs = xref_stmt
            .query_map(params![book_nr, chapter], |r| r.get::<_, u32>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;

        let mut ts_stmt = conn.prepare(
            "SELECT verse, start_ms, end_ms
             FROM verse_timestamps
             WHERE version_id = ?1 AND book_nr = ?2 AND chapter = ?3
             ORDER BY verse ASC",
        )?;
        let verse_timestamps = ts_stmt
            .query_map(params![version_id, book_nr, chapter], |r| {
                Ok(VerseTimestamp {
                    verse: r.get(0)?,
                    start_ms: r.get(1)?,
                    end_ms: r.get(2)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;

        drop(ts_stmt);
        drop(xref_stmt);
        drop(stmt);
        drop(conn);

        let audio = if version_id == "ls1910" {
            self.get_audio_info(book_nr, chapter)?
        } else if crate::audio::find_server_audio_version(version_id).is_some() {
            let p = self
                .data_dir
                .join("audio")
                .join(version_id)
                .join(format!("{book_nr:02}_{chapter:03}.mp3"));
            let (downloaded, size_bytes) = std::fs::metadata(&p)
                .ok()
                .filter(|m| m.is_file() && m.len() > 10_240)
                .map(|m| (true, m.len()))
                .unwrap_or((false, 0));
            Some(AudioInfo {
                book_nr,
                chapter,
                filename: format!("{version_id}/{book_nr:02}_{chapter:03}.mp3"),
                remote_url: format!(
                    "{}/api/audio/stream/{}/{}/{}",
                    crate::audio::sela_audio_base_url(),
                    version_id,
                    book_nr,
                    chapter
                ),
                downloaded,
                size_bytes,
                stream_path: format!("/api/audio/stream/{}/{}/{}", version_id, book_nr, chapter),
            })
        } else {
            None
        };

        Ok(ChapterResponse {
            version_id: version_id.to_string(),
            version_name,
            version_short_name,
            direction,
            book_nr,
            book_name,
            testament,
            chapter,
            total_chapters,
            verses,
            verses_with_refs,
            verse_timestamps,
            prev,
            next,
            audio,
        })
    }

    pub fn build_fts_query(raw: &str) -> Option<String> {
        let mut terms = Vec::new();
        let mut current = String::new();
        for ch in raw.chars() {
            if ch.is_alphanumeric() {
                current.push(ch);
            } else if !current.is_empty() {
                terms.push(format!("\"{}\"*", current));
                current.clear();
            }
        }
        if !current.is_empty() {
            terms.push(format!("\"{}\"*", current));
        }
        if terms.is_empty() {
            None
        } else {
            Some(terms.join(" "))
        }
    }

    pub fn search_verses(
        &self,
        version_id: &str,
        raw_query: &str,
        testament: Option<&str>,
        limit: u32,
    ) -> Result<Vec<SearchResult>> {
        let Some(fts_query) = Self::build_fts_query(raw_query) else {
            return Ok(Vec::new());
        };
        let limit = limit.clamp(1, 200);
        let conn = self.conn_readonly()?;
        let test_filter = match testament {
            Some("AT") | Some("at") => Some("AT"),
            Some("NT") | Some("nt") => Some("NT"),
            _ => None,
        };

        let mut stmt = conn.prepare(
            "SELECT f.version_id, f.book_nr, b.name, b.testament, f.chapter, f.verse, f.text
             FROM verses_fts f
             JOIN books b ON b.version_id = f.version_id AND b.book_nr = f.book_nr
             WHERE verses_fts MATCH ?1
               AND f.version_id = ?2
               AND (?3 IS NULL OR b.testament = ?3)
             ORDER BY f.book_nr ASC, f.chapter ASC, f.verse ASC
             LIMIT ?4",
        )?;

        let rows = stmt
            .query_map(params![fts_query, version_id, test_filter, limit], |r| {
                Ok(SearchResult {
                    version_id: r.get(0)?,
                    book_nr: r.get(1)?,
                    book_name: r.get(2)?,
                    testament: r.get(3)?,
                    chapter: r.get(4)?,
                    verse: r.get(5)?,
                    text: r.get(6)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;

        Ok(rows)
    }

    pub fn get_cross_references(
        &self,
        version_id: &str,
        book_nr: u32,
        chapter: u32,
        verse: u32,
        limit: u32,
    ) -> Result<Vec<CrossReferenceItem>> {
        let limit = limit.clamp(1, 100);
        let conn = self.conn_readonly()?;
        let mut stmt = conn.prepare(
            "SELECT to_book, to_chapter, to_verse_start, to_verse_end, votes
             FROM cross_references
             WHERE from_book = ?1 AND from_chapter = ?2 AND from_verse = ?3
             ORDER BY votes DESC
             LIMIT ?4",
        )?;

        let raw = stmt
            .query_map(params![book_nr, chapter, verse, limit], |r| {
                Ok((
                    r.get::<_, u32>(0)?,
                    r.get::<_, u32>(1)?,
                    r.get::<_, u32>(2)?,
                    r.get::<_, u32>(3)?,
                    r.get::<_, i32>(4)?,
                ))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        drop(stmt);

        let mut book_stmt =
            conn.prepare("SELECT name FROM books WHERE version_id = ?1 AND book_nr = ?2")?;
        let mut verse_stmt = conn.prepare(
            "SELECT text FROM verses
             WHERE version_id = ?1 AND book_nr = ?2 AND chapter = ?3
               AND verse >= ?4 AND verse <= ?5
             ORDER BY verse ASC",
        )?;

        let mut out = Vec::with_capacity(raw.len());
        for (to_book, to_chapter, to_start, to_end, votes) in raw {
            let to_book_name: String = book_stmt
                .query_row(params![version_id, to_book], |r| r.get(0))
                .optional()?
                .unwrap_or_else(|| format!("Livre {}", to_book));

            let texts = verse_stmt
                .query_map(
                    params![version_id, to_book, to_chapter, to_start, to_end],
                    |r| r.get::<_, String>(0),
                )?
                .collect::<std::result::Result<Vec<_>, _>>()?;

            let text = texts.join(" ");
            if !text.is_empty() {
                out.push(CrossReferenceItem {
                    from_book: book_nr,
                    from_chapter: chapter,
                    from_verse: verse,
                    to_book,
                    to_book_name,
                    to_chapter,
                    to_verse_start: to_start,
                    to_verse_end: to_end,
                    votes,
                    text,
                });
            }
        }
        Ok(out)
    }

    pub fn get_chapter_cross_references(
        &self,
        version_id: &str,
        book_nr: u32,
        chapter: u32,
        limit: u32,
    ) -> Result<Vec<CrossReferenceItem>> {
        let limit = limit.clamp(1, 50);
        let conn = self.conn_readonly()?;
        let mut stmt = conn.prepare(
            "SELECT from_verse, to_book, to_chapter, to_verse_start, to_verse_end, votes
             FROM cross_references
             WHERE from_book = ?1 AND from_chapter = ?2
             ORDER BY votes DESC
             LIMIT ?3",
        )?;

        let raw = stmt
            .query_map(params![book_nr, chapter, limit], |r| {
                Ok((
                    r.get::<_, u32>(0)?,
                    r.get::<_, u32>(1)?,
                    r.get::<_, u32>(2)?,
                    r.get::<_, u32>(3)?,
                    r.get::<_, u32>(4)?,
                    r.get::<_, i32>(5)?,
                ))
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        drop(stmt);

        let mut book_stmt =
            conn.prepare("SELECT name FROM books WHERE version_id = ?1 AND book_nr = ?2")?;
        let mut verse_stmt = conn.prepare(
            "SELECT text FROM verses
             WHERE version_id = ?1 AND book_nr = ?2 AND chapter = ?3
               AND verse >= ?4 AND verse <= ?5
             ORDER BY verse ASC",
        )?;

        let mut out = Vec::with_capacity(raw.len());
        for (from_verse, to_book, to_chapter, to_start, to_end, votes) in raw {
            let to_book_name: String = book_stmt
                .query_row(params![version_id, to_book], |r| r.get(0))
                .optional()?
                .unwrap_or_else(|| format!("Livre {}", to_book));

            let texts = verse_stmt
                .query_map(
                    params![version_id, to_book, to_chapter, to_start, to_end],
                    |r| r.get::<_, String>(0),
                )?
                .collect::<std::result::Result<Vec<_>, _>>()?;

            let text = texts.join(" ");
            if !text.is_empty() {
                out.push(CrossReferenceItem {
                    from_book: book_nr,
                    from_chapter: chapter,
                    from_verse,
                    to_book,
                    to_book_name,
                    to_chapter,
                    to_verse_start: to_start,
                    to_verse_end: to_end,
                    votes,
                    text,
                });
            }
        }
        Ok(out)
    }

    pub fn get_verses_batch(
        &self,
        version_id: &str,
        refs: &[(u32, u32, u32, u32)],
    ) -> Result<Vec<VerseLookupItem>> {
        let conn = self.conn_readonly()?;
        let mut book_stmt =
            conn.prepare("SELECT name FROM books WHERE version_id = ?1 AND book_nr = ?2")?;
        let mut verse_stmt = conn.prepare(
            "SELECT text FROM verses
             WHERE version_id = ?1 AND book_nr = ?2 AND chapter = ?3
               AND verse >= ?4 AND verse <= ?5
             ORDER BY verse ASC",
        )?;

        let mut out = Vec::with_capacity(refs.len());
        for &(book_nr, chapter, verse_start, verse_end) in refs {
            let book_name: String = book_stmt
                .query_row(params![version_id, book_nr], |r| r.get(0))
                .optional()?
                .unwrap_or_else(|| format!("Livre {}", book_nr));
            let end = verse_end.max(verse_start);
            let texts = verse_stmt
                .query_map(
                    params![version_id, book_nr, chapter, verse_start, end],
                    |r| r.get::<_, String>(0),
                )?
                .collect::<std::result::Result<Vec<_>, _>>()?;
            let text = texts.join(" ");
            if !text.is_empty() {
                out.push(VerseLookupItem {
                    book_nr,
                    book_name,
                    chapter,
                    verse_start,
                    verse_end: end,
                    text,
                });
            }
        }
        Ok(out)
    }

    pub fn list_bookmarks(&self) -> Result<Vec<Bookmark>> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare(
            "SELECT bm.id, bm.version_id, bm.book_nr, COALESCE(b.name, 'Livre'),
                    bm.chapter, bm.verse, COALESCE(v.text, ''), bm.note, bm.color, bm.created_at
             FROM bookmarks bm
             LEFT JOIN books b ON b.version_id = bm.version_id AND b.book_nr = bm.book_nr
             LEFT JOIN verses v ON v.version_id = bm.version_id
                               AND v.book_nr = bm.book_nr
                               AND v.chapter = bm.chapter
                               AND v.verse = bm.verse
             ORDER BY bm.created_at DESC, bm.id DESC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(Bookmark {
                    id: r.get(0)?,
                    version_id: r.get(1)?,
                    book_nr: r.get(2)?,
                    book_name: r.get(3)?,
                    chapter: r.get(4)?,
                    verse: r.get(5)?,
                    verse_text: r.get(6)?,
                    note: r.get(7)?,
                    color: r.get(8)?,
                    created_at: r.get(9)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn save_bookmark(&self, input: &BookmarkInput) -> Result<Bookmark> {
        let conn = self.conn()?;
        let existing: Option<(String, String)> = conn
            .query_row(
                "SELECT note, color FROM bookmarks
                 WHERE version_id = ?1 AND book_nr = ?2 AND chapter = ?3 AND verse = ?4",
                params![input.version_id, input.book_nr, input.chapter, input.verse],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .optional()?;

        let (prev_note, prev_color) = existing.unwrap_or_default();
        let note = match &input.note {
            Some(n) => n.trim().to_string(),
            None => prev_note,
        };
        let color = match &input.color {
            Some(c) => match c.trim() {
                "yellow" | "blue" | "green" | "pink" | "purple" | "" => c.trim().to_string(),
                _ => "".to_string(),
            },
            None => prev_color,
        };

        // Si ni note ni couleur, on supprime l'entrée proprement
        let now = Utc::now().to_rfc3339();
        conn.execute(
            "INSERT INTO bookmarks (version_id, book_nr, chapter, verse, note, color, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(version_id, book_nr, chapter, verse)
             DO UPDATE SET note = excluded.note, color = excluded.color, created_at = excluded.created_at",
            params![
                input.version_id,
                input.book_nr,
                input.chapter,
                input.verse,
                note,
                color,
                now
            ],
        )?;

        let id: i64 = conn.query_row(
            "SELECT id FROM bookmarks WHERE version_id = ?1 AND book_nr = ?2 AND chapter = ?3 AND verse = ?4",
            params![input.version_id, input.book_nr, input.chapter, input.verse],
            |r| r.get(0),
        )?;

        let (book_name, verse_text): (String, String) = conn
            .query_row(
                "SELECT COALESCE(b.name, 'Livre'), COALESCE(v.text, '')
                 FROM books b
                 LEFT JOIN verses v ON v.version_id = b.version_id
                                   AND v.book_nr = b.book_nr
                                   AND v.chapter = ?3
                                   AND v.verse = ?4
                 WHERE b.version_id = ?1 AND b.book_nr = ?2",
                params![input.version_id, input.book_nr, input.chapter, input.verse],
                |r| Ok((r.get(0)?, r.get(1)?)),
            )
            .unwrap_or_else(|_| ("Livre".to_string(), String::new()));

        Ok(Bookmark {
            id,
            version_id: input.version_id.clone(),
            book_nr: input.book_nr,
            book_name,
            chapter: input.chapter,
            verse: input.verse,
            verse_text,
            note,
            color,
            created_at: now,
        })
    }

    pub fn delete_bookmark(&self, id: i64) -> Result<bool> {
        let conn = self.conn()?;
        let affected = conn.execute("DELETE FROM bookmarks WHERE id = ?1", [id])?;
        Ok(affected > 0)
    }

    pub fn get_preferences(&self) -> Result<PreferencesMap> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare("SELECT key, value FROM preferences")?;
        let mut map = HashMap::new();
        let rows = stmt.query_map([], |r| Ok((r.get::<_, String>(0)?, r.get::<_, String>(1)?)))?;
        for row in rows {
            let (k, v) = row?;
            map.insert(k, v);
        }
        Ok(map)
    }

    pub fn set_preferences(&self, prefs: &PreferencesMap) -> Result<PreferencesMap> {
        let mut conn = self.conn()?;
        let tx = conn.transaction()?;
        {
            let mut stmt = tx.prepare(
                "INSERT INTO preferences (key, value) VALUES (?1, ?2)
                 ON CONFLICT(key) DO UPDATE SET value = excluded.value",
            )?;
            for (k, v) in prefs {
                stmt.execute(params![k, v])?;
            }
        }
        tx.commit()?;
        self.get_preferences()
    }

    pub fn get_audio_stats(&self) -> Result<AudioStatsResponse> {
        let conn = self.conn_readonly()?;
        // Synchronise rapidement avec les fichiers réellement présents sur disque
        let mut stmt = conn.prepare(
            "SELECT
                b.book_nr,
                b.name,
                b.testament,
                COUNT(a.chapter) AS total_ch,
                SUM(CASE WHEN a.downloaded = 1 THEN 1 ELSE 0 END) AS dl_ch,
                COALESCE(SUM(CASE WHEN a.downloaded = 1 THEN a.size_bytes ELSE 0 END), 0) AS bytes_local
             FROM books b
             LEFT JOIN audio_tracks a ON a.book_nr = b.book_nr
             WHERE b.version_id = (
                 SELECT id FROM versions ORDER BY sort_order ASC LIMIT 1
             )
             GROUP BY b.book_nr, b.name, b.testament
             ORDER BY b.book_nr ASC",
        )?;

        let mut total_tracks = 0u32;
        let mut downloaded_tracks = 0u32;
        let mut total_bytes_local = 0u64;

        let books = stmt
            .query_map([], |r| {
                Ok(BookAudioStats {
                    book_nr: r.get(0)?,
                    book_name: r.get(1)?,
                    testament: r.get(2)?,
                    total_chapters: r.get(3)?,
                    downloaded_chapters: r.get(4)?,
                    bytes_local: r.get::<_, i64>(5)?.max(0) as u64,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;

        for b in &books {
            total_tracks += b.total_chapters;
            downloaded_tracks += b.downloaded_chapters;
            total_bytes_local += b.bytes_local;
        }

        Ok(AudioStatsResponse {
            total_tracks,
            downloaded_tracks,
            total_bytes_local,
            source_label: "Louis Segond 1910 — Internet Archive (Domaine Public)".to_string(),
            audio_dir: self.data_dir.join("audio").to_string_lossy().to_string(),
            books,
        })
    }

    pub fn mark_audio_downloaded(
        &self,
        book_nr: u32,
        chapter: u32,
        size_bytes: u64,
    ) -> Result<()> {
        let conn = self.conn()?;
        conn.execute(
            "UPDATE audio_tracks SET downloaded = 1, size_bytes = ?3 WHERE book_nr = ?1 AND chapter = ?2",
            params![book_nr, chapter, size_bytes as i64],
        )?;
        Ok(())
    }

    pub fn mark_book_audio_deleted(&self, book_nr: u32) -> Result<Vec<String>> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare(
            "SELECT filename FROM audio_tracks WHERE book_nr = ?1 AND downloaded = 1",
        )?;
        let filenames = stmt
            .query_map([book_nr], |r| r.get::<_, String>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        drop(stmt);
        conn.execute(
            "UPDATE audio_tracks SET downloaded = 0, size_bytes = 0 WHERE book_nr = ?1",
            [book_nr],
        )?;
        Ok(filenames)
    }

    pub fn get_tracks_for_books(&self, book_nrs: &[u32]) -> Result<Vec<(u32, u32, String, String, bool)>> {
        let conn = self.conn()?;
        let mut results = Vec::new();
        let mut stmt = conn.prepare(
            "SELECT book_nr, chapter, filename, remote_url, downloaded
             FROM audio_tracks
             WHERE book_nr = ?1
             ORDER BY chapter ASC",
        )?;
        for &bn in book_nrs {
            let rows = stmt.query_map([bn], |r| {
                Ok((
                    r.get::<_, u32>(0)?,
                    r.get::<_, u32>(1)?,
                    r.get::<_, String>(2)?,
                    r.get::<_, String>(3)?,
                    r.get::<_, i64>(4)? == 1,
                ))
            })?;
            for row in rows {
                results.push(row?);
            }
        }
        Ok(results)
    }

    pub fn get_all_book_nrs(&self) -> Result<Vec<u32>> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare("SELECT DISTINCT book_nr FROM audio_tracks ORDER BY book_nr ASC")?;
        let nrs = stmt
            .query_map([], |r| r.get::<_, u32>(0))?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(nrs)
    }

    pub fn save_verse_timestamps(&self, items: &[VerseTimestampInput]) -> Result<usize> {
        if items.is_empty() {
            return Ok(0);
        }
        let mut conn = self.conn()?;
        let tx = conn.transaction()?;
        let mut count = 0usize;
        {
            let mut stmt = tx.prepare(
                "INSERT INTO verse_timestamps (version_id, book_nr, chapter, verse, start_ms, end_ms)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6)
                 ON CONFLICT(version_id, book_nr, chapter, verse)
                 DO UPDATE SET start_ms = excluded.start_ms, end_ms = excluded.end_ms",
            )?;
            for item in items {
                if item.book_nr == 0 || item.chapter == 0 || item.verse == 0 {
                    continue;
                }
                let vid = if item.version_id.trim().is_empty() {
                    "ls1910"
                } else {
                    item.version_id.trim()
                };
                stmt.execute(params![
                    vid,
                    item.book_nr,
                    item.chapter,
                    item.verse,
                    item.start_ms,
                    item.end_ms
                ])?;
                count += 1;
            }
        }
        tx.commit()?;
        Ok(count)
    }

    pub fn get_chapter_timestamps(
        &self,
        version_id: &str,
        book_nr: u32,
        chapter: u32,
    ) -> Result<Vec<VerseTimestamp>> {
        let conn = self.conn_readonly()?;
        let mut stmt = conn.prepare(
            "SELECT verse, start_ms, end_ms
             FROM verse_timestamps
             WHERE version_id = ?1 AND book_nr = ?2 AND chapter = ?3
             ORDER BY verse ASC",
        )?;
        let rows = stmt
            .query_map(params![version_id, book_nr, chapter], |r| {
                Ok(VerseTimestamp {
                    verse: r.get(0)?,
                    start_ms: r.get(1)?,
                    end_ms: r.get(2)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_timestamp_stats(&self) -> Result<Vec<VersionTimestampStats>> {
        let conn = self.conn_readonly()?;
        let mut stmt = conn.prepare(
            "SELECT version_id,
                    COUNT(DISTINCT book_nr || ':' || chapter),
                    COUNT(*)
             FROM verse_timestamps
             GROUP BY version_id
             ORDER BY version_id ASC",
        )?;
        let rows = stmt
            .query_map([], |r| {
                Ok(VersionTimestampStats {
                    version_id: r.get(0)?,
                    chapters_aligned: r.get(1)?,
                    verses_aligned: r.get(2)?,
                })
            })?
            .collect::<std::result::Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_book_name(&self, book_nr: u32) -> Result<String> {
        let conn = self.conn()?;
        let name: Option<String> = conn
            .query_row(
                "SELECT name FROM books WHERE book_nr = ?1 LIMIT 1",
                [book_nr],
                |r| r.get(0),
            )
            .optional()?;
        Ok(name.unwrap_or_else(|| format!("Livre {}", book_nr)))
    }

    pub fn list_ai_conversations(&self, limit: u32) -> Result<Vec<AiConversationRecord>> {
        let conn = self.conn()?;
        let clamped = limit.clamp(1, 200) as i64;
        let mut stmt = conn.prepare(
            "SELECT id, title, project_id, version_id, version_short, version_name, book_nr, book_name,
                    chapter, verses_json, scope, passage_text, surrounding_context,
                    chapter_full_text, chapter_verse_count, messages_json, created_at, updated_at
             FROM ai_conversations
             ORDER BY updated_at DESC
             LIMIT ?1",
        )?;
        let rows = stmt.query_map([clamped], |r| {
            Ok(AiConversationRecord {
                id: r.get(0)?,
                title: r.get(1)?,
                project_id: r.get(2)?,
                version_id: r.get(3)?,
                version_short: r.get(4)?,
                version_name: r.get(5)?,
                book_nr: r.get(6)?,
                book_name: r.get(7)?,
                chapter: r.get(8)?,
                verses_json: r.get(9)?,
                scope: r.get(10)?,
                passage_text: r.get(11)?,
                surrounding_context: r.get(12)?,
                chapter_full_text: r.get(13)?,
                chapter_verse_count: r.get(14)?,
                messages_json: r.get(15)?,
                created_at: r.get(16)?,
                updated_at: r.get(17)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn save_ai_conversation(&self, conv: &AiConversationRecord) -> Result<AiConversationRecord> {
        let id = conv.id.trim();
        if id.is_empty() {
            return Err(anyhow!("Identifiant de conversation requis."));
        }
        let now = Utc::now().to_rfc3339();
        let created_at = if conv.created_at.trim().is_empty() {
            now.clone()
        } else {
            conv.created_at.trim().to_string()
        };
        let saved = AiConversationRecord {
            id: id.to_string(),
            title: if conv.title.trim().is_empty() {
                "Nouvelle conversation".to_string()
            } else {
                conv.title.trim().to_string()
            },
            project_id: conv.project_id.trim().to_string(),
            version_id: conv.version_id.clone(),
            version_short: conv.version_short.clone(),
            version_name: conv.version_name.clone(),
            book_nr: conv.book_nr,
            book_name: conv.book_name.clone(),
            chapter: conv.chapter,
            verses_json: if conv.verses_json.trim().is_empty() {
                "[]".to_string()
            } else {
                conv.verses_json.clone()
            },
            scope: if conv.scope.trim().is_empty() {
                "chapter".to_string()
            } else {
                conv.scope.clone()
            },
            passage_text: conv.passage_text.clone(),
            surrounding_context: conv.surrounding_context.clone(),
            chapter_full_text: conv.chapter_full_text.clone(),
            chapter_verse_count: conv.chapter_verse_count,
            messages_json: if conv.messages_json.trim().is_empty() {
                "[]".to_string()
            } else {
                conv.messages_json.clone()
            },
            created_at,
            updated_at: now,
        };
        let conn = self.conn()?;
        conn.execute(
            "INSERT INTO ai_conversations (
                id, title, project_id, version_id, version_short, version_name, book_nr, book_name,
                chapter, verses_json, scope, passage_text, surrounding_context,
                chapter_full_text, chapter_verse_count, messages_json, created_at, updated_at
             ) VALUES (
                ?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8,
                ?9, ?10, ?11, ?12, ?13,
                ?14, ?15, ?16, ?17, ?18
             )
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                project_id = excluded.project_id,
                version_id = excluded.version_id,
                version_short = excluded.version_short,
                version_name = excluded.version_name,
                book_nr = excluded.book_nr,
                book_name = excluded.book_name,
                chapter = excluded.chapter,
                verses_json = excluded.verses_json,
                scope = excluded.scope,
                passage_text = excluded.passage_text,
                surrounding_context = excluded.surrounding_context,
                chapter_full_text = excluded.chapter_full_text,
                chapter_verse_count = excluded.chapter_verse_count,
                messages_json = excluded.messages_json,
                updated_at = excluded.updated_at",
            params![
                saved.id,
                saved.title,
                saved.project_id,
                saved.version_id,
                saved.version_short,
                saved.version_name,
                saved.book_nr,
                saved.book_name,
                saved.chapter,
                saved.verses_json,
                saved.scope,
                saved.passage_text,
                saved.surrounding_context,
                saved.chapter_full_text,
                saved.chapter_verse_count,
                saved.messages_json,
                saved.created_at,
                saved.updated_at,
            ],
        )?;
        Ok(saved)
    }

    pub fn delete_ai_conversation(&self, id: &str) -> Result<bool> {
        let conn = self.conn()?;
        let rows = conn.execute("DELETE FROM ai_conversations WHERE id = ?1", [id])?;
        Ok(rows > 0)
    }

    pub fn list_ai_projects(&self) -> Result<Vec<AiProjectRecord>> {
        let conn = self.conn()?;
        let mut stmt = conn.prepare(
            "SELECT id, name, description, instructions, color, created_at, updated_at
             FROM ai_projects
             ORDER BY updated_at DESC",
        )?;
        let rows = stmt.query_map([], |r| {
            Ok(AiProjectRecord {
                id: r.get(0)?,
                name: r.get(1)?,
                description: r.get(2)?,
                instructions: r.get(3)?,
                color: r.get(4)?,
                created_at: r.get(5)?,
                updated_at: r.get(6)?,
            })
        })?;
        let mut out = Vec::new();
        for row in rows {
            out.push(row?);
        }
        Ok(out)
    }

    pub fn save_ai_project(&self, proj: &AiProjectRecord) -> Result<AiProjectRecord> {
        let id = proj.id.trim();
        if id.is_empty() {
            return Err(anyhow!("Identifiant de projet requis."));
        }
        let now = Utc::now().to_rfc3339();
        let created_at = if proj.created_at.trim().is_empty() {
            now.clone()
        } else {
            proj.created_at.trim().to_string()
        };
        let saved = AiProjectRecord {
            id: id.to_string(),
            name: if proj.name.trim().is_empty() {
                "Nouveau projet".to_string()
            } else {
                proj.name.trim().to_string()
            },
            description: proj.description.trim().to_string(),
            instructions: proj.instructions.trim().to_string(),
            color: if proj.color.trim().is_empty() {
                "#3b82f6".to_string()
            } else {
                proj.color.trim().to_string()
            },
            created_at,
            updated_at: now,
        };
        let conn = self.conn()?;
        conn.execute(
            "INSERT INTO ai_projects (
                id, name, description, instructions, color, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
             ON CONFLICT(id) DO UPDATE SET
                name = excluded.name,
                description = excluded.description,
                instructions = excluded.instructions,
                color = excluded.color,
                updated_at = excluded.updated_at",
            params![
                saved.id,
                saved.name,
                saved.description,
                saved.instructions,
                saved.color,
                saved.created_at,
                saved.updated_at,
            ],
        )?;
        Ok(saved)
    }

    pub fn delete_ai_project(&self, id: &str) -> Result<bool> {
        let conn = self.conn()?;
        conn.execute(
            "UPDATE ai_conversations SET project_id = '' WHERE project_id = ?1",
            [id],
        )?;
        let rows = conn.execute("DELETE FROM ai_projects WHERE id = ?1", [id])?;
        Ok(rows > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_verse_timestamps_migration_and_version_isolation() {
        let dir = std::env::temp_dir().join(format!(
            "sela-ts-migration-test-{}-{}",
            std::process::id(),
            Utc::now().timestamp_nanos_opt().unwrap_or(0)
        ));
        std::fs::create_dir_all(&dir).unwrap();
        let db_path = dir.join("bible.sqlite");

        // Simule une ancienne base 3 colonnes (sans version_id)
        {
            let conn = Connection::open(&db_path).unwrap();
            conn.execute_batch(
                "CREATE TABLE verse_timestamps (
                    book_nr INTEGER NOT NULL,
                    chapter INTEGER NOT NULL,
                    verse INTEGER NOT NULL,
                    start_ms INTEGER NOT NULL,
                    end_ms INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (book_nr, chapter, verse)
                );
                INSERT INTO verse_timestamps (book_nr, chapter, verse, start_ms, end_ms)
                VALUES (43, 1, 1, 2100, 5600), (43, 1, 2, 5600, 8200);",
            )
            .unwrap();
        }

        // L'ouverture doit migrer automatiquement vers (version_id, book_nr, chapter, verse)
        let db = Database::open(&dir).unwrap();
        let ls_before = db.get_chapter_timestamps("ls1910", 43, 1).unwrap();
        assert_eq!(ls_before.len(), 2);
        assert_eq!(ls_before[0].start_ms, 2100);
        assert_eq!(ls_before[1].verse, 2);

        // Ajout d'horodatages KJV pour le même chapitre (43, 1) — ne doit pas écraser ls1910
        let saved = db
            .save_verse_timestamps(&[
                VerseTimestampInput {
                    version_id: "kjv".to_string(),
                    book_nr: 43,
                    chapter: 1,
                    verse: 1,
                    start_ms: 4300,
                    end_ms: 9100,
                },
                VerseTimestampInput {
                    version_id: "".to_string(),
                    book_nr: 43,
                    chapter: 1,
                    verse: 3,
                    start_ms: 8200,
                    end_ms: 12000,
                },
            ])
            .unwrap();
        assert_eq!(saved, 2);

        let ls_after = db.get_chapter_timestamps("ls1910", 43, 1).unwrap();
        let kjv_after = db.get_chapter_timestamps("kjv", 43, 1).unwrap();
        assert_eq!(ls_after.len(), 3);
        assert_eq!(ls_after[0].start_ms, 2100);
        assert_eq!(ls_after[2].verse, 3);
        assert_eq!(kjv_after.len(), 1);
        assert_eq!(kjv_after[0].start_ms, 4300);

        let stats = db.get_timestamp_stats().unwrap();
        assert_eq!(stats.len(), 2);
        assert_eq!(stats[0].version_id, "kjv");
        assert_eq!(stats[0].chapters_aligned, 1);
        assert_eq!(stats[0].verses_aligned, 1);
        assert_eq!(stats[1].version_id, "ls1910");
        assert_eq!(stats[1].chapters_aligned, 1);
        assert_eq!(stats[1].verses_aligned, 3);

        let _ = std::fs::remove_dir_all(&dir);
    }
}
