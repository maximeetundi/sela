use crate::db::Database;
use crate::{CatalogVersion, SharedVersionInstallState, VersionInfo, VersionInstallProgress};
use anyhow::{anyhow, Context, Result};
use futures_util::StreamExt;
use regex::Regex;
use rusqlite::params;
use serde::Deserialize;
use std::collections::{BTreeMap, HashSet};
use std::path::Path;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::Duration;

pub fn new_version_install_state() -> SharedVersionInstallState {
    Arc::new(Mutex::new(VersionInstallProgress {
        stage: "idle".to_string(),
        ..Default::default()
    }))
}

fn update_install_progress(
    state: &Option<SharedVersionInstallState>,
    f: impl FnOnce(&mut VersionInstallProgress),
) {
    if let Some(shared) = state {
        if let Ok(mut guard) = shared.lock() {
            f(&mut guard);
        }
    }
}

#[derive(Debug, Deserialize)]
pub struct GetBibleTranslation {
    pub translation: String,
    #[serde(default)]
    pub description: String,
    #[serde(default)]
    pub lang: String,
    #[serde(default)]
    pub direction: String,
    pub books: Vec<GetBibleBook>,
}

#[derive(Debug, Deserialize)]
pub struct GetBibleBook {
    pub nr: u32,
    pub name: String,
    pub chapters: Vec<GetBibleChapter>,
}

#[derive(Debug, Deserialize)]
pub struct GetBibleChapter {
    pub chapter: u32,
    pub verses: Vec<GetBibleVerse>,
}

#[derive(Debug, Deserialize)]
pub struct GetBibleVerse {
    pub verse: u32,
    pub text: String,
}

#[derive(Debug, Deserialize)]
struct BollsVerse {
    book: u32,
    chapter: u32,
    verse: u32,
    text: String,
}

#[derive(Debug, Deserialize)]
struct ScrollMapperBible {
    #[serde(default)]
    translation: String,
    books: Vec<ScrollMapperBook>,
}

#[derive(Debug, Deserialize)]
struct ScrollMapperBook {
    name: String,
    chapters: Vec<ScrollMapperChapter>,
}

#[derive(Debug, Deserialize)]
struct ScrollMapperChapter {
    chapter: u32,
    verses: Vec<ScrollMapperVerse>,
}

#[derive(Debug, Deserialize)]
struct ScrollMapperVerse {
    verse: u32,
    text: String,
}

#[derive(Debug, Deserialize)]
struct BollsLanguageEntry {
    language: String,
    translations: Vec<BollsTranslationMeta>,
}

#[derive(Debug, Deserialize)]
struct BollsTranslationMeta {
    short_name: String,
    full_name: String,
    #[serde(default)]
    dir: Option<String>,
}

#[derive(Debug, Deserialize)]
struct ArchiveFilesResponse {
    result: Vec<ArchiveFileEntry>,
}

#[derive(Debug, Deserialize)]
struct ArchiveFileEntry {
    name: String,
}

pub const BOOKS_FR: [&str; 66] = [
    "Genèse",
    "Exode",
    "Lévitique",
    "Nombres",
    "Deutéronome",
    "Josué",
    "Juges",
    "Ruth",
    "1 Samuel",
    "2 Samuel",
    "1 Rois",
    "2 Rois",
    "1 Chroniques",
    "2 Chroniques",
    "Esdras",
    "Néhémie",
    "Esther",
    "Job",
    "Psaumes",
    "Proverbes",
    "Ecclésiaste",
    "Cantique des cantiques",
    "Ésaïe",
    "Jérémie",
    "Lamentations",
    "Ézéchiel",
    "Daniel",
    "Osée",
    "Joël",
    "Amos",
    "Abdias",
    "Jonas",
    "Michée",
    "Nahum",
    "Habacuc",
    "Sophonie",
    "Aggée",
    "Zacharie",
    "Malachie",
    "Matthieu",
    "Marc",
    "Luc",
    "Jean",
    "Actes",
    "Romains",
    "1 Corinthiens",
    "2 Corinthiens",
    "Galates",
    "Éphésiens",
    "Philippiens",
    "Colossiens",
    "1 Thessaloniciens",
    "2 Thessaloniciens",
    "1 Timothée",
    "2 Timothée",
    "Tite",
    "Philémon",
    "Hébreux",
    "Jacques",
    "1 Pierre",
    "2 Pierre",
    "1 Jean",
    "2 Jean",
    "3 Jean",
    "Jude",
    "Apocalypse",
];

pub const BOOKS_EN: [&str; 66] = [
    "Genesis",
    "Exodus",
    "Leviticus",
    "Numbers",
    "Deuteronomy",
    "Joshua",
    "Judges",
    "Ruth",
    "1 Samuel",
    "2 Samuel",
    "1 Kings",
    "2 Kings",
    "1 Chronicles",
    "2 Chronicles",
    "Ezra",
    "Nehemiah",
    "Esther",
    "Job",
    "Psalms",
    "Proverbs",
    "Ecclesiastes",
    "Song of Solomon",
    "Isaiah",
    "Jeremiah",
    "Lamentations",
    "Ezekiel",
    "Daniel",
    "Hosea",
    "Joel",
    "Amos",
    "Obadiah",
    "Jonah",
    "Micah",
    "Nahum",
    "Habakkuk",
    "Zephaniah",
    "Haggai",
    "Zechariah",
    "Malachi",
    "Matthew",
    "Mark",
    "Luke",
    "John",
    "Acts",
    "Romans",
    "1 Corinthians",
    "2 Corinthians",
    "Galatians",
    "Ephesians",
    "Philippians",
    "Colossians",
    "1 Thessalonians",
    "2 Thessalonians",
    "1 Timothy",
    "2 Timothy",
    "Titus",
    "Philemon",
    "Hebrews",
    "James",
    "1 Peter",
    "2 Peter",
    "1 John",
    "2 John",
    "3 John",
    "Jude",
    "Revelation",
];

/// Nettoie les balises Strong (`<S>...</S>`), balises HTML résiduelles et espaces insécables.
pub fn clean_verse_text(raw: &str) -> String {
    static RE_STRONG: OnceLock<Regex> = OnceLock::new();
    static RE_TAGS: OnceLock<Regex> = OnceLock::new();
    static RE_SPACES: OnceLock<Regex> = OnceLock::new();

    let re_strong = RE_STRONG.get_or_init(|| Regex::new(r"<S>[^<]*</S>").unwrap());
    let re_tags = RE_TAGS.get_or_init(|| Regex::new(r"<[^>]+>").unwrap());
    let re_spaces = RE_SPACES.get_or_init(|| Regex::new(r"\s+").unwrap());

    let s = re_strong.replace_all(raw, "");
    let s = re_tags.replace_all(&s, " ");
    let s = s.replace('\u{00a0}', " ");
    let s = re_spaces.replace_all(&s, " ");
    s.trim().to_string()
}

