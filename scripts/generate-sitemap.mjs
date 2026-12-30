import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const outPath = path.join(rootDir, "public", "sitemap.xml");

const BASE_URL = "https://selabible.online";
const TODAY = new Date().toISOString().slice(0, 10);
const VERSIONS = ["ls1910", "kjv"];

const POPULAR_CHAPTERS = [
  [19, 23], // Psaume 23
  [19, 91], // Psaume 91
  [19, 121], // Psaume 121
  [20, 3], // Proverbes 3
  [23, 53], // Ésaïe 53
  [40, 5], // Matthieu 5
  [40, 6], // Matthieu 6
  [43, 3], // Jean 3
  [43, 14], // Jean 14
  [45, 8], // Romains 8
  [46, 13], // 1 Corinthiens 13
  [49, 6], // Éphésiens 6
  [50, 4], // Philippiens 4
  [58, 11], // Hébreux 11
  [66, 21], // Apocalypse 21
];

function escapeXml(value) {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&apos;");
}

const seen = new Set();
const entries = [];

function addUrl(loc, changefreq, priority) {
  if (seen.has(loc)) return;
  seen.add(loc);
  entries.push({ loc, changefreq, priority });
}

addUrl(`${BASE_URL}/`, "daily", "1.0");
addUrl(`${BASE_URL}/read`, "daily", "0.95");
addUrl(`${BASE_URL}/download`, "weekly", "0.95");

for (const version of VERSIONS) {
  for (const [book, chapter] of POPULAR_CHAPTERS) {
    addUrl(`${BASE_URL}/?v=${version}&b=${book}&c=${chapter}`, "monthly", "0.9");
  }
}

for (const version of VERSIONS) {
  for (let book = 1; book <= 66; book += 1) {
    addUrl(`${BASE_URL}/?v=${version}&b=${book}&c=1`, "monthly", "0.8");
  }
}

const xml = [
  '<?xml version="1.0" encoding="UTF-8"?>',
  '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
  ...entries.map(
    ({ loc, changefreq, priority }) =>
      `  <url>\n    <loc>${escapeXml(loc)}</loc>\n    <lastmod>${TODAY}</lastmod>\n    <changefreq>${changefreq}</changefreq>\n    <priority>${priority}</priority>\n  </url>`,
  ),
  "</urlset>",
  "",
].join("\n");

fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, xml, "utf8");
console.log(`Generated ${outPath} with ${entries.length} URLs.`);
