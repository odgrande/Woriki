// Real sellers' own words, published with their written permission (name,
// business, photo and text). Never invented, never edited beyond spelling.
// The "What sellers say" sections stay hidden while this list is empty.
export type Review = {
  name: string;
  /** e.g. "Textile wholesaler · Balogun Market, Lagos" */ what: string;
  /** e.g. "Owner, Funke Fabrics" */ role: string;
  quote: string;
  /** A photo the seller gave us, in /public/img/reviews/. */ photo?: string;
};

export const REVIEWS: Review[] = [];