pub fn build_http_client(timeout_secs: u64) -> Result<reqwest::Client> {
    reqwest::Client::builder()
        .timeout(Duration::from_secs(timeout_secs))
        .user_agent("BibleLocale/0.1 (Desktop Rust offline reader)")
        .build()
        .context("Impossible de créer le client HTTP")
}

/// Convertit le format plat de `bolls.life` (`[{book, chapter, verse, text}]`) en `GetBibleTranslation`.
pub fn parse_bolls_json(
    bytes: &[u8],
    name: &str,
    description: &str,
    lang: &str,
    direction: &str,
) -> Result<GetBibleTranslation> {
    let rows: Vec<BollsVerse> =
        serde_json::from_slice(bytes).context("JSON bolls.life invalide")?;

    let mut grouped: BTreeMap<u32, BTreeMap<u32, Vec<GetBibleVerse>>> = BTreeMap::new();
    for r in rows {
        if !(1..=66).contains(&r.book) || r.chapter == 0 || r.verse == 0 {
            continue;
        }
        let text = clean_verse_text(&r.text);
        if text.is_empty() {
            continue;
        }
        grouped
            .entry(r.book)
            .or_default()
            .entry(r.chapter)
            .or_default()
            .push(GetBibleVerse {
                verse: r.verse,
                text,
            });
    }

    if grouped.is_empty() {
        return Err(anyhow!("Aucun verset valide trouvé dans le flux bolls.life"));
    }

    let use_fr = lang.eq_ignore_ascii_case("fr");
    let books = grouped
        .into_iter()
        .map(|(nr, ch_map)| {
            let book_name = if use_fr {
                BOOKS_FR[(nr - 1) as usize]
            } else {
                BOOKS_EN[(nr - 1) as usize]
            }
            .to_string();
            let chapters = ch_map
                .into_iter()
                .map(|(ch_nr, mut verses)| {
                    verses.sort_by_key(|v| v.verse);
                    GetBibleChapter {
                        chapter: ch_nr,
                        verses,
                    }
                })
                .collect();
            GetBibleBook {
                nr,
                name: book_name,
                chapters,
            }
        })
        .collect();

    Ok(GetBibleTranslation {
        translation: name.to_string(),
        description: description.to_string(),
        lang: lang.to_string(),
        direction: direction.to_string(),
        books,
    })
}

/// Convertit le format `scrollmapper/bible_databases` en `GetBibleTranslation`.
pub fn parse_scrollmapper_json(
    bytes: &[u8],
    name: &str,
    description: &str,
    lang: &str,
    direction: &str,
) -> Result<GetBibleTranslation> {
    let parsed: ScrollMapperBible =
        serde_json::from_slice(bytes).context("JSON scrollmapper invalide")?;

    let use_fr = lang.eq_ignore_ascii_case("fr");
    let books: Vec<GetBibleBook> = parsed
        .books
        .into_iter()
        .take(66)
        .enumerate()
        .map(|(idx, b)| {
            let nr = (idx + 1) as u32;
            let book_name = if use_fr {
                BOOKS_FR[idx].to_string()
            } else if !b.name.trim().is_empty() {
                b.name.trim().to_string()
            } else {
                BOOKS_EN[idx].to_string()
            };
            let chapters = b
                .chapters
                .into_iter()
                .map(|c| {
                    let verses = c
                        .verses
                        .into_iter()
                        .map(|v| GetBibleVerse {
                            verse: v.verse,
                            text: clean_verse_text(&v.text),
                        })
                        .filter(|v| !v.text.is_empty())
                        .collect();
                    GetBibleChapter {
                        chapter: c.chapter,
                        verses,
                    }
                })
                .collect();
            GetBibleBook {
                nr,
                name: book_name,
                chapters,
            }
        })
        .collect();

    if books.is_empty() {
        return Err(anyhow!("Aucun livre trouvé dans le JSON scrollmapper"));
    }

    let final_name = if name.trim().is_empty() {
        parsed.translation
    } else {
        name.to_string()
    };

    Ok(GetBibleTranslation {
        translation: final_name,
        description: description.to_string(),
        lang: lang.to_string(),
        direction: direction.to_string(),
        books,
    })
}

/// Importe un JSON déjà chargé au format getbible.net v2 dans SQLite + FTS5.
pub fn import_getbible_json(
    db: &Database,
    version_id: &str,
    short_name: &str,
    sort_order: i32,
    data: &GetBibleTranslation,
) -> Result<(usize, usize)> {
    import_getbible_json_with_progress(db, version_id, short_name, sort_order, data, None)
}

