// Features that are built but held back for launch, so the app stays on daily wholesale work.
// Nothing is deleted: switch one to false and its pages, links and settings come back.
// (Card checkout is also held on the server: setting 'card_checkout_open', migration 98.)
export const COMING_SOON = {
  /** Woriki Market directory (/market). Store links /s/<slug> stay live. */ market: true,
  /** Card checkout through Bachs. */ cards: true,
  /** Courier booking through Shipbubble. */ couriers: true,
  /** Product bundles: back on (3 on Free, unlimited on Pro). */ bundles: false,
  /** Charts and the buyer map ("More numbers"). */ analytics: true,
} as const;
export type Soon = keyof typeof COMING_SOON;
export const soon = (k: Soon): boolean => COMING_SOON[k];
