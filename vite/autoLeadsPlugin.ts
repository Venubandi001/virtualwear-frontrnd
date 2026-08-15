import { readdirSync, readFileSync } from "node:fs";
import { join, extname, basename } from "node:path";
import { createHash } from "node:crypto";
import { inflateSync } from "node:zlib";
import type { Plugin, ResolvedConfig } from "vite";

/**
 * Auto-discovery plugin for the "Seen Through Their Eyes" showcase:
 * every valid image placed into `public/assets/leads/` becomes a card.
 *
 * The disk is the single source of truth — no manual imports, no hardcoded
 * list. Optional `metadata.json` in that folder supplies per-image
 * `{ name, role, quote }` (keyed by filename); when absent the card shows
 * only the image.
 *   Supported formats: .png .jpg .jpeg .webp.
 *   Corrupted / duplicate / non-image files are skipped (dev logged).
 *   HMR: files added/removed instantly refresh the section.
 */
const FOLDER_RELATIVE = "public/assets/leads";
const VIRTUAL_MODULE_ID = "virtual:leads-catalog";
const ASSET_BASE = "/assets/leads";
const METADATA_FILE = "metadata.json";
const ALLOWED_EXTENSIONS = new Set([".png", ".webp", ".jpg", ".jpeg"]);

type LeadEntry = {
  id: string;
  name: string;
  /** Public URL path (site-root relative). */
  image: string;
  filename: string;
  role?: string;
  quote?: string;
  /** Explicit story order (from metadata.json). Unranked entries sort last. */
  order?: number;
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

function toDisplayName(stem: string): string {
  return stem
    .split(/[_]+/)
    .filter((word) => word.length > 0)
    .map(titleWord)
    .join(" ");
}

function toId(stem: string): string {
  return (
    stem
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "") || "lead"
  );
}

export function autoLeadsPlugin(): Plugin {
  let root = "";
  let isDev = false;

  const plugin: Plugin = {
    name: "auto-leads-catalog",
    enforce: "pre",
    configResolved(resolved: ResolvedConfig) {
      root = resolved.root;
      isDev = resolved.command === "serve";
    },
    configureServer(server) {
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
      const { entries, hasMetadata } = scanFolder(join(root, FOLDER_RELATIVE));
      const serialized = JSON.stringify(entries, null, 2);
      return {
        code: `export const LEAD_ENTRIES = ${serialized};\nexport const LEADS_HAVE_METADATA = ${hasMetadata};`,
      };
    },
  };

  function debug(message: string) {
    if (isDev) {
      // Dev-only visibility into skipped files.
      // eslint-disable-next-line no-console
      console.warn(`[auto-leads] ${message}`);
    }
  }

  function scanFolder(folderPath: string): { entries: LeadEntry[]; hasMetadata: boolean } {
    const seenHashes = new Map<string, string>();
    const entries: LeadEntry[] = [];

    let filenames: string[];
    try {
      filenames = readdirSync(folderPath).sort();
    } catch {
      debug(`folder not found: ${folderPath}`);
      return { entries, hasMetadata: false };
    }

    let metadata: Record<string, { name?: string; role?: string; quote?: string; order?: number }> = {};
    if (filenames.includes(METADATA_FILE)) {
      try {
        const parsed = JSON.parse(readFileSync(join(folderPath, METADATA_FILE), "utf8"));
        if (parsed && typeof parsed === "object") {
          metadata = parsed;
        }
      } catch (error) {
        debug(`Skipping malformed ${METADATA_FILE}: ${String(error)}`);
      }
    }

    for (const filename of filenames) {
      if (filename === METADATA_FILE) {
        continue;
      }
      const ext = extname(filename).toLowerCase();
      if (!ALLOWED_EXTENSIONS.has(ext)) {
        debug(`Skipping non-image file: ${filename}`);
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
      const meta = metadata[filename];
      entries.push({
        id: toId(stem),
        name: meta?.name ?? toDisplayName(stem),
        image: `${ASSET_BASE}/${filename}`,
        filename,
        role: meta?.role,
        quote: meta?.quote,
        order: meta?.order,
      });
    }

    // Respect the explicit story order from metadata; keep unranked entries
    // (in filename order) at the end so they never disturb the fixed reel.
    entries.sort((a, b) => {
      const aOrder = typeof a.order === "number" ? a.order : Number.MAX_SAFE_INTEGER;
      const bOrder = typeof b.order === "number" ? b.order : Number.MAX_SAFE_INTEGER;
      if (aOrder !== bOrder) return aOrder - bOrder;
      return a.filename.localeCompare(b.filename, "en");
    });

    const hasMetadata = entries.some((entry) => entry.role !== undefined || entry.quote !== undefined);
    return { entries, hasMetadata };
  }

  return plugin;
}

export default autoLeadsPlugin;