/// Importe un JSON dans SQLite + FTS5 en publiant la progression livre par livre (72 % → 98 %).
pub fn import_getbible_json_with_progress(
    db: &Database,
    version_id: &str,
    short_name: &str,
    sort_order: i32,
    data: &GetBibleTranslation,
    progress: Option<SharedVersionInstallState>,
) -> Result<(usize, usize)> {
    let books_total = data.books.len() as u32;
    update_install_progress(&progress, |p| {
        p.stage = "indexing".to_string();
        p.books_done = 0;
        p.books_total = books_total;
        p.percent = p.percent.max(72);
    });

    let mut conn = db.conn()?;
    let tx = conn.transaction()?;

    tx.execute(
        "DELETE FROM verses_fts WHERE version_id = ?1",
        [version_id],
    )?;
    tx.execute("DELETE FROM verses WHERE version_id = ?1", [version_id])?;
    tx.execute("DELETE FROM books WHERE version_id = ?1", [version_id])?;

    let lang = if data.lang.trim().is_empty() {
        "fr"
    } else {
        data.lang.trim()
    };
    let direction = if data.direction.trim().eq_ignore_ascii_case("RTL") {
        "RTL"
    } else {
        "LTR"
    };

    tx.execute(
        "INSERT INTO versions (id, name, short_name, description, language, direction, sort_order)
         VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)
         ON CONFLICT(id) DO UPDATE SET
           name = excluded.name,
           short_name = excluded.short_name,
           description = excluded.description,
           language = excluded.language,
           direction = excluded.direction,
           sort_order = excluded.sort_order",
        params![
            version_id,
            data.translation.trim(),
            short_name,
            data.description.trim(),
            lang,
            direction,
            sort_order
        ],
    )?;

    let mut book_count = 0usize;
    let mut verse_count = 0usize;

    {
        let mut book_stmt = tx.prepare(
            "INSERT INTO books (version_id, book_nr, name, testament, chapter_count)
             VALUES (?1, ?2, ?3, ?4, ?5)",
        )?;
        let mut verse_stmt = tx.prepare(
            "INSERT INTO verses (version_id, book_nr, chapter, verse, text)
             VALUES (?1, ?2, ?3, ?4, ?5)",
        )?;
        let mut fts_stmt = tx.prepare(
            "INSERT INTO verses_fts (version_id, book_nr, chapter, verse, text)
             VALUES (?1, ?2, ?3, ?4, ?5)",
        )?;

        for book in &data.books {
            let testament = if book.nr <= 39 { "AT" } else { "NT" };
            let chapter_count = book.chapters.len() as u32;
            book_stmt.execute(params![
                version_id,
                book.nr,
                book.name.trim(),
                testament,
                chapter_count
            ])?;
            book_count += 1;

            for ch in &book.chapters {
                for v in &ch.verses {
                    let clean_text = clean_verse_text(&v.text);
                    verse_stmt.execute(params![
                        version_id,
                        book.nr,
                        ch.chapter,
                        v.verse,
                        clean_text
                    ])?;
                    fts_stmt.execute(params![
                        version_id,
                        book.nr,
                        ch.chapter,
                        v.verse,
                        clean_text
                    ])?;
                    verse_count += 1;
                }
            }
            let done_now = book_count as u32;
            let pct = (72 + (done_now as u64 * 26 / books_total.max(1) as u64)).min(98) as u8;
            update_install_progress(&progress, |p| {
                p.books_done = done_now;
                p.books_total = books_total;
                p.percent = pct;
            });
        }
    }

    tx.commit()?;
    Ok((book_count, verse_count))
}

async fn get_bytes_with_retry_progress(
    client: &reqwest::Client,
    url: &str,
    attempts: usize,
    progress: &Option<SharedVersionInstallState>,
) -> Result<Vec<u8>> {
    let mut last_err = None;
    for i in 0..attempts {
        match client.get(url).send().await {
            Ok(resp) => {
                if !resp.status().is_success() {
                    return Err(anyhow!("HTTP {} sur {}", resp.status(), url));
                }
                let total = resp.content_length().unwrap_or(0);
                update_install_progress(progress, |p| {
                    p.stage = "downloading".to_string();
                    p.bytes_downloaded = 0;
                    p.total_bytes = total;
                    p.percent = p.percent.max(5);
                });
                let mut buf = if total > 0 && total <= 64 * 1024 * 1024 {
                    Vec::with_capacity(total as usize)
                } else {
                    Vec::new()
                };
                let mut stream = resp.bytes_stream();
                let mut last_reported: u64 = 0;
                let mut failed_stream = None;
                while let Some(chunk_res) = stream.next().await {
                    match chunk_res {
                        Ok(chunk) => {
                            buf.extend_from_slice(&chunk);
                            let downloaded = buf.len() as u64;
                            if downloaded.saturating_sub(last_reported) >= 32 * 1024
                                || (total > 0 && downloaded >= total)
                            {
                                last_reported = downloaded;
                                let pct = if total > 0 {
                                    5 + ((downloaded.saturating_mul(60)) / total).min(60) as u8
                                } else {
                                    let curve = 1.0 - (-(downloaded as f64) / 2_800_000.0).exp();
                                    (5.0 + (59.0 * curve)).min(64.0) as u8
                                };
                                update_install_progress(progress, |p| {
                                    p.bytes_downloaded = downloaded;
                                    p.total_bytes = total;
                                    p.percent = p.percent.max(pct);
                                });
                            }
                        }
                        Err(e) => {
                            failed_stream = Some(anyhow!("Lecture interrompue {} : {}", url, e));
                            break;
                        }
                    }
                }
                if let Some(err) = failed_stream {
                    last_err = Some(err);
                } else {
                    let final_len = buf.len() as u64;
                    update_install_progress(progress, |p| {
                        p.bytes_downloaded = final_len;
                        if p.total_bytes == 0 {
                            p.total_bytes = final_len;
                        }
                        p.percent = p.percent.max(65);
                    });
                    return Ok(buf);
                }
            }
            Err(e) => {
                last_err = Some(anyhow!("Connexion échouée {} : {}", url, e));
            }
        }
        if i + 1 < attempts {
            tokio::time::sleep(Duration::from_millis(900 * (i as u64 + 1))).await;
        }
    }
    Err(last_err.unwrap_or_else(|| anyhow!("Échec téléchargement {}", url)))
}

async fn get_bytes_with_retry(
    client: &reqwest::Client,
    url: &str,
    attempts: usize,
) -> Result<Vec<u8>> {
    get_bytes_with_retry_progress(client, url, attempts, &None).await
}

/// Télécharge et importe une traduction au format getbible.net v2 (avec 3 tentatives).
pub async fn import_getbible_version(
    db: &Database,
    version_id: &str,
    short_name: &str,
    url: &str,
    sort_order: i32,
) -> Result<(usize, usize)> {
    let client = build_http_client(180)?;
    let bytes = get_bytes_with_retry(&client, url, 3)
        .await
        .with_context(|| format!("Échec téléchargement {}", url))?;
    let parsed: GetBibleTranslation =
        serde_json::from_slice(&bytes).with_context(|| format!("JSON invalide pour {}", url))?;
    import_getbible_json(db, version_id, short_name, sort_order, &parsed)
}

#[derive(Clone, Copy)]
struct CatalogSpec {
    id: &'static str,
    name: &'static str,
    short_name: &'static str,
    lang_code: &'static str,
    lang_name: &'static str,
    direction: &'static str,
    format: &'static str,
    url: &'static str,
}

