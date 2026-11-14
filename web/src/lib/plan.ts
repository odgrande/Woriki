// What each plan includes. One list feeds the Pricing page and the
// dashboard's locks, so what we sell is exactly what opens. The real gates
// are enforced server-side too (see the "Enforced" notes).

export type Plan = 'free' | 'pro' | 'enterprise';

// Plan limits, enforced by the database (migrations 35, 98) and announced on
// /pricing. Products and orders are never limited: a wholesaler's whole catalogue
// is free. Over a limit nothing is deleted: extra items are switched off and stay saved.
export const FREE_LIMITS = { staff: 0, locations: 1, socials: 1, bundles: 3, featured: 1, conversations: 20, invoices: 10 };
export const PRO_LIMITS = { staff: 2, locations: 5, featured: 8 };

/** What the owner can let each staff member do (Pro and Enterprise). Money, payouts, plan, design and settings stay with the owner. */
export type StaffPerm = 'stock' | 'orders' | 'products' | 'buyers' | 'invoices';
export const STAFF_PERMS: [StaffPerm, string, string][] = [
  ['stock', 'Stock', 'Record stall sales, new stock and counts'],
  ['orders', 'Orders', 'See and handle orders, WhatsApp orders and couriers, with buyers’ names and phones'],
  ['products', 'Products', 'Add and edit products, photos, prices and bundles'],
  ['buyers', 'Buyers', 'Messages with buyers and wholesaler approvals'],
  ['invoices', 'Invoices', 'Make and send invoices and record payments'],
];
export const ALL_PERMS: StaffPerm[] = STAFF_PERMS.map(([k]) => k);

export type Feature =
  | 'custom_domain' | 'instagram_feed' | 'alerts' | 'branches' | 'bulk_orders'
  | 'ad_images' | 'no_badge' | 'priority_help' | 'invoice_reminders' | 'phone_alerts_plus'
  | 'reorder_nudges' | 'price_list' | 'monthly_records' | 'daily_report' | 'staff_log';

/** Pro features. Enforced: custom_domain, branches (database), instagram_feed (server), alerts (sender). Courier booking is free for every store. */
export const PRO_FEATURES: Record<Feature, string> = {
  // What growing wholesalers pay for, first. (Also on Pro: every social account, unlimited bundles, 8 featured products, unlimited new conversations.)
  staff_log: 'Staff accounts: you plus 2, each with their own sign-in, and a record of who sold what and every stock change, by name and time',
  branches: 'Up to 5 shops and pickup points',
  custom_domain: 'Your own web address (shop.yourname.com)',
  daily_report: 'Your business report every evening at 7pm, by email and phone alert: sales, money in, credit given, who owes you and who sold what',
  bulk_orders: 'Bulk actions: pack, print, book couriers and export hundreds of orders at once',
  ad_images: 'Ready-made ad posts and Stories, and printable QR product cards',
  instagram_feed: 'Instagram and Facebook shop that follows your stock',
  alerts: 'Low-stock alerts by email and on your phone',
  phone_alerts_plus: 'Phone alerts for wholesaler requests, buyer replies and your staff, and for your buyers on their orders',
  no_badge: 'No "Store built with Woriki" line',
  priority_help: 'Priority help',
  invoice_reminders: 'Unlimited invoices, with late payers reminded by email by themselves',
  reorder_nudges: 'Reorder nudges: regular buyers who are later than usual, and “Want the usual?” on WhatsApp in one tap',
  price_list: 'A fresh price list every morning, as a picture for WhatsApp Status and a PDF',
  monthly_records: 'Your records by email on the 1st: every sale of the month in one spreadsheet',
};

export const has = (plan: string | null | undefined, f: Feature) => plan === 'pro' || plan === 'enterprise' || !(f in PRO_FEATURES);

/** Everything every store gets, free. */
export const FREE_FEATURES = [
  'Your own store website: logo, banner, colours, about, branches page',
  'One stock count for website, WhatsApp and your stall, even offline',
  'Speak to record stock, in Nigerian English or Pidgin',
  'Retail and wholesale prices, wholesaler sign-up and approval',
  'Buyers pay the agreed price into your own bank account; Woriki matches the bank alert to the buyer',
  'WhatsApp orders paid to you directly, still recorded, held and tracked',
  'Delivery or pickup at checkout, and a tracking page with a map',
  'Snap the waybill: the buyer sees the photo, the driver’s number and every step',
  'Bus park delivery for buyers in other states, with the bus fee for their state',
  'QR codes: buyers scan a product and pay on their phone',
  'Receipts and packing slips: A4, PDF or POS thermal printer',
  'Invoices: 10 a month, sent as a link and PDF on WhatsApp or email; paid invoices take stock off and become orders',
  'Who owes me: credit sales, what each buyer owes, and reminders that go out by themselves',
  'Profit: add a cost price and see what you really made, every day',
  'Running out: how many days your stock will last, and a reorder list for your supplier',
  'Unpaid orders followed up by email, and one-tap WhatsApp reminders',
  'Reviews from real buyers only, with stars on your store',
  'A cart bar that walks buyers to checkout, and one email to signed-in buyers who leave items in their cart',
  'Buyer accounts inside your store, and order tracking by number',
  'Email for every order, wholesaler request and delivery step',
  'Phone alerts for every new order, even with Woriki closed',
  'Every product on sale, no limit: your whole catalogue, with unlimited orders',
  'Your WhatsApp and one social account (Instagram, TikTok…) on your store',
  'Switch tools: bring products from Shopify, WooCommerce, a spreadsheet, a WhatsApp price list or your phone photos',
  'Import and export products, search and filters for big catalogues',
  'Invite other sellers and earn free months of Pro',
  'Sell digital products: e-books, courses, templates and files, with the download link sent the moment they pay',
  'Your money goes straight to you, never through Woriki'
];

export const ENTERPRISE_FEATURES = [
  'Everything in Pro',
  'Several stores or brands under one team',
  'Unlimited staff and up to 50 shops, with warehouses',
  'Your systems connected: accounting, ERP, marketplaces',
  'Negotiated courier and payment rates for your volume',
  'Set-up done with you, staff training and a named contact',
];

/**
 * Add-ons coming later, alongside Pro. Woriki never holds a seller's money, so each is a
 * service the seller pays for, not a cut of their sales. Sellers can tap "Tell me when it is
 * ready" (want_addon, table addon_interest) so Woriki builds what is asked for first. No prices yet.
 */
export type AddonId = 'debt_reminders' | 'trust_badge' | 'concierge_setup' | 'market_boost';
export const ADDONS: { id: AddonId; name: string; what: string }[] = [
  { id: 'debt_reminders', name: 'Debt reminder bundles', what: 'Pay as you go: Woriki reminds the people who owe you by SMS or WhatsApp, by itself, from Woriki’s own number.' },
  { id: 'trust_badge', name: 'Verified wholesaler badge', what: 'A yearly check of your ID and your shop, and a Verified badge buyers can trust.' },
  { id: 'concierge_setup', name: 'Done-for-you store set-up', what: 'Send your price list or photos; Woriki puts your whole catalogue on your store for you.' },
  { id: 'market_boost', name: 'Market boosts', what: 'Your store at the top of Woriki Market for your goods and your market, when Market opens.' },
];
