# Woriki build list (from the founders, 24 October 2026)

Done in order, top to bottom. ✅ built and live · 🔨 in progress · ⏳ waiting on the founders · ☐ to do.

## A. Quick fixes
- ✅ A11 Signed-in seller button in the site header redesigned: store initial + name, then an orange Dashboard button (same shape as Sign in | Start free); compact between 1024 and 1279px.
- ✅ A12 Home page rewrite: same style, calmer and lighter. A first-time visitor (even a beginner) understands what Woriki does within seconds; every key point still there but not crowded; cut what is not needed; add a Woriki Market section (a few real listed sellers, and what Market is).
- ✅ A13 Preloader: a full-screen cover when the site first opens, with the Woriki logo and its line of text set very large, in the Woriki style; it lifts as soon as the page is ready (never holds a fast page back, works offline and in dark mode, respects reduced motion).
- ✅ A14 After the main builds: more major Nigerian markets in the home page marquee (Lagos, Onitsha, Aba, Kano, Abuja, Ibadan, Port Harcourt and more). Built: 32 markets across Lagos, the South-East, North, South-West and South-South, mixed by region; the scroll keeps the same pace per name.
- ✅ A15 Site header knows a signed-in buyer: after signing in on /me (or a store account), the header shows My orders and the buyer’s name instead of Sign in.
- ✅ A16 Text animations site-wide with GSAP: headings and key lines reveal as they come into view, in one consistent Woriki style; light (loaded only where used), smooth on cheap phones, off for people who turn animations off. Built: one ScrollReveal for the Woriki site; big section headings rise word by word as they come into view, smaller headings and data-reveal lines fade up; starts after the opening cover lifts; GSAP loads only when a page has something to reveal; off for reduced motion, dashboards, Woriki Control and stores.
- ✅ A17 WhatsApp order name (found in the sandbox run, 29 Oct): an order made for "Chioma" on a phone already saved as another buyer showed the saved name on the pay and tracking page, in emails and in later WhatsApp updates. Each order now keeps the name typed for it (orders.buyer_name), and the dashboard, tracking page, emails, print labels and the courier booking use it; older orders keep the saved name. Migration 54 (run, checked live); DB test added.
- ✅ A19 Bachs Connect only (29 Oct, lawyer-confirmed approach): Woriki never takes in a store's money. Card/transfer checkout only for stores whose own Bachs account is active (Bachs splits off Woriki's fee and any Woriki Delivery fee); switch in Woriki Control → Settings (on). Legal page "How stores get paid" rewritten. Migration 56.
- ✅ A20 WhatsApp orders paid to the store, recorded and automatic: saved with a WRK- number and tracking link, pieces held (store sets 6–72 h, default 24), store emailed, To do in Orders with Payment received / Send payment details (store's pay note from Settings) / Decline; holds end by themselves; Payment received auto-books the store's own Shipbubble if auto-booking is on. paid_at stays empty, so these never count in balances, payouts, rankings or the Throne. Staff WhatsApp orders work the same way. Migration 57.
- ✅ A21 Public pages say it everywhere: Woriki is stock control, orders and tracking for wholesalers, automated; "we never hold your money" on the home page, /start, Pricing, FAQ, Switch, Security, footer. /start as a sales page (sticky offer bar, promise headline, what you get, proof we really have, comparison, FAQ, final call, an honest "before you go" popup). No fake countdowns or numbers.
- ⏳ A23 Voice automation (asked 29 Oct). Proposed in steps: (1) Speak to record: on the shop phone, tap the mic and say "sold three gold hoops" or "add twenty turquoise" and Woriki records it (the phone's own speech recognition, English (Nigeria), no extra cost; shows what it heard and asks to confirm before stock changes). (2) Voice-note orders: forward a buyer's WhatsApp voice note to Woriki and it becomes a draft order (needs a paid speech-to-text service; cost per minute to check first; Pidgin, Yoruba, Igbo and Hausa accuracy to test with real notes). (3) Later: an automatic call that tells a buyer their order is on the way (per-call cost; only if sellers want it).
- ✅ A22 (migration 59, 29 Oct) Withdrawals to a personal account whose name matches the owner's Bachs-verified identity (no company account needed), keeping bank-name checks, Woriki approval, 48 h and emailed codes.
- ✅ A18 "Courier not updating?" (asked 29 Oct): once a courier is booked only its updates move an order, so a quiet courier left it stuck. The store asks Woriki from the order's menu (or the "No news · tell Woriki" button after 2 days without courier news): not picked up / no news / buyer has it but not delivered. It lands in Woriki Control → Reports → Courier checks (admins emailed) with the courier, waybill, Shipbubble order and tracking links; Woriki moves the order to Picked up / Out for delivery / Delivered with a note (logged; buyer tracking and emails follow; the store is told). Stores still cannot mark courier orders delivered themselves: delivery releases money. Migration 55; DB test added.
- ✅ A1 Store product photos fill their box on desktop and phone (no empty space around them).
- ✅ A2 Print / download pages fit on phones (the print preview scales to the screen); every page swept at 320, 390 and 768px with I5 (26 Oct).
- ✅ A3 Suspended store: buyers see a neutral "taking a short break" page, never "suspended".
- ✅ A4 Woriki Control status rules: suspended ↔ banned only through active (reactivate first); check suspend, ban, reactivate and undo all work.
- ✅ A5 A signed-in seller sees they are signed in on the Woriki site (name, store, Dashboard button).
- ✅ A7 /track page: the boxes, the padlock and the "secure" text line up.
- ✅ A8 Normal mouse pointer everywhere (arrow, and a hand on links and buttons) instead of the plus sign.
- ✅ A6 On their own storefront, the owner sees an owner bar buyers never see (viewing as owner, Dashboard, Live switch).

## B. Going live
- ✅ B1 Live switch in the dashboard: Live, or off as Maintenance / Coming soon / Restocking; buyers see the matching page.
- ✅ B2 Admin approval before a store can go live. Sellers set up and use the dashboard meanwhile, with a "waiting for approval" note. Approval queue in Woriki Control for both founders: counts, filters, pages, one-tap approve/decline, so thousands of sign-ups stay manageable.
- ✅ B3 Admin emails: one daily digest per admin at 8am Lagos (stores waiting, new stores, accounts, paid orders) plus the live count on Approvals. Instant alerts for fraud flags and store reports are on (F1); deletions are on too (F3). The digest also counts open reports.
- ✅ B4 Profile and store completion meter (%) in the dashboard and Settings.
- ✅ B5 Reminders for unfinished stores: dashboard banner (done) plus email nudges after 1, 3 and 7 days.

## C. Onboarding as easy as ABC, and products
- ✅ C1 Step-by-step onboarding: what you sell → wholesale / retail / both → WhatsApp and town → 3 products → preview → submit for approval. Examples fill in with "Example added: tap Continue".
- ✅ C2 Wholesale only / retail only / both: chosen at sign-up and in Settings; shown on the store and on Market.
- ✅ C3 Easier product listing: quick colours × sizes builder with size presets (clothing, shoes, kids, rings, bottles, hair), one price and stock for all. (Product sections inside a store, like Necklaces / Earrings, can follow.)
- ✅ C4 Mixed colours and sizes count toward the wholesale quantity (already works); say so clearly on the product page and in the cart.
- ✅ C5 Bundles: the seller picks the products in a bundle; sold as one item; stock comes off each product.
- 🔨 C6 Bring products from Instagram / Facebook: ✅ the Meta catalogue file (Commerce Manager export) imports with colours, sizes, stock and photos; ⏳ live sync needs Woriki's Meta app approved.
- ✅ C7 Stall (shop-floor) sales with price, so they count in sales reports, not just stock.

## D. Plans
- ✅ D1 Free vs Pro (approved 24 Oct): Free 15 products on sale, unlimited orders, 1 bundle, 1 featured, WhatsApp + 1 social, owner only, 1 shop, 7pm sales email; Pro no product limit, every social, unlimited bundles, 8 featured, 5 staff. Enforced in the database; nothing deleted when Pro ends.

## E. Woriki Market
- ✅ E1 Only verified stores are listed (enforced). Verified = payment provider identity check, or Woriki checks ID/CAC papers and marks it verified in Woriki Control (logged, undoable).
- ✅ E2 Top spots earned only by paid orders and deliveries (90 days); nobody can pay to be Top.
- ✅ E3 "Enter a market": browse by market (Balogun, Trade Fair, Computer Village, Onitsha, Kano…).
- ✅ E4 Verified and Wholesale-only badges on store cards.
- ✅ E5 THRONE (approved): one sponsored crown spot per market, weekly bids (close Sunday 8pm Lagos), verified + open stores with 5+ deliveries, max 2 weeks in a row, winner pays within 24h (Bachs, THR- reference); bidding panel in Market & Pro; crowns on /market labelled Sponsored; admin minimum bid, on/off switch and bids list; terms updated. Free weekly Spotlight for the strongest growth. A store under a Woriki fraud review cannot bid or win (F1).
- ✅ E6 Market earnings (approved): Throne bids (E5); Featured spots bought by the week (1, 2 or 4 weeks, ₦3,000/week to start, at most 12 stores at once; both set in Woriki Control → Switches; FEA- payments through Bachs); Pro. Later: a small fee on Market-brought sales and sponsored search.

## F. Trust and messages
- ✅ F1 Seller flags a buyer as fraud from any order (fake payment proof, reversed payment, no-show, fake order, abuse) → Woriki Control → Reports. Serious flags email every admin at once (capped at 40/hour); the store sees a Flagged tag and Woriki’s answer.
- ✅ F2 /report for everyone: report a store (scam, not delivered, fake goods, wrong item, abuse) or send feedback (bug, idea). Linked from the site footer, every store footer (“Report this store”) and Contact; 5 per connection per hour. A store under a fraud review (or acted on in 90 days) cannot bid for or win the Throne.
- ✅ F3 Delete store (Settings → Delete this store): reason + note + store name typed; not while paid orders are open or refunds due; closed to buyers at once with a dashboard banner and one-tap Restore for 30 days; then erased (link, products, photos, team, courier keys, buyers’ details); order and payment amounts and dates kept without anyone’s details (tax law). Emails to the owner (closing, deleted) and to admins.
- ✅ F4 Messages: a store writes to the buyer of its order (email + My orders), the buyer answers or reports it in one tap; scam warnings on pay-outside requests; limits against flooding.
- ✅ F5 Buyer map for sellers: Today shows where paid orders were sent (90 days) on a tile map of Nigeria's 36 states and the FCT, with top states and cities; pickups and no-address sales counted apart.
- ✅ F6 Welcome email rewritten in the style of the screenshot (founders to resend the image).

## G. WhatsApp automation
- ✅ G1 One-tap WhatsApp updates to buyers: after each step (packed, sent, at the park, delivered) a green “Send on WhatsApp” bar on the order with the message written (status, courier, waybill, tracking link; English or Pidgin, remembered); every order’s menu sends the message for where it is now, including “waiting for payment” with the pay link.
- ☐ G2 Automatic WhatsApp messages (seller: new order; buyer: paid, sent, delivered) through the WhatsApp Business Platform once Woriki’s Meta account is approved. Pro includes an allowance; more by top-up.

## H. Getting paid
- ✅ H1 Get paid now: Woriki holds each store's money (less Bachs's fee) and pays it out to an approved business account in the store's name (bank name check, CAC number, emailed codes, 48-hour wait, admin approval).
- ⏳ H2 Paid directly through Bachs Connect (Bachs must switch Connect on for Woriki's account; the Verify page is ready).
- ⏳ H3 Once Bachs and a lawyer confirm (licences checklist, item 1): send Woriki-held payouts through Bachs instead of from Woriki's own bank, or move every store to Connect; no real naira held by Woriki until then.

## I. Launch
- ✅ I1 Cloudflare Turnstile ("I am human" check) on sign-up, sign-in and checkout. ✅ Live 27 Oct (keys set by the founders; checked: sign-in widget gets a token, checkout refuses requests without one). Built 26 Oct: seller sign-in, buyer sign-in, the we-set-it-up form and store checkout carry the check; the checkout function verifies it; the security headers allow it. To switch on, in this order: (1) Cloudflare → Turnstile → add widget for woriki.app (Managed); (2) Cloudflare Pages → Settings → Variables: VITE_TURNSTILE_SITE_KEY = the site key, then redeploy; (3) Supabase → Edge Functions → Secrets: TURNSTILE_SECRET = the secret key; (4) Supabase → Authentication → Attack protection → captcha: Turnstile + the secret key. Doing (4) before (2) would block every sign-in.
- ☐ I2 Real recipients for every email at launch (remove demo routing).
- ✅ I3 Legal pages cover every feature (Market bids, approvals, deletion, messages, fraud flags).
- ✅ I4 Registrations and licences checklist for the founders (private page: https://claude.ai/artifact/4vTMcK3PZAtisDZEEf1rgd).
- 🔨 I5 Full audit of every page and function; load and attack tests. ✅ Part 1, security sweep (26 Oct): all 53 tables refuse anonymous reads on live; RLS on every table; every definer function pins search_path; the anonymous functions (tracking, hints, reports, invites, testers, unsubscribe) are limited or need long secrets; every edge function checks a sign-in or a webhook signature, and admin actions are checked in the database; no vulnerable libraries; strong security headers. Fixed: early-access requests now limited (migration 53). Low, noted: send-notifications can be started by anyone with the public key (no input, only sends what is queued). ✅ Part 2, page sweep (26 Oct): every public and store page measured at 320, 390 and 768px (30 pages); fixed the home page receipt and tracking card, /test and the store wholesale page on 320px phones. Still to do: signed-in pages (dashboard, Woriki Control) on phones, checkout and payout flows end to end in the sandbox, load test and attack tests (with the founders' OK).
- ⏳ I6 Supabase Pro before launch (founders pay).
- ✅ I7 Clean-up jobs that match the Privacy page: reports and fraud flags 2 years after closing, early-access requests and unpaid expired orders after 12 months, used or expired codes cleared.

## J. Growth
- ✅ J1 A "start your store" landing page (woriki.app/start) in the Woriki style, made for promoting on its own (ads, WhatsApp, flyers): one message, one button, sign-up right there.
- ✅ J2 Export of user details from Woriki Control for email marketing (CSV). Under the NDPA it includes only people who said yes to marketing emails: a "Send me Woriki news and offers" tick at sign-up, and an unsubscribe link in every marketing email. Built: optional tick at store setup and buyer sign-in (never pre-ticked), switch in Settings and on /me, consent log with the wording, /unsubscribe?t= link (one tap, no sign-in), Woriki Control → Broadcast → Download CSV (said-yes only, not suspended/banned, unsubscribe_url column, logged with a reason). Migration 50.

- ✅ J3 Invite-only testers, after go-live and before ads: a private page the founders send to people they pick (one link per person, or a code), testers join and use the real site, and give feedback through their own link (what they were doing, a screenshot, how it felt). Founders see who joined, what they used, and every piece of feedback in Woriki Control; links can be switched off. Built: Woriki Control → Testers (invite with name, how to reach, what to try; link woriki.app/test/CODE with WhatsApp share), /test page with Join (consent to page counts), Feedback tab on every page (what you were doing, how it felt, note, screenshot), page counts per day (path only), feedback inbox with screenshots, link on/off, delete tester + screenshots, founders emailed at most every 30 min per tester. Migration 51.

## K. Woriki Control (God mode)
- ✅ K1 Delete an account or a store from Woriki Control, with a typed confirmation, the reason logged, and the same 30-day safety window as sellers' own deletions (permanent after that, or at once on request).
- ✅ K2 Broadcast → Sent notices that still works with hundreds of notices: search by title or words, filter by who it went to (all sellers, buyers, one store, one person) and by live / taken down, newest first in pages of 25 with Older / Newer, and a "seen by / agreed" count per notice that opens the list of who has not seen it yet. Built: search (title, message, store, email), audience and Showing/Ended/Taken down filters, pages of 25, "Seen by X of Y" bar per notice opening the list of who has not seen it, who has, and who has not agreed yet (pages of 50). Migration 52.
- ✅ A9 Store page: no separate Featured and Bundles sections. Bundles sit in the shop grid like products with a BUNDLE sticker before the name; featured products get a FEATURED sticker before the name (and come first).
- ✅ A10 Live switch that works at a glance: one real on/off switch that saves the moment you tap it and shows the result on the switch itself; turning it off asks which mode (maintenance, coming soon, restocking) right there.