const BUILTIN_CATALOG_SPECS: &[CatalogSpec] = &[
    CatalogSpec {
        id: "ls1910",
        name: "Louis Segond (1910)",
        short_name: "LSG 1910",
        lang_code: "fr",
        lang_name: "Français",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/FRLSG.json",
    },
    CatalogSpec {
        id: "darby",
        name: "Bible Darby (1890)",
        short_name: "Darby",
        lang_code: "fr",
        lang_name: "Français",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/FRDBY.json",
    },
    CatalogSpec {
        id: "martin",
        name: "Bible David Martin (1744)",
        short_name: "Martin 1744",
        lang_code: "fr",
        lang_name: "Français",
        direction: "LTR",
        format: "scrollmapper",
        url: "https://raw.githubusercontent.com/scrollmapper/bible_databases/master/formats/json/FreBDM1744.json",
    },
    CatalogSpec {
        id: "kjv",
        name: "King James Version",
        short_name: "KJV",
        lang_code: "en",
        lang_name: "Anglais",
        direction: "LTR",
        format: "scrollmapper",
        url: "https://raw.githubusercontent.com/scrollmapper/bible_databases/master/formats/json/KJV.json",
    },
    CatalogSpec {
        id: "crampon",
        name: "Bible Crampon (1923)",
        short_name: "Crampon",
        lang_code: "fr",
        lang_name: "Français",
        direction: "LTR",
        format: "scrollmapper",
        url: "https://raw.githubusercontent.com/scrollmapper/bible_databases/master/formats/json/FreCrampon.json",
    },
    CatalogSpec {
        id: "web",
        name: "World English Bible",
        short_name: "WEB",
        lang_code: "en",
        lang_name: "Anglais",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/WEB.json",
    },
    CatalogSpec {
        id: "ylt",
        name: "Young's Literal Translation (1898)",
        short_name: "YLT",
        lang_code: "en",
        lang_name: "Anglais",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/YLT.json",
    },
    CatalogSpec {
        id: "valera",
        name: "Reina Valera (1909)",
        short_name: "RV",
        lang_code: "es",
        lang_name: "Espagnol",
        direction: "LTR",
        format: "scrollmapper",
        url: "https://raw.githubusercontent.com/scrollmapper/bible_databases/master/formats/json/SpaRV.json",
    },
    CatalogSpec {
        id: "ara",
        name: "Almeida Revista e Atualizada",
        short_name: "ARA",
        lang_code: "pt",
        lang_name: "Portugais",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/ARA.json",
    },
    CatalogSpec {
        id: "lut",
        name: "Luther (1912)",
        short_name: "Luther",
        lang_code: "de",
        lang_name: "Allemand",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/LUT.json",
    },
    CatalogSpec {
        id: "elb",
        name: "Elberfelder Bibel (1871)",
        short_name: "Elberfelder",
        lang_code: "de",
        lang_name: "Allemand",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/ELB.json",
    },
    CatalogSpec {
        id: "sch",
        name: "Schlachter (1951)",
        short_name: "Schlachter",
        lang_code: "de",
        lang_name: "Allemand",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/SCH.json",
    },
    CatalogSpec {
        id: "dsv",
        name: "Statenvertaling (1619)",
        short_name: "Statenvertaling",
        lang_code: "nl",
        lang_name: "Néerlandais",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/DSV.json",
    },
    CatalogSpec {
        id: "synod",
        name: "Synodal Translation (1876)",
        short_name: "Synodal",
        lang_code: "ru",
        lang_name: "Russe",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/SYNOD.json",
    },
    CatalogSpec {
        id: "svd",
        name: "Smith and Van Dyke",
        short_name: "AR-SV",
        lang_code: "ar",
        lang_name: "Arabe",
        direction: "RTL",
        format: "bolls",
        url: "https://bolls.life/static/translations/SVD.json",
    },
    CatalogSpec {
        id: "wlc",
        name: "Westminster Leningrad Codex",
        short_name: "HEB",
        lang_code: "he",
        lang_name: "Hébreu",
        direction: "RTL",
        format: "bolls",
        url: "https://bolls.life/static/translations/WLC.json",
    },
    CatalogSpec {
        id: "lxx",
        name: "Septuagint (LXX)",
        short_name: "LXX",
        lang_code: "el",
        lang_name: "Grec",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/LXX.json",
    },
    CatalogSpec {
        id: "suv",
        name: "Swahili Union Version",
        short_name: "Swahili",
        lang_code: "sw",
        lang_name: "Swahili",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/SUV.json",
    },
    CatalogSpec {
        id: "cuv",
        name: "Chinese Union (Traditional)",
        short_name: "CUV",
        lang_code: "zh",
        lang_name: "Chinois",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/CUV.json",
    },
    CatalogSpec {
        id: "krv",
        name: "Korean Revised Version (개역한글)",
        short_name: "KRV",
        lang_code: "ko",
        lang_name: "Coréen",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/KRV.json",
    },
    CatalogSpec {
        id: "vulg",
        name: "Vulgata Clementina",
        short_name: "Vulgate",
        lang_code: "la",
        lang_name: "Latin",
        direction: "LTR",
        format: "bolls",
        url: "https://bolls.life/static/translations/VULG.json",
    },
];

pub fn builtin_catalog(db: &Database) -> Result<Vec<CatalogVersion>> {
    let installed: HashSet<String> = db.get_versions()?.into_iter().map(|v| v.id).collect();
    Ok(BUILTIN_CATALOG_SPECS
        .iter()
        .map(|s| CatalogVersion {
            id: s.id.to_string(),
            name: s.name.to_string(),
            short_name: s.short_name.to_string(),
            language_code: s.lang_code.to_string(),
            language_name: s.lang_name.to_string(),
            direction: s.direction.to_string(),
            url: s.url.to_string(),
            installed: installed.contains(s.id),
        })
        .collect())
}

fn infer_lang_code_and_name(raw_language: &str) -> (&'static str, String) {
    let l = raw_language.to_lowercase();
    if l.contains("french") || l.contains("français") {
        ("fr", "Français".to_string())
    } else if l.contains("english") {
        ("en", "Anglais".to_string())
    } else if l.contains("spanish") || l.contains("español") {
        ("es", "Espagnol".to_string())
    } else if l.contains("portug") {
        ("pt", "Portugais".to_string())
    } else if l.contains("german") || l.contains("deutsch") {
        ("de", "Allemand".to_string())
    } else if l.contains("italian") || l.contains("latin") {
        ("it", raw_language.trim().to_string())
    } else if l.contains("dutch") || l.contains("nederlands") {
        ("nl", "Néerlandais".to_string())
    } else if l.contains("russian") || l.contains("русский") {
        ("ru", "Russe".to_string())
    } else if l.contains("arabic") || l.contains("العربية") {
        ("ar", "Arabe".to_string())
    } else if l.contains("hebrew") || l.contains("עברית") {
        ("he", "Hébreu".to_string())
    } else if l.contains("greek") || l.contains("ελληνικά") {
        ("el", "Grec".to_string())
    } else if l.contains("swahili") {
        ("sw", "Swahili".to_string())
    } else if l.contains("chinese") || l.contains("中文") {
        ("zh", "Chinois".to_string())
    } else if l.contains("korean") || l.contains("한국어") {
        ("ko", "Coréen".to_string())
    } else {
        ("other", raw_language.trim().to_string())
    }
}

