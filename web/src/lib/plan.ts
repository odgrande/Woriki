// What each plan includes. One list feeds the Pricing page and the
// dashboard's locks, so what we sell is exactly what opens. The real gates
// are enforced server-side too (see the "Enforced" notes).

export type Plan = 'free' | 'pro' | 'enterprise';

// Free plan limits, announced on /pricing. Shown to merchants as usage; not
// enforced until merchants have had 30 days' notice.
export const FREE_LIMITS = { products: 20, ordersPerMonth: 50, staff: 1, locations: 1 };
export const PRO_LIMITS = { staff: 5, locations: 5 };

export type Feature =
  | 'custom_domain' | 'instagram_feed' | 'alerts' | 'branches' | 'courier_booking' | 'bulk_orders'
  | 'ad_images' | 'no_badge' | 'featured_spot' | 'priority_help';

/** Pro features. Enforced: custom_domain, branches (database), instagram_feed, courier_booking (server), alerts (sender). */
export const PRO_FEATURES: Record<Feature, string> = {
  courier_booking: 'Couriers booked by themselves when an order is paid, or in bulk, with live tracking from GIG, Kwik, DHL and more',
  bulk_orders: 'Bulk actions: pack, print and export hundreds of orders at once',
  ad_images: 'Ready-made ad posts and Stories, and printable QR product cards',
  instagram_feed: 'Instagram and Facebook shop that follows your stock',
  alerts: 'Low-stock alerts and a 7pm daily sales email',
  branches: 'Up to 5 shops and pickup points',
  custom_domain: 'Your own web address (shop.yourname.com)',
  no_badge: 'No "Store built with Woriki" line',
  featured_spot: 'Every store you own on Woriki Market, plus featured spots when you want them',
  priority_help: 'Priority help',
};

export const has = (plan: string | null | undefined, f: Feature) => plan === 'pro' || plan === 'enterprise' || !(f in PRO_FEATURES);

/** Everything every store gets, free. */
export const FREE_FEATURES = [
  'Your own store website: logo, banner, colours, about, branches page',
  'One stock count for website, WhatsApp and your stall, even offline',
  'Retail and wholesale prices, wholesaler sign-up and approval',
  'Card and bank transfer checkout with stock held while buyers pay',
  'Delivery or pickup at checkout, and a tracking page with a map',
  'QR codes: buyers scan a product and pay on their phone',
  'Receipts and packing slips: A4, PDF or POS thermal printer',
  'Buyer accounts inside your store, and order tracking by number',
  'Email for every order, wholesaler request and delivery step',
  'Switch tools: bring products from Shopify, WooCommerce, a spreadsheet, a WhatsApp price list or your phone photos',
  'Import and export products, search and filters for big catalogues',
  'Invite other sellers and earn free months of Pro',
  'Sell digital products: e-books, courses, templates and files, with the download link sent the moment they pay',
  'Listing on Woriki Market for one store, found by market and goods',
  'Payments straight into your own account (opening soon)',
];

export const ENTERPRISE_FEATURES = [
  'Everything in Pro',
  'Several stores or brands under one team',
  'Unlimited staff and up to 50 shops, with warehouses',
  'Your systems connected: accounting, ERP, marketplaces',
  'Negotiated courier and payment rates for your volume',
  'Set-up done with you, staff training and a named contact',
];
