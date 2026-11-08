// How heavy a product is, for courier prices, without asking sellers for
// kilograms: they tap a size (or accept our guess from the product's name),
// and an exact weight is optional. The server uses the same guess for
// products saved without one. (Kept identical to
// supabase/functions/_shared/weight.ts; a test checks the two match.)

export type Size = 'small' | 'medium' | 'large' | 'heavy';
export const SIZES: { v: Size; kg: number; label: string; hint: string }[] = [
  { v: 'small', kg: 0.3, label: 'Small', hint: 'Fits in a hand: jewellery, phone accessories' },
  { v: 'medium', kg: 1, label: 'Medium', hint: 'A shoebox: shoes, clothes, hair' },
  { v: 'large', kg: 5, label: 'Large', hint: 'A bag or carton: pots, blenders, bedding' },
  { v: 'heavy', kg: 25, label: 'Heavy', hint: 'A sack or appliance: rice, cement, fridge' },
];

const WORDS: [Size, RegExp][] = [
  ['heavy', /\b(rice|beans|garri|flour|semovita|sack|carton of|crate|generator|fridge|freezer|television|tv|cement|tiles?|keg|drum|gallon|mattress|sofa|wardrobe|washing machine|inverter|battery bank)\b/i],
  ['large', /\b(blender|microwave|kettle|pots?|cooker|oven|duvet|bed ?sheets?|curtains?|rugs?|carpet|suitcase|luggage|speaker|printer|monitor|laptop|fan|iron|standing mirror|cooler|carton)\b/i],
  ['small', /\b(rings?|earrings?|necklaces?|bracelets?|anklets?|chains?|watch(es)?|beads?|jewel\w*|pendants?|brooch|lipsticks?|lip ?gloss|nails?|lashes|phone case|charger|cable|earbuds|airpods?|stickers?|keychains?|socks|hair ?clips?|bonnets?)\b/i],
  ['medium', /\b(shoes?|sneakers?|slippers?|sandals?|heels|boots?|dress(es)?|shirts?|gowns?|trousers?|jeans|jackets?|hoodies?|tops?|skirts?|fabric|ankara|lace|aso ?oke|wigs?|hair|books?|perfume|handbags?|bags?|cream|lotion|shampoo|phones?)\b/i],
];
const BY_CATEGORY: Record<string, Size> = {
  'Jewellery': 'small', 'Beauty & hair': 'small', 'Phones & gadgets': 'small',
  'Fashion & fabrics': 'medium', 'Shoes & bags': 'medium', 'Kids & baby': 'medium',
  'Food & drinks': 'large', 'Home & kitchen': 'large', 'Building & hardware': 'heavy',
};
const kgOf = (s: Size) => SIZES.find((x) => x.v === s)!.kg;

/** A weight per piece from the product's name ("Rice 50kg", "Gold hoops") and the store's category. */
export function guessWeight(name: string, category?: string | null): { kg: number; size: Size } {
  // A weight in the name wins: "Rice 50kg", "Palm oil 25 litres", "Cement 50 kg".
  const m = /(\d+(?:\.\d+)?)\s*(kg|kilo(?:gram)?s?|litres?|liters?|l)\b/i.exec(name);
  if (m) {
    const kg = Math.min(Math.max(Number(m[1]), 0.05), 1000);
    return { kg, size: sizeFor(kg) };
  }
  for (const [size, re] of WORDS) if (re.test(name)) return { kg: kgOf(size), size };
  // Two categories ("Jewellery · Beauty & hair"): the first one decides.
  const first = category?.split('·')[0]?.trim();
  const size = (first && BY_CATEGORY[first]) || 'medium';
  return { kg: kgOf(size), size };
}

/** The size a weight falls in, to show which button is on. */
export function sizeFor(kg: number): Size {
  return kg <= 0.5 ? 'small' : kg <= 2 ? 'medium' : kg <= 10 ? 'large' : 'heavy';
}
