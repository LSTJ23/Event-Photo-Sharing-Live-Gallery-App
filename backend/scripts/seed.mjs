// Loads the dummy data and its photos into the database in backend/.env.
//
//   npm run seed          runs supabase/seed.sql, then uploads the photos
//   npm run seed:photos   only (re)uploads the photos
//   npm run seed:clean    deletes the seed photos, then runs supabase/seed-cleanup.sql
//
// Photos come from supabase/seed-photos/<name>.<jpg|jpeg|png|webp|heic|heif>.
// Any photo without a file there gets a generated placeholder image.
// Everything here is safe to run again.
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { extname, basename, join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { deflateSync, crc32 } from "node:zlib";
import pg from "pg";
import { createClient } from "@supabase/supabase-js";

const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const photosDir = join(root, "supabase", "seed-photos");
const BUCKET = "event-photos";

const MIME = {
  ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png",
  ".webp": "image/webp", ".heic": "image/heic", ".heif": "image/heif"
};

const sid = (kind, n) =>
  `5eed${String(kind).padStart(4, "0")}-0000-4000-8000-${String(n).padStart(12, "0")}`;

// Same order as the photos in supabase/seed.sql (Photo A is 1).
const PHOTOS = [
  "christmas_tree_lighting", "parol_making_booth", "barkada_group_selfie", "food_stall_line",
  "choir_performance", "exchange_gift_reveal", "opening_number", "backstage_makeup",
  "second_act_blurry", "curtain_call", "welcome_banner", "rude_gesture_photo",
  "org_fair_booths", "freshie_icebreaker", "closing_fireworks_dark", "opening_ceremony",
  "team_whiteboard", "late_night_coding", "awarding_ceremony"
].map((name, i) => ({ id: sid(4, i + 1), name, label: String.fromCharCode(65 + i) }));

function requireEnv(name) {
  const value = process.env[name];
  if (!value) throw new Error(`Missing ${name} in backend/.env.`);
  return value;
}

// Placeholder image -----------------------------------------------------------

const FONT = {
  A: "01110 10001 10001 11111 10001 10001 10001", B: "11110 10001 10001 11110 10001 10001 11110",
  C: "01110 10001 10000 10000 10000 10001 01110", D: "11110 10001 10001 10001 10001 10001 11110",
  E: "11111 10000 10000 11110 10000 10000 11111", F: "11111 10000 10000 11110 10000 10000 10000",
  G: "01110 10001 10000 10111 10001 10001 01111", H: "10001 10001 10001 11111 10001 10001 10001",
  I: "01110 00100 00100 00100 00100 00100 01110", J: "00111 00010 00010 00010 00010 10010 01100",
  K: "10001 10010 10100 11000 10100 10010 10001", L: "10000 10000 10000 10000 10000 10000 11111",
  M: "10001 11011 10101 10101 10001 10001 10001", N: "10001 10001 11001 10101 10011 10001 10001",
  O: "01110 10001 10001 10001 10001 10001 01110", P: "11110 10001 10001 11110 10000 10000 10000",
  Q: "01110 10001 10001 10001 10101 10010 01101", R: "11110 10001 10001 11110 10100 10010 10001",
  S: "01111 10000 10000 01110 00001 00001 11110"
};
const EVENT_COLORS = [[178, 34, 52], [34, 102, 68], [88, 56, 140], [25, 90, 160], [60, 60, 60]];

function pngChunk(type, data) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "ascii");
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), data])) >>> 0, 0);
  return Buffer.concat([head, data, crc]);
}

// A solid card in the event's color with the photo's letter (A–S) on it.
// Alternates landscape and portrait so the gallery layout gets both.
function placeholder(label, colorIndex, portrait) {
  const [w, h] = portrait ? [600, 800] : [800, 600];
  const glyph = FONT[label].split(" ");
  const scale = 50;
  const left = Math.floor((w - 5 * scale) / 2);
  const top = Math.floor((h - 7 * scale) / 2);
  const [r, g, b] = EVENT_COLORS[colorIndex % EVENT_COLORS.length];
  const raw = Buffer.alloc((w * 3 + 1) * h);
  for (let y = 0; y < h; y++) {
    const row = y * (w * 3 + 1);
    for (let x = 0; x < w; x++) {
      const gx = Math.floor((x - left) / scale);
      const gy = Math.floor((y - top) / scale);
      const on = gx >= 0 && gx < 5 && gy >= 0 && gy < 7 && x >= left && y >= top && glyph[gy][gx] === "1";
      const shade = 1 - (0.25 * y) / h;
      const px = row + 1 + x * 3;
      raw[px] = on ? 255 : Math.round(r * shade);
      raw[px + 1] = on ? 255 : Math.round(g * shade);
      raw[px + 2] = on ? 255 : Math.round(b * shade);
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 2; // RGB
  const data = Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    pngChunk("IHDR", ihdr),
    pngChunk("IDAT", deflateSync(raw)),
    pngChunk("IEND", Buffer.alloc(0))
  ]);
  return { data, mime: "image/png", ext: ".png", width: w, height: h };
}

