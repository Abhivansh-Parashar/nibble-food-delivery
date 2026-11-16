import fs from "node:fs/promises";
import path from "node:path";

const OUT_DIR = path.resolve("frontend/public/food");
const API = "https://commons.wikimedia.org/w/api.php";
const USER_AGENT = "NibbleDemo/1.0 (local student project; image credits collected)";

// Indian and bakery dishes that do not have a reliable Unsplash photo. The rest of
// the menu uses curated Unsplash photos (see frontend/src/dishImages.js).
const dishes = {
  lassi: ["lassi", "sweet lassi"],
  chaat: ["pani puri", "chaat"],
  "gulab-jamun": ["gulab jamun", "gulab jamun sweet"],
  jalebi: ["jalebi", "jalebi sweet"],
  ladoo: ["laddu", "motichoor laddu"],
  barfi: ["barfi", "kaju katli"],
  halwa: ["gajar halwa", "halwa"],
  rasmalai: ["rasmalai", "rasgulla"],
  rice: ["jeera rice", "steamed rice"],
  thali: ["indian thali", "thali meal"],
  kulcha: ["amritsari kulcha", "kulcha"],
  papad: ["papad", "papadum"],
  pakora: ["pakora", "onion pakora"],
  "curd-rice": ["curd rice", "thayir sadam"],
  "lemon-rice": ["lemon rice", "chitranna"],
  buttermilk: ["chaas", "buttermilk drink"],
  "chicken-tikka": ["chicken tikka", "tandoori chicken"],
  "garlic-bread": ["garlic bread", "cheese garlic bread"],
  "spring-roll": ["spring roll", "vegetable spring roll"],
  biryani: ["chicken biryani", "biryani"]
};

async function search(query) {
  const url = `${API}?action=query&generator=search&gsrnamespace=6&gsrsearch=${encodeURIComponent(query)}&gsrlimit=8&prop=imageinfo&iiprop=url|mime|extmetadata&iiurlwidth=700&format=json`;
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT } });
  if (res.status === 429) throw new Error("rate limited");
  if (!res.ok) throw new Error(`search ${query}: ${res.status}`);
  const data = await res.json();
  const pages = Object.values(data.query?.pages ?? {}).sort((a, b) => (a.index ?? 99) - (b.index ?? 99));
  for (const page of pages) {
    const info = page.imageinfo?.[0];
    if (!info || info.mime !== "image/jpeg" || !info.thumburl) continue;
    return {
      title: page.title,
      url: info.thumburl,
      descriptionUrl: info.descriptionurl,
      artist: (info.extmetadata?.Artist?.value ?? "Unknown").replace(/<[^>]+>/g, "").trim(),
      license: info.extmetadata?.LicenseShortName?.value ?? "See Commons",
      licenseUrl: info.extmetadata?.LicenseUrl?.value ?? info.descriptionurl
    };
  }
  return null;
}

await fs.mkdir(OUT_DIR, { recursive: true });
const manifest = JSON.parse(await fs.readFile(path.join(OUT_DIR, "manifest.json"), "utf8").catch(() => "{}"));
const credits = JSON.parse(await fs.readFile(path.join(OUT_DIR, "credits.json"), "utf8").catch(() => "{}"));
const failures = [];

for (const [slug, queries] of Object.entries(dishes)) {
  if (manifest[slug]) continue;
  let picked = null;
  for (const query of queries) {
    try {
      picked = await search(query);
    } catch (error) {
      if (error.message === "rate limited") {
        console.log("rate limited, waiting 45s...");
        await new Promise((resolve) => setTimeout(resolve, 45000));
        try { picked = await search(query); } catch { picked = null; }
      }
    }
    if (picked) break;
  }
  if (!picked) {
    failures.push(slug);
    continue;
  }
  try {
    const file = await fetch(picked.url, { headers: { "User-Agent": USER_AGENT } });
    if (!file.ok) throw new Error(`download ${file.status}`);
    await fs.writeFile(path.join(OUT_DIR, `${slug}.jpg`), Buffer.from(await file.arrayBuffer()));
    manifest[slug] = `${slug}.jpg`;
    credits[slug] = {
      title: picked.title,
      artist: picked.artist,
      license: picked.license,
      licenseUrl: picked.licenseUrl,
      source: picked.descriptionUrl
    };
    console.log(`ok ${slug} -> ${picked.title}`);
  } catch (error) {
    failures.push(slug);
    console.warn(`failed ${slug}: ${error.message}`);
  }
  await new Promise((resolve) => setTimeout(resolve, 3500));
}

await fs.writeFile(path.join(OUT_DIR, "manifest.json"), JSON.stringify(manifest, null, 2));
await fs.writeFile(path.join(OUT_DIR, "credits.json"), JSON.stringify(credits, null, 2));
console.log(`\n${Object.keys(manifest).length} Commons images ready, ${failures.length} failed`);
if (failures.length) console.log("failed:", failures.join(", "));
