import { useEffect, useState } from "react";
import type { EarringsCatalogEntry } from "../data/earringsCatalog";

export function useEarringsThumbnail(
  entry: EarringsCatalogEntry,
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
