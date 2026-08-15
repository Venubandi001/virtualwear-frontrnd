/**
 * The glasses catalog: PNG thumbnail per frame style (used by the product
 * carousel) plus the SKU used by the Jeeliz VTO engine to render the live
 * 3D try-on.
 */
export type GlassesCatalogEntry = {
  id: string;
  name: string;
  /** Path to the frame artwork (transparent PNG). */
  file: string;
  /** SKU used by the Jeeliz VTO engine to fetch the 3D model. */
  sku: string;
};

export const GLASSES_CATALOG: GlassesCatalogEntry[] = [
  {
    id: "rayban-round-gun-grisdegrade",
    name: "Ray-Ban RB3447",
    file: "/assets/glasses/rayban-round-gun-grisdegrade.png",
    sku: "rayban_round_gun_grisDegrade",
  },
  {
    id: "rayban-round-doublebridge-noir-bleu-gris-classique",
    name: "Ray-Ban 0rb3647n Non-Polarized Iridium Round Sunglasses Gold 51 mm",
    file: "/assets/glasses/rayban-round-doublebridge-noir-bleu-gris-classique.png",
    sku: "rayban_round_doubleBridge_noir_bleu_gris_classique",
  },
  {
    id: "rayban-justin-noir-rougemirroir",
    name: "RayBan RB4165 622/6Q Rubber Black/Brown Mirror Orange Size 54 mm Sunglasses",
    file: "/assets/glasses/rayban-justin-noir-rougemirroir.png",
    sku: "rayban_justin_noir_rougeMirroir",
  },
  {
    id: "rayban-justin-gris-argentdegrade",
    name: "Ray Ban RB4165 852/88 55M Rubber Grey/Grey Transp./Grey Silver Mirror Gradient",
    file: "/assets/glasses/rayban-justin-gris-argentdegrade.png",
    sku: "rayban_justin_gris_argentDegrade",
  },
  {
    id: "rayban-wayfarer-noir-vert",
    name: "Ray-Ban Unisex RB2140 50mm Spotted Blue Havana",
    file: "/assets/glasses/rayban-wayfarer-noir-vert.png",
    sku: "rayban_wayfarer_noir_vert",
  },
  {
    id: "rayban-justin-noir-bleu",
    name: "Ray-Ban Men's 0RB4165 Justin Polarized Sunglasses Black Rubber 55mm",
    file: "/assets/glasses/rayban-justin-noir-bleu.png",
    sku: "rayban_justin_noir_bleu",
  },
  {
    id: "rayban-new-wayfarer-noir-gris-bleu-degrade",
    name: "Ray-Ban RB2132 New Wayfarer Unisex Sunglasses (Black on Trasparent Frame/ Green Polarized Lens 605258 52)",
    file: "/assets/glasses/rayban-new-wayfarer-noir-gris-bleu-degrade.png",
    sku: "rayban_new_wayfarer_noir_gris_bleu_degrade",
  },
  {
    id: "rayban-wayfarer-bicolornoirvert-vertflash",
    name: "Ray-Ban WAYFARER - BLACK Frame GREY MIRROR GREEN Lenses 50mm Non-Polarized",
    file: "/assets/glasses/rayban-wayfarer-bicolornoirvert-vertflash.png",
    sku: "rayban_wayfarer_biColorNoirVert_vertFlash",
  },
  {
    id: "rayban-new-wayfarer-havane-vertclassique-g15",
    name: "Ray-Ban NEW WAYFARER - TORTOISE Frame CRYSTAL GREEN Lenses 52mm Non-Polarized",
    file: "/assets/glasses/rayban-new-wayfarer-havane-vertclassique-g15.png",
    sku: "rayban_new_wayfarer_havane_vertClassique_g15",
  },
  {
    id: "aliexpress-wayfarer-style-black-greeb",
    name: "Wayfarer Style (Black & Green)",
    file: "/assets/glasses/aliexpress-wayfarer-style-black-greeb.png",
    sku: "aliexpress_wayfarer_style_black_greeb",
  },
  {
    id: "rayban-wayfarer-jeeliz",
    name: "Jeeliz Sunglasses",
    file: "/assets/glasses/rayban-wayfarer-jeeliz.png",
    sku: "rayban_wayfarer_Jeeliz",
  },
];

export function findGlassesEntry(id: string): GlassesCatalogEntry | null {
  return GLASSES_CATALOG.find((entry) => entry.id === id) ?? null;
}