/// Charge l'intégralité du catalogue gratuit depuis `bolls.life/static/bolls/app/views/languages.json`.
pub async fn fetch_full_getbible_catalog(db: &Database) -> Result<Vec<CatalogVersion>> {
    let url = "https://bolls.life/static/bolls/app/views/languages.json";
    let client = build_http_client(45)?;
    let bytes = get_bytes_with_retry(&client, url, 3)
        .await
        .context("Impossible de récupérer le catalogue bolls.life")?;
    let langs: Vec<BollsLanguageEntry> =
        serde_json::from_slice(&bytes).context("Catalogue JSON bolls.life invalide")?;

    let installed: HashSet<String> = db.get_versions()?.into_iter().map(|v| v.id).collect();
    let mut seen_ids: HashSet<String> = HashSet::new();
    let mut list: Vec<CatalogVersion> = builtin_catalog(db)?;
    for item in &list {
        seen_ids.insert(item.id.clone());
    }

    // Évite les doublons évidents avec la liste curatée
    let curated_bolls_codes: HashSet<&str> = BUILTIN_CATALOG_SPECS
        .iter()
        .filter(|s| s.format == "bolls")
        .filter_map(|s| s.url.rsplit('/').next()?.strip_suffix(".json"))
        .collect();

    for entry in langs {
        let (code, display_name) = infer_lang_code_and_name(&entry.language);
        for tr in entry.translations {
            let short = tr.short_name.trim();
            if short.is_empty() || curated_bolls_codes.contains(short) {
                continue;
            }
            let id = format!("bolls_{}", short);
            if !seen_ids.insert(id.clone()) {
                continue;
            }
            let is_rtl = tr
                .dir
                .as_deref()
                .map(|d| d.eq_ignore_ascii_case("rtl"))
                .unwrap_or(false)
                || code == "ar"
                || code == "he";

            list.push(CatalogVersion {
                installed: installed.contains(&id),
                url: format!("https://bolls.life/static/translations/{}.json", short),
                id,
                name: tr.full_name.trim().to_string(),
                short_name: short.to_string(),
                language_code: code.to_string(),
                language_name: display_name.clone(),
                direction: if is_rtl { "RTL" } else { "LTR" }.to_string(),
            });
        }
    }

    list.sort_by(|a, b| {
        a.language_name
            .cmp(&b.language_name)
            .then_with(|| a.name.cmp(&b.name))
    });
    Ok(list)
}

/// Télécharge et installe en local n'importe quelle version gratuite par son identifiant catalogue.
pub async fn install_catalog_version(
    db: &Database,
    id: &str,
    short_name: Option<&str>,
) -> Result<VersionInfo> {
    install_catalog_version_with_progress(db, id, short_name, None).await
}

