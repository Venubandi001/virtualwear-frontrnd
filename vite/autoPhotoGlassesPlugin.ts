import { readdirSync, readFileSync, existsSync } from "node:fs";
import { join, extname, basename } from "node:path";
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import type { Plugin, ResolvedConfig } from "vite";

/**
 * Auto-discovery plugin: every valid image file placed into
 * `public/assets/2d_glasses/` becomes a photo-upload glasses catalog entry.
 *
 * The disk is the single source of truth — no manual catalog updates.
 *   - Filenames are converted into readable display names
 *     (`aviator_black_gold` -> "Aviator Black & Gold").
 *   - Duplicate and corrupted files are skipped and logged (dev only).
 *   - Excluded files (source sprites / non-product art) are skipped.
 */
const FOLDER_RELATIVE = "public/assets/2d_glasses";
const VIRTUAL_MODULE_ID = "virtual:photo-glasses-catalog";
const ASSET_BASE = "/assets/2d_glasses";
const ALLOWED_EXTENSIONS = new Set([".png", ".webp", ".jpg", ".jpeg"]);
/** Files that exist on disk but are not products (e.g. source sprite sheets). */
const EXCLUDED = new Set(["classic.png"]);

type CatalogEntry = {
  id: string;
  name: string;
  category: string;
  /** Public URL path (site-root relative). */
  image: string;
  filename: string;
};

function isPngValid(buffer: Buffer): boolean {
  if (
    buffer.length < 24 ||
    buffer.readUInt32BE(0) !== 0x89504e47 ||
    buffer.readUInt32BE(12) !== 0x49484452
  ) {
    return false;
  }
  const width = buffer.readUInt32BE(16);
  const height = buffer.readUInt32BE(20);
  if (width === 0 || height === 0) return false;
  try {
    let offset = 8;
    const idat: Buffer[] = [];
    while (offset + 8 <= buffer.length) {
      const length = buffer.readUInt32BE(offset);
      const type = buffer.toString("latin1", offset + 4, offset + 8);
      if (type === "IEND") break;
      if (type === "IDAT") {
        idat.push(buffer.subarray(offset + 8, offset + 8 + length));
      }
      offset += 12 + length;
      if (offset > buffer.length) return false;
    }
    inflateSync(Buffer.concat(idat));
    return true;
  } catch {
    return false;
  }
}

function isWebpValid(buffer: Buffer): boolean {
  return (
    buffer.length > 12 &&
    buffer.toString("latin1", 0, 4) === "RIFF" &&
    buffer.toString("latin1", 8, 12) === "WEBP"
  );
}

function isJpegValid(buffer: Buffer): boolean {
  const hasSoi = buffer.length > 2 && buffer[0] === 0xff && buffer[1] === 0xd8;
  const hasEoi =
    buffer.length > 2 &&
    buffer[buffer.length - 2] === 0xff &&
    buffer[buffer.length - 1] === 0xd9;
  return hasSoi && hasEoi;
}

function isValidImage(buffer: Buffer, ext: string): boolean {
  switch (ext) {
    case ".png":
      return isPngValid(buffer);
    case ".webp":
      return isWebpValid(buffer);
    case ".jpg":
    case ".jpeg":
      return isJpegValid(buffer);
    default:
      return false;
  }
}

function titleWord(word: string): string {
  return word.length === 0 ? word : word.charAt(0).toUpperCase() + word.slice(1);
}

function toCatalogName(stem: string): string {
  const words = stem
    .split(/[_-]+/)
    .filter((word) => word.length > 0)
    .map(titleWord);
  const withoutHashes = words.filter((word) => !/^[a-f0-9]{8,}$/i.test(word));
  const base = withoutHashes.length > 0 ? withoutHashes : ["Style"];
  return base.join(" ").replace(/\bBlack &?Gold\b/gi, "Black & Gold");
}

function inferCategory(stem: string): string {
  const lower = stem.toLowerCase();
  if (lower.includes("aviator")) return "aviator";
  if (lower.includes("round") || lower.includes("circle") || lower.includes("oval")) {
    return "round";
  }
  if (lower.includes("square")) return "square";
  if (lower.includes("rect")) return "rectangle";
  if (
    lower.includes("wayf") ||
    lower.includes("club") ||
    lower.includes("oversized")
  ) {
    return "wayfarer";
  }
  if (lower.includes("hip")) return "hipster";
  if (lower.includes("classic")) return "classic";
  if (lower.includes("clear") || lower.includes("transparent")) return "clear";
  return "round";
}

function toId(stem: string): string {
  return (
    stem
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "glasses"
  );
}

