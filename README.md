# Woriki

The merchant operating system for Nigerian wholesalers and retailers: one
stock count for website, WhatsApp and shop-floor sales, wholesale prices for
approved buyers at any quantity, and delivery tracking customers can check
themselves.

## What is here

| Path | What it is |
|---|---|
| `supabase/migrations/` | The database: merchants, customers, products, variants, orders, delivery events, stock ledger, early-access sign-ups. All stock and order changes go through Postgres functions. |
| `db/test/` | 14 tests that run the migrations on real Postgres and hit them with concurrent connections. |
| `web/` | React + Vite + Tailwind site. `/` is the landing page (logo study A). `/app` is the merchant dashboard (logo study C), on example data until Supabase is connected. |

## Rules the database enforces

- **No online overselling.** Checkout holds stock with a single conditional
  update per item; 60 buyers racing for 10 pieces get exactly 10 orders.
- **Holds expire.** Unpaid carts hold stock for 15 minutes (merchant can set
  5–120). `pg_cron` releases them every minute.
- **Payments are idempotent.** The same Bachs payment confirmation twice takes stock
  once. A late payment is filled if stock is still there, otherwise the order
  is flagged `refund_due`. A wrong amount is always flagged.
- **Wholesale price** goes to a signed-in, approved wholesaler at any
  quantity, or to anyone who reaches the product's MOQ (counted across all
  colours and sizes) if the merchant allows it. Typing a wholesaler's phone
  number does not unlock it.
- **Shop-floor sales are never refused.** A sale recorded offline is applied
  when it syncs, once, even if the phone sends it twice. If the count goes
  negative, the dashboard says "Recount needed".
- **Customers see their delivery steps** from a tracking link that shows
  their first name only.

## Run it

```sh
npm install
npm run db:up        # Postgres 16 in Docker on port 54329
npm run test:db

cd web
npm install
npm run dev          # http://localhost:5180
```

## Live

| | |
|---|---|
| Website | https://woriki.pages.dev (Cloudflare Pages, redeploys on every push to `main`) |
| Pages build | root `web`, command `npm run build`, output `dist`, `NODE_VERSION=22` |
| Database | Supabase project `otftabzkboedhzxusxtv` (Europe), migrations 0001–0003 applied, `pg_cron` sweeping holds |
| Early-access sign-ups | Supabase > Table Editor > `early_access` |

`web/.env.production` holds only the project URL and the anon key, which ship
to every browser by design. The service role key must never be committed.

New migrations: add a file to `supabase/migrations/`, run `npm run test:db`,
then apply it in the Supabase SQL editor.

## Running costs at launch

| Service | Plan | Cost |
|---|---|---|
| Supabase (database, auth, storage, realtime) | Free, then Pro | $0, then $25/month |
| Cloudflare Pages (website) | Free | $0 |
| Bachs (bachs.io) payments | Per transaction | No monthly fee; see bachs.io/pricing |
| WhatsApp | "Order on WhatsApp" links | $0. The Cloud API (paid per message) is phase 2. |

## Payments (Bachs)

- `create-checkout` edge function: holds stock with `checkout()`, opens a Bachs hosted checkout (NGN card + bank transfer) for the exact subtotal, releases the hold if Bachs fails.
- `bachs-webhook` edge function: verifies `X-Bachs-Signature-V2`, processes each event id once, settles via `confirm_payment`. Webhook URL: `https://otftabzkboedhzxusxtv.supabase.co/functions/v1/bachs-webhook` (events: collection.succeeded, collection.underpaid).
- Secrets (Supabase > Edge Functions > Secrets): `BACHS_API_KEY`, `BACHS_WEBHOOK_SECRET`, `SITE_URL`. A `sk_live_` key switches to the live API automatically.
- Deploy: `npx supabase functions deploy create-checkout bachs-webhook --project-ref otftabzkboedhzxusxtv --use-api`
- Tested end to end in the Bachs sandbox on 20 Oct 2026 (order WRK-383DC948).

## Next

1. Storefront at `/s/:merchant` with big colour swatches that switch the photo.
3. Merchant sign-in and the dashboard on live data.
4. Bulk upload (photos + CSV) and the offline shop app.
5. Replace the stand-in brush lettering with the traced logo SVG.