/// Télécharge et installe une version catalogue en exposant la progression temps réel.
pub async fn install_catalog_version_with_progress(
    db: &Database,
    id: &str,
    short_name: Option<&str>,
    progress: Option<SharedVersionInstallState>,
) -> Result<VersionInfo> {
    let clean_id = id.trim().to_string();
    if clean_id.is_empty()
        || !clean_id
            .chars()
            .all(|c| c.is_ascii_alphanumeric() || c == '_' || c == '-')
    {
        return Err(anyhow!("Identifiant de version invalide : {}", id));
    }

    let label = BUILTIN_CATALOG_SPECS
        .iter()
        .find(|s| s.id == clean_id)
        .map(|s| s.name.to_string())
        .or_else(|| short_name.map(|s| s.trim().to_string()).filter(|s| !s.is_empty()))
        .unwrap_or_else(|| clean_id.clone());

    update_install_progress(&progress, |p| {
        p.active = true;
        p.version_id = clean_id.clone();
        p.label = label.clone();
        p.stage = "downloading".to_string();
        p.bytes_downloaded = 0;
        p.total_bytes = 0;
        p.books_done = 0;
        p.books_total = 0;
        p.percent = 3;
        p.error = None;
    });

    let res: Result<VersionInfo> = async {
        let client = build_http_client(180)?;
        let short_opt = short_name.map(str::trim).filter(|s| !s.is_empty()).map(str::to_string);

        if let Some((idx, spec)) = BUILTIN_CATALOG_SPECS
            .iter()
            .enumerate()
            .find(|(_, s)| s.id == clean_id)
        {
            let bytes = get_bytes_with_retry_progress(&client, spec.url, 3, &progress)
                .await
                .with_context(|| format!("Échec téléchargement {}", spec.url))?;
            update_install_progress(&progress, |p| {
                p.stage = "parsing".to_string();
                p.percent = p.percent.max(68);
            });
            let final_short = short_opt.unwrap_or_else(|| spec.short_name.to_string());
            let db_bg = db.clone();
            let prog_bg = progress.clone();
            tokio::task::spawn_blocking(move || -> Result<()> {
                let parsed = match spec.format {
                    "bolls" => parse_bolls_json(
                        &bytes,
                        spec.name,
                        &format!("{} (Domaine public / Libre)", spec.name),
                        spec.lang_code,
                        spec.direction,
                    )?,
                    "scrollmapper" => parse_scrollmapper_json(
                        &bytes,
                        spec.name,
                        &format!("{} (Domaine public)", spec.name),
                        spec.lang_code,
                        spec.direction,
                    )?,
                    _ => serde_json::from_slice(&bytes)?,
                };
                import_getbible_json_with_progress(
                    &db_bg,
                    spec.id,
                    &final_short,
                    (idx as i32) + 1,
                    &parsed,
                    prog_bg,
                )?;
                Ok(())
            })
            .await
            .map_err(|e| anyhow!("Erreur interne indexation : {}", e))??;
        } else if let Some(bolls_code) = clean_id.strip_prefix("bolls_") {
            let url = format!("https://bolls.life/static/translations/{}.json", bolls_code);
            let bytes = get_bytes_with_retry_progress(&client, &url, 3, &progress)
                .await
                .with_context(|| format!("Échec téléchargement {}", url))?;
            update_install_progress(&progress, |p| {
                p.stage = "parsing".to_string();
                p.percent = p.percent.max(68);
            });
            let final_short = short_opt.unwrap_or_else(|| bolls_code.to_string());
            let vid = clean_id.clone();
            let db_bg = db.clone();
            let prog_bg = progress.clone();
            tokio::task::spawn_blocking(move || -> Result<()> {
                let parsed =
                    parse_bolls_json(&bytes, &final_short, "Source : bolls.life", "en", "LTR")?;
                import_getbible_json_with_progress(
                    &db_bg, &vid, &final_short, 100, &parsed, prog_bg,
                )?;
                Ok(())
            })
            .await
            .map_err(|e| anyhow!("Erreur interne indexation : {}", e))??;
        } else {
            // Fallback : essaye bolls.life puis api.getbible.net
            let bolls_url = format!("https://bolls.life/static/translations/{}.json", clean_id);
            let final_short = short_opt.unwrap_or_else(|| clean_id.clone());
            if let Ok(bytes) = get_bytes_with_retry_progress(&client, &bolls_url, 2, &progress).await
            {
                update_install_progress(&progress, |p| {
                    p.stage = "parsing".to_string();
                    p.percent = p.percent.max(68);
                });
                let vid = clean_id.clone();
                let db_bg = db.clone();
                let prog_bg = progress.clone();
                tokio::task::spawn_blocking(move || -> Result<()> {
                    let parsed =
                        parse_bolls_json(&bytes, &final_short, "Source : bolls.life", "en", "LTR")?;
                    import_getbible_json_with_progress(
                        &db_bg, &vid, &final_short, 100, &parsed, prog_bg,
                    )?;
                    Ok(())
                })
                .await
                .map_err(|e| anyhow!("Erreur interne indexation : {}", e))??;
            } else {
                let gb_url = format!("https://api.getbible.net/v2/{}.json", clean_id);
                let bytes = get_bytes_with_retry_progress(&client, &gb_url, 3, &progress)
                    .await
                    .with_context(|| format!("Échec téléchargement {}", gb_url))?;
                update_install_progress(&progress, |p| {
                    p.stage = "parsing".to_string();
                    p.percent = p.percent.max(68);
                });
                let vid = clean_id.clone();
                let db_bg = db.clone();
                let prog_bg = progress.clone();
                tokio::task::spawn_blocking(move || -> Result<()> {
                    let parsed: GetBibleTranslation = serde_json::from_slice(&bytes)
                        .with_context(|| format!("JSON invalide pour {}", gb_url))?;
                    import_getbible_json_with_progress(
                        &db_bg, &vid, &final_short, 100, &parsed, prog_bg,
                    )?;
                    Ok(())
                })
                .await
                .map_err(|e| anyhow!("Erreur interne indexation : {}", e))??;
            }
        }

        db.get_versions()?
            .into_iter()
            .find(|v| v.id == clean_id)
            .ok_or_else(|| anyhow!("Version installée introuvable : {}", clean_id))
    }
    .await;

    match &res {
        Ok(_) => {
            update_install_progress(&progress, |p| {
                p.active = false;
                p.stage = "done".to_string();
                p.percent = 100;
                p.error = None;
            });
        }
        Err(err) => {
            let msg = err.to_string();
            update_install_progress(&progress, |p| {
                p.active = false;
                p.stage = "error".to_string();
                p.error = Some(msg);
            });
        }
    }

    res
}

/// Synchronise le manifeste audio complet (1 189 MP3 Louis Segond 1910) depuis Internet Archive.
pub async fn sync_archive_audio_manifest(db: &Database) -> Result<usize> {
    let url = "https://archive.org/metadata/french_audiobible/files";
    let client = build_http_client(180)?;
    let bytes = get_bytes_with_retry(&client, url, 3)
        .await
        .context("Impossible de contacter Internet Archive (metadata)")?;
    let parsed: ArchiveFilesResponse =
        serde_json::from_slice(&bytes).context("Manifeste Archive.org JSON invalide")?;

    let re = Regex::new(r"^(\d{2})_(.+)_(\d+)\.mp3$")?;
    let audio_dir = db.data_dir.join("audio");

    let mut conn = db.conn()?;
    let tx = conn.transaction()?;
    let mut inserted = 0usize;

    {
        let mut stmt = tx.prepare(
            "INSERT INTO audio_tracks (book_nr, chapter, filename, remote_url, downloaded, size_bytes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6)
             ON CONFLICT(book_nr, chapter) DO UPDATE SET
               filename = excluded.filename,
               remote_url = excluded.remote_url,
               downloaded = CASE WHEN excluded.downloaded = 1 THEN 1 ELSE audio_tracks.downloaded END,
               size_bytes = CASE WHEN excluded.downloaded = 1 THEN excluded.size_bytes ELSE audio_tracks.size_bytes END",
        )?;

        for entry in parsed.result {
            if !entry.name.to_lowercase().ends_with(".mp3") {
                continue;
            }
            if let Some(caps) = re.captures(&entry.name) {
                let book_nr: u32 = caps[1].parse()?;
                let chapter: u32 = caps[3].parse()?;
                let filename = entry.name;
                let remote_url = format!(
                    "https://archive.org/download/french_audiobible/{}",
                    filename
                );
                let local_path = audio_dir.join(&filename);
                let (dl, sz) = if local_path.is_file() {
                    let len = std::fs::metadata(&local_path)
                        .map(|m| m.len())
                        .unwrap_or(0);
                    if len > 10_240 {
                        (1i64, len as i64)
                    } else {
                        (0, 0)
                    }
                } else {
                    (0, 0)
                };

                stmt.execute(params![book_nr, chapter, filename, remote_url, dl, sz])?;
                inserted += 1;
            }
        }
    }

    tx.commit()?;
    Ok(inserted)
}

