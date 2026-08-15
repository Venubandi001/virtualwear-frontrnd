export type EarringsCatalogEntry = {
  id: string;
  name: string;
  file: string;
};

export const earringsCatalog: EarringsCatalogEntry[] = [
  {
    id: "gold_stud",
    name: "Gold Stud",
    file: "/assets/earrings/gold_stud.png",
  },
  {
    id: "diamond_stud",
    name: "Diamond Stud",
    file: "/assets/earrings/diamond_stud.png",
  },
  {
    id: "gold_hoop",
    name: "Gold Hoop",
    file: "/assets/earrings/gold_hoop.png",
  },
  {
    id: "silver_hoop",
    name: "Silver Hoop",
    file: "/assets/earrings/silver_hoop.png",
  },
  {
    id: "pearl_drop",
    name: "Pearl Drop",
    file: "/assets/earrings/pearl_drop.png",
  },
  {
    id: "gold_jhumka",
    name: "Gold Jhumka",
    file: "/assets/earrings/gold_jhumka.png",
  },
  {
    id: "ear_cuff",
    name: "Ear Cuff",
    file: "/assets/earrings/ear_cuff.png",
  },
];

export function findEarringsEntry(id: string): EarringsCatalogEntry | null {
  return earringsCatalog.find((entry) => entry.id === id) ?? null;
}