export function autoPhotoGlassesPlugin(): Plugin {
  let root = "";
  let isDev = false;
  /** Filenames included in the last generated catalog (for delete detection). */
  let previousFilenames = new Set<string>();

  const plugin: Plugin = {
    name: "auto-photo-glasses-catalog",
    enforce: "pre",
    configResolved(resolved: ResolvedConfig) {
      root = resolved.root;
      isDev = resolved.command === "serve";
    },
    configureServer(server) {
      // Re-scan + invalidate the cached virtual module when a file is added,
      // removed or renamed inside the folder, so HMR drops deleted products
      // immediately (no restart required, deleted assets are never cached).
      const folderPath = join(root, FOLDER_RELATIVE);
      server.watcher.add(folderPath);
      const refresh = (file: string) => {
        if (file.startsWith(folderPath)) {
          const module = server.moduleGraph.getModuleById(VIRTUAL_MODULE_ID);
          if (module) {
            server.moduleGraph.invalidateModule(module);
          }
          server.ws.send({ type: "full-reload" });
        }
      };
      server.watcher.on("add", refresh);
      server.watcher.on("unlink", refresh);
      server.watcher.on("change", refresh);
    },
    resolveId(source) {
      if (source === VIRTUAL_MODULE_ID) return VIRTUAL_MODULE_ID;
      return null;
    },
    load(id) {
      if (id !== VIRTUAL_MODULE_ID) return null;
      const folderPath = join(root, FOLDER_RELATIVE);
      // Every catalog entry is rebuilt from the files currently on disk, so
      // products whose image file no longer exists drop out automatically.
      const entries = validateCatalog(scanFolder(folderPath), folderPath);
      const serialized = JSON.stringify(entries, null, 2);
      return {
        code: `export const AUTO_PHOTO_GLASS_ENTRIES = ${serialized};`,
      };
    },
  };

  function debug(message: string) {
    if (isDev) {
      // Dev-only visibility into skipped/deleted files.
      // eslint-disable-next-line no-console
      console.warn(`[auto-glasses] ${message}`);
    }
  }

  /**
   * Startup validation: every generated entry must still reference an image
   * file that exists on disk. Deleted assets are removed and reported.
   * (The generated catalog is derived straight from the folder, so this is a
   * safety net for any other stale source of entries.)
   */
  function validateCatalog(entries: CatalogEntry[], folderPath: string): CatalogEntry[] {
    return entries.filter((entry) => {
      if (existsSync(join(folderPath, entry.filename))) return true;
      debug(`Skipped "${entry.name}" because asset does not exist.`);
      return false;
    });
  }

  function scanFolder(folderPath: string): CatalogEntry[] {
    const seenHashes = new Map<string, string>();
    const entries: CatalogEntry[] = [];

    let filenames: string[];
    try {
      filenames = readdirSync(folderPath).sort();
    } catch {
      debug(`folder not found: ${folderPath}`);
      return entries;
    }

    // Deletion detection: any product that used to exist but is gone now is
    // reported (dev only) so stale entries are observable, not cached.
    const currentFilenames = new Set(filenames);
    for (const gone of previousFilenames) {
      if (!currentFilenames.has(gone)) {
        const stem = basename(gone, extname(gone));
        debug(`Skipped "${toCatalogName(stem)}" because asset does not exist.`);
      }
    }
    previousFilenames = currentFilenames;

    for (const filename of filenames) {
      const ext = extname(filename).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        debug(`Skipping non-image file: ${filename}`);
        continue;
      }
      if (EXCLUDED.has(filename)) {
        debug(`Skipping excluded file "${filename}" (not a product).`);
        continue;
      }

      const buffer = readFileSync(join(folderPath, filename));
      if (buffer.length === 0) {
        debug(`Skipping empty file "${filename}".`);
        continue;
      }
      if (!isValidImage(buffer, ext)) {
        debug(`Skipping corrupted/unreadable image "${filename}".`);
        continue;
      }

      const hash = createHash("sha256").update(buffer).digest("base64");
      const existing = seenHashes.get(hash);
      if (existing) {
        debug(`Skipping duplicate "${filename}" (identical to "${existing}").`);
        continue;
      }
      seenHashes.set(hash, filename);

      const stem = basename(filename, ext);
      entries.push({
        id: toId(stem),
        name: toCatalogName(stem),
        category: inferCategory(stem),
        image: `${ASSET_BASE}/${filename}`,
        filename,
      });
    }
    return entries;
  }

  return plugin;
}

export default autoPhotoGlassesPlugin;