/// Convertit un slug de dossier français (ex: `1-corinthiens`, `cantiques-des-cantiques`, `nahum`)
/// en numéro canonique de livre 1..=66.
pub fn slug_to_book_nr(slug: &str) -> Option<u32> {
    let norm = slug
        .trim()
        .to_lowercase()
        .replace(['é', 'è', 'ê', 'ë'], "e")
        .replace(['à', 'â', 'ä'], "a")
        .replace(['î', 'ï'], "i")
        .replace(['ô', 'ö'], "o")
        .replace(['ù', 'û', 'ü'], "u")
        .replace('ç', "c")
        .replace(['_', ' '], "-");

    match norm.as_str() {
        "genese" => Some(1),
        "exode" => Some(2),
        "levitique" => Some(3),
        "nombres" => Some(4),
        "deuteronome" => Some(5),
        "josue" => Some(6),
        "juges" => Some(7),
        "ruth" => Some(8),
        "1-samuel" | "1samuel" => Some(9),
        "2-samuel" | "2samuel" => Some(10),
        "1-rois" | "1rois" => Some(11),
        "2-rois" | "2rois" => Some(12),
        "1-chroniques" | "1chroniques" => Some(13),
        "2-chroniques" | "2chroniques" => Some(14),
        "esdras" => Some(15),
        "nehemie" => Some(16),
        "esther" => Some(17),
        "job" => Some(18),
        "psaumes" | "psaume" => Some(19),
        "proverbes" => Some(20),
        "ecclesiaste" => Some(21),
        "cantique-des-cantiques" | "cantiques-des-cantiques" | "cantique" => Some(22),
        "esaie" => Some(23),
        "jeremie" => Some(24),
        "lamentations" => Some(25),
        "ezechiel" => Some(26),
        "daniel" => Some(27),
        "osee" => Some(28),
        "joel" => Some(29),
        "amos" => Some(30),
        "abdias" => Some(31),
        "jonas" => Some(32),
        "michee" => Some(33),
        "nahum" => Some(34),
        "habakuk" | "habacuc" => Some(35),
        "sophonie" => Some(36),
        "agee" | "aggee" => Some(37),
        "zacharie" => Some(38),
        "malachie" => Some(39),
        "matthieu" => Some(40),
        "marc" => Some(41),
        "luc" => Some(42),
        "jean" => Some(43),
        "actes" => Some(44),
        "romains" => Some(45),
        "1-corinthiens" | "1corinthiens" => Some(46),
        "2-corinthiens" | "2corinthiens" => Some(47),
        "galates" => Some(48),
        "ephesiens" => Some(49),
        "philippiens" => Some(50),
        "colossiens" => Some(51),
        "1-thessaloniciens" | "1thessaloniciens" => Some(52),
        "2-thessaloniciens" | "2thessaloniciens" => Some(53),
        "1-timothee" | "1timothee" => Some(54),
        "2-timothee" | "2timothee" => Some(55),
        "tite" => Some(56),
        "philemon" => Some(57),
        "hebreux" => Some(58),
        "jacques" => Some(59),
        "1-pierre" | "1pierre" => Some(60),
        "2-pierre" | "2pierre" => Some(61),
        "1-jean" | "1jean" => Some(62),
        "2-jean" | "2jean" => Some(63),
        "3-jean" | "3jean" => Some(64),
        "jude" => Some(65),
        "apocalypse" => Some(66),
        _ => None,
    }
}

fn collect_mp3_files(dir: &Path, out: &mut Vec<std::path::PathBuf>) -> Result<()> {
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        let path = entry.path();
        if path.is_dir() {
            collect_mp3_files(&path, out)?;
        } else if path.is_file()
            && path
                .extension()
                .and_then(|s| s.to_str())
                .map(|e| e.eq_ignore_ascii_case("mp3"))
                .unwrap_or(false)
        {
            out.push(path);
        }
    }
    Ok(())
}

/// Importe récursivement des fichiers MP3 déjà présents dans un dossier local.
/// Utilise des liens physiques (`hard_link`) pour consommer 0 octet supplémentaire sur la même partition
/// (avec repli sur `copy` si partition différente).
/// Formats reconnus :
/// - `<slug-livre>/*_01.mp3` (ex: `bible-audio-ancien-testament/nahum/34O_01.mp3`, `1-corinthiens/1-corinthiens_06.mp3`)
/// - `01_Genese_001.mp3`, `43_Jean_001.mp3`, `43_001.mp3`, `43-1.mp3`
pub fn import_local_mp3_folder(db: &Database, folder: &Path) -> Result<usize> {
    if !folder.is_dir() {
        return Err(anyhow!("Dossier introuvable : {:?}", folder));
    }
    let re_trailing_ch = Regex::new(r"[_-](\d+)\.mp3$")?;
    let re_full = Regex::new(r"^(\d{2})_.*_(\d+)\.mp3$")?;
    let re_short = Regex::new(r"^(\d{1,2})[_-](\d{1,3})\.mp3$")?;

    let audio_dir = db.data_dir.join("audio");
    std::fs::create_dir_all(&audio_dir)?;

    let mut mp3_files = Vec::new();
    collect_mp3_files(folder, &mut mp3_files)?;
    mp3_files.sort();

    let mut conn = db.conn()?;
    let tx = conn.transaction()?;
    let mut imported = 0usize;

    {
        let mut find_target = tx.prepare(
            "SELECT filename FROM audio_tracks WHERE book_nr = ?1 AND chapter = ?2",
        )?;
        let mut upsert = tx.prepare(
            "INSERT INTO audio_tracks (book_nr, chapter, filename, remote_url, downloaded, size_bytes)
             VALUES (?1, ?2, ?3, ?4, 1, ?5)
             ON CONFLICT(book_nr, chapter) DO UPDATE SET downloaded = 1, size_bytes = excluded.size_bytes",
        )?;

        for path in mp3_files {
            let Some(fname) = path.file_name().and_then(|s| s.to_str()) else {
                continue;
            };
            let fname_lower = fname.to_lowercase();

            // 1) Priorité : dossier parent = slug de livre français (gère aussi `nahum/34O_01.mp3`)
            let from_parent = path
                .parent()
                .and_then(|p| p.file_name())
                .and_then(|s| s.to_str())
                .and_then(slug_to_book_nr)
                .and_then(|book_nr| {
                    let ch: u32 = re_trailing_ch.captures(&fname_lower)?[1].parse().ok()?;
                    Some((book_nr, ch))
                });

            let parsed = from_parent.or_else(|| {
                re_full
                    .captures(fname)
                    .or_else(|| re_short.captures(fname))
                    .and_then(|c| {
                        let b: u32 = c[1].parse().ok()?;
                        let ch: u32 = c[2].parse().ok()?;
                        Some((b, ch))
                    })
            });

            let Some((book_nr, chapter)) = parsed else {
                continue;
            };
            if !(1..=66).contains(&book_nr) || chapter == 0 {
                continue;
            }

            let target_name: Option<String> = find_target
                .query_row(params![book_nr, chapter], |r| r.get(0))
                .ok();
            let dest_name = target_name.unwrap_or_else(|| fname.to_string());
            let dest = audio_dir.join(&dest_name);

            let size = std::fs::metadata(&path)?.len();
            if size < 10_240 {
                continue;
            }

            if path != dest {
                if dest.exists() {
                    let _ = std::fs::remove_file(&dest);
                }
                if std::fs::hard_link(&path, &dest).is_err() {
                    std::fs::copy(&path, &dest)?;
                }
            }

            upsert.execute(params![
                book_nr,
                chapter,
                dest_name,
                format!("https://archive.org/download/french_audiobible/{}", dest_name),
                size as i64
            ])?;
            imported += 1;
        }
    }

    tx.commit()?;
    Ok(imported)
}

