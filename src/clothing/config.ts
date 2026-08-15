export const SIZES = ["XS", "S", "M", "L", "XL", "XXL"] as const;
export type Size = (typeof SIZES)[number];

export const FITS = ["Slim", "Regular", "Oversized"] as const;
export type Fit = (typeof FITS)[number];

export const BODY_TYPES = ["Slim", "Athletic", "Regular", "Curvy", "Plus"] as const;
export type BodyType = (typeof BODY_TYPES)[number];

export type HeightUnit = "cm" | "ft" | "in";
export type WeightUnit = "kg" | "lb" | "lbs";
