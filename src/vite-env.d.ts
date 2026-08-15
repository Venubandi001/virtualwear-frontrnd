/// <reference types="vite/client" />

/** Shape of an auto-discovered catalog entry provided by
 *  `autoPhotoGlassesPlugin` (see vite/autoPhotoGlassesPlugin.ts). */
type AutoPhotoGlassesEntry = {
  id: string;
  name: string;
  category: string;
  image: string;
  filename: string;
};

declare module "virtual:photo-glasses-catalog" {
  export const AUTO_PHOTO_GLASS_ENTRIES: AutoPhotoGlassesEntry[];
}

/** Shape of an auto-discovered lead card entry provided by
 *  `autoLeadsPlugin` (see vite/autoLeadsPlugin.ts). */
type LeadEntry = {
  id: string;
  name: string;
  image: string;
  filename: string;
  role?: string;
  quote?: string;
  order?: number;
};

declare module "virtual:leads-catalog" {
  export const LEAD_ENTRIES: LeadEntry[];
  export const LEADS_HAVE_METADATA: boolean;
}