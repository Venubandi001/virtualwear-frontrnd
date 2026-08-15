import { LEAD_ENTRIES, LEADS_HAVE_METADATA } from "virtual:leads-catalog";

/**
 * Auto-discovered leads for the "Seen Through Their Eyes" showcase.
 * Every provider in `public/assets/leads/` becomes a card (no manual entry).
 * Optional `metadata.json` in that folder supplies name / role / quote;
 * when no metadata exists a card renders the image only.
 */
export type LeadEntry = {
  id: string;
  name: string;
  image: string;
  filename: string;
  role?: string;
  quote?: string;
  order?: number;
};

export const LEADS: LeadEntry[] = LEAD_ENTRIES;
export const LEADS_HAVE_METADATA_VALUE = LEADS_HAVE_METADATA;

export function findLead(id: string): LeadEntry | null {
  return LEADS.find((entry) => entry.id === id) ?? null;
}