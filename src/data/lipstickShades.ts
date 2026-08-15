export type LipstickFinishOption = {
  value: "matte" | "glossy" | "satin";
  label: string;
};

export type LipstickShade = {
  name: string;
  hex: string;
};

export type ShadeCategory = {
  label: string;
  shades: LipstickShade[];
};

export const LIPSTICK_FINISHES: LipstickFinishOption[] = [
  { value: "matte", label: "Matte" },
  { value: "glossy", label: "Gloss" },
  { value: "satin", label: "Satin" },
];

export const LIPSTICK_SHADE_CATEGORIES: ShadeCategory[] = [
  {
    label: "Nude",
    shades: [
      { name: "Nude Beige", hex: "#d8a48f" },
      { name: "Bare Pink", hex: "#e3b5a2" },
      { name: "Sand", hex: "#c98d76" },
      { name: "Mocha Nude", hex: "#b57b63" },
      { name: "Soft Taupe", hex: "#c79a85" },
    ],
  },
  {
    label: "Pink",
    shades: [
      { name: "Baby Pink", hex: "#f2a9b8" },
      { name: "Rose Pink", hex: "#e77d97" },
      { name: "Hot Pink", hex: "#e14a7f" },
      { name: "Petal", hex: "#f6b8c6" },
      { name: "Bubblegum", hex: "#f48fb1" },
    ],
  },
  {
    label: "Red",
    shades: [
      { name: "Classic Red", hex: "#c81e3a" },
      { name: "Scarlet", hex: "#e32636" },
      { name: "Cherry", hex: "#a1162a" },
      { name: "Crimson", hex: "#dc143c" },
      { name: "Deep Red", hex: "#8e1230" },
    ],
  },
  {
    label: "Brown",
    shades: [
      { name: "Cocoa", hex: "#7a4a2e" },
      { name: "Mocha", hex: "#8a5a3b" },
      { name: "Caramel", hex: "#a06a42" },
      { name: "Toffee", hex: "#96593a" },
      { name: "Espresso", hex: "#5d3a26" },
    ],
  },
  {
    label: "Coral",
    shades: [
      { name: "Coral", hex: "#ff7f50" },
      { name: "Peach", hex: "#ff8a65" },
      { name: "Salmon", hex: "#fa8072" },
      { name: "Papaya", hex: "#ff9f7a" },
      { name: "Terracotta", hex: "#e2725b" },
    ],
  },
  {
    label: "Wine",
    shades: [
      { name: "Wine", hex: "#722f37" },
      { name: "Merlot", hex: "#5d1f2e" },
      { name: "Burgundy", hex: "#800020" },
      { name: "Plum Wine", hex: "#6b2d43" },
      { name: "Ruby Wine", hex: "#7a2135" },
    ],
  },
  {
    label: "Purple",
    shades: [
      { name: "Orchid", hex: "#c154c1" },
      { name: "Plum", hex: "#8e4585" },
      { name: "Violet", hex: "#7f3f98" },
      { name: "Mauve", hex: "#b07aa8" },
      { name: "Grape", hex: "#6d3b7a" },
    ],
  },
];