/// Convertit un code livre OSIS (ex: `Gen`, `Ps`, `1Cor`, `Rev`) en numéro canonique 1..=66.
pub fn osis_to_book_nr(code: &str) -> Option<u32> {
    match code {
        "Gen" => Some(1),
        "Exod" => Some(2),
        "Lev" => Some(3),
        "Num" => Some(4),
        "Deut" => Some(5),
        "Josh" => Some(6),
        "Judg" => Some(7),
        "Ruth" => Some(8),
        "1Sam" => Some(9),
        "2Sam" => Some(10),
        "1Kgs" => Some(11),
        "2Kgs" => Some(12),
        "1Chr" => Some(13),
        "2Chr" => Some(14),
        "Ezra" => Some(15),
        "Neh" => Some(16),
        "Esth" => Some(17),
        "Job" => Some(18),
        "Ps" => Some(19),
        "Prov" => Some(20),
        "Eccl" => Some(21),
        "Song" => Some(22),
        "Isa" => Some(23),
        "Jer" => Some(24),
        "Lam" => Some(25),
        "Ezek" => Some(26),
        "Dan" => Some(27),
        "Hos" => Some(28),
        "Joel" => Some(29),
        "Amos" => Some(30),
        "Obad" => Some(31),
        "Jonah" => Some(32),
        "Mic" => Some(33),
        "Nah" => Some(34),
        "Hab" => Some(35),
        "Zeph" => Some(36),
        "Hag" => Some(37),
        "Zech" => Some(38),
        "Mal" => Some(39),
        "Matt" => Some(40),
        "Mark" => Some(41),
        "Luke" => Some(42),
        "John" => Some(43),
        "Acts" => Some(44),
        "Rom" => Some(45),
        "1Cor" => Some(46),
        "2Cor" => Some(47),
        "Gal" => Some(48),
        "Eph" => Some(49),
        "Phil" => Some(50),
        "Col" => Some(51),
        "1Thess" => Some(52),
        "2Thess" => Some(53),
        "1Tim" => Some(54),
        "2Tim" => Some(55),
        "Titus" => Some(56),
        "Phlm" => Some(57),
        "Heb" => Some(58),
        "Jas" => Some(59),
        "1Pet" => Some(60),
        "2Pet" => Some(61),
        "1John" => Some(62),
        "2John" => Some(63),
        "3John" => Some(64),
        "Jude" => Some(65),
        "Rev" => Some(66),
        _ => None,
    }
}

fn parse_osis_ref(raw: &str) -> Option<(u32, u32, u32)> {
    let mut parts = raw.trim().split('.');
    let book = osis_to_book_nr(parts.next()?)?;
    let chapter: u32 = parts.next()?.parse().ok()?;
    let verse: u32 = parts.next()?.parse().ok()?;
    Some((book, chapter, verse))
}

/// Importe le fichier TSV OpenBible.info `cross_references.txt` dans SQLite.
/// Ignore la ligne d'en-tête et les références à vote négatif ou nul.
pub fn import_cross_references_tsv(db: &Database, tsv: &str) -> Result<usize> {
    let mut conn = db.conn()?;
    let tx = conn.transaction()?;
    tx.execute("DELETE FROM cross_references", [])?;

    let mut inserted = 0usize;
    {
        let mut stmt = tx.prepare(
            "INSERT INTO cross_references
                (from_book, from_chapter, from_verse, to_book, to_chapter, to_verse_start, to_verse_end, votes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)",
        )?;

        for line in tsv.lines() {
            let line = line.trim();
            if line.is_empty() || line.starts_with("From Verse") || line.starts_with('#') {
                continue;
            }
            let mut cols = line.split('\t');
            let Some(from_s) = cols.next() else { continue };
            let Some(to_s) = cols.next() else { continue };
            let Some(votes_s) = cols.next() else { continue };

            let Ok(votes) = votes_s.trim().parse::<i32>() else {
                continue;
            };
            if votes < 1 {
                continue;
            }

            let Some((fb, fc, fv)) = parse_osis_ref(from_s) else {
                continue;
            };

            let (tb, tc, tvs, tve) = if let Some((start_s, end_s)) = to_s.split_once('-') {
                let Some((b1, c1, v1)) = parse_osis_ref(start_s) else {
                    continue;
                };
                if let Some((b2, c2, v2)) = parse_osis_ref(end_s) {
                    if b1 == b2 && c1 == c2 && v2 >= v1 {
                        (b1, c1, v1, v2)
                    } else {
                        (b1, c1, v1, v1)
                    }
                } else {
                    (b1, c1, v1, v1)
                }
            } else {
                let Some((b1, c1, v1)) = parse_osis_ref(to_s) else {
                    continue;
                };
                (b1, c1, v1, v1)
            };

            stmt.execute(params![fb, fc, fv, tb, tc, tvs, tve, votes])?;
            inserted += 1;
        }
    }

    tx.commit()?;
    Ok(inserted)
}

/// Télécharge et importe les références croisées OpenBible.info (CC-BY).
pub async fn download_and_import_cross_references(db: &Database) -> Result<usize> {
    let url = "https://raw.githubusercontent.com/scrollmapper/bible_databases/master/sources/extras/cross_references.txt";
    let client = build_http_client(180)?;
    let bytes = get_bytes_with_retry(&client, url, 3)
        .await
        .with_context(|| format!("Échec téléchargement {}", url))?;
    let tsv =
        String::from_utf8(bytes).context("Encodage UTF-8 invalide pour cross_references.txt")?;
    import_cross_references_tsv(db, &tsv)
}