function realPhoto(name) {
  if (!existsSync(photosDir)) return null;
  const file = readdirSync(photosDir).find(
    (f) => basename(f, extname(f)) === name && MIME[extname(f).toLowerCase()]
  );
  if (!file) return null;
  const ext = extname(file).toLowerCase();
  return { data: readFileSync(join(photosDir, file)), mime: MIME[ext], ext, width: null, height: null, file };
}

// Steps -----------------------------------------------------------------------

async function runSqlFile(db, file) {
  await db.query(readFileSync(join(root, "supabase", file), "utf8"));
  console.log(`Ran supabase/${file}`);
}

async function uploadPhotos(db, storage) {
  const { rows } = await db.query(
    "select id, event_id, storage_path from public.photos where id = any($1::uuid[])",
    [PHOTOS.map((p) => p.id)]
  );
  if (rows.length === 0) throw new Error("No seed photos in the database. Run `npm run seed` first.");
  const events = [...new Set(rows.map((r) => r.event_id))];

  let real = 0;
  for (const [i, photo] of PHOTOS.entries()) {
    const row = rows.find((r) => r.id === photo.id);
    if (!row) continue;
    const image = realPhoto(photo.name) ??
      placeholder(photo.label, events.indexOf(row.event_id), i % 3 === 2);
    if (image.file) real++;
    const path = `events/${row.event_id}/seed-${photo.name}${image.ext}`;

    const { error } = await storage.upload(path, image.data, { contentType: image.mime, upsert: true });
    if (error) throw new Error(`Uploading ${photo.name}: ${error.message}`);
    if (row.storage_path !== path) await storage.remove([row.storage_path]);

    await db.query(
      `update public.photos
       set storage_path = $2, mime_type = $3, file_size_bytes = $4, width = $5, height = $6
       where id = $1`,
      [photo.id, path, image.mime, image.data.length, image.width, image.height]
    );
    console.log(`  Photo ${photo.label}  ${image.file ?? "(placeholder)"}`);
  }
  console.log(`Uploaded ${rows.length} photos: ${real} real, ${rows.length - real} placeholders.`);
}

// Deletes every file in the folders of seed events, including photos uploaded
// through the app, since seed-cleanup.sql deletes those events' rows too.
async function removePhotos(db, storage) {
  const { rows } = await db.query(
    "select id from public.events where id::text like '5eed%' or organizer_id::text like '5eed%'"
  );
  let removed = 0;
  for (const { id } of rows) {
    const folder = `events/${id}`;
    const { data, error } = await storage.list(folder, { limit: 1000 });
    if (error) throw new Error(`Listing ${folder}: ${error.message}`);
    if (data.length === 0) continue;
    const { error: removeError } = await storage.remove(data.map((f) => `${folder}/${f.name}`));
    if (removeError) throw new Error(`Removing files in ${folder}: ${removeError.message}`);
    removed += data.length;
  }
  console.log(`Deleted ${removed} photo files.`);
}

const mode = process.argv[2] ?? "all";
if (!["all", "photos", "clean"].includes(mode)) {
  console.error("Usage: node scripts/seed.mjs [all|photos|clean]");
  process.exit(1);
}

const db = new pg.Client({ connectionString: requireEnv("DATABASE_URL") });
const storage = createClient(requireEnv("SUPABASE_URL"), requireEnv("SUPABASE_SECRET_KEY"), {
  auth: { persistSession: false, autoRefreshToken: false }
}).storage.from(BUCKET);

await db.connect();
try {
  if (mode === "clean") {
    await removePhotos(db, storage);
    await runSqlFile(db, "seed-cleanup.sql");
  } else {
    if (mode === "all") await runSqlFile(db, "seed.sql");
    await uploadPhotos(db, storage);
  }
  console.log("Done.");
} catch (error) {
  console.error(`Seed failed: ${error.message}`);
  process.exitCode = 1;
} finally {
  await db.end();
}
