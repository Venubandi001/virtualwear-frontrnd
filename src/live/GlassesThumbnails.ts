import { useEffect, useState } from "react";
import type { GlassesCatalogEntry } from "../data/glassesCatalog";

/**
 * Product thumbnails for the glasses carousel. The PNGs are the same frame
 * artworks the live overlay draws, so each card simply shows the frame art —
 * no offscreen WebGL preview pipeline.
 */
export function useGlassesThumbnail(
  entry: GlassesCatalogEntry,
): string | null {
  const [src, setSrc] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const image = new Image();
    image.onload = () => {
      if (active) {
        setSrc(entry.file);
      }
    };
    image.src = entry.file;
    return () => {
      active = false;
    };
  }, [entry]);

  return src;
}
