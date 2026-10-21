# Woriki Delivery: plan

Status: planned, not built. Today (plan 1) each store connects its own
Shipbubble account. Woriki Delivery (plan 2) is an optional upgrade a store
switches on, so sellers never need a courier account at all.

## In one line

The buyer pays the delivery fee at checkout; Woriki books the courier from
Woriki's own Shipbubble wallet with that money. Woriki never pays delivery
out of its own pocket.

## How one order works

1. Buyer enters the address at checkout.
2. Woriki asks Shipbubble for live prices from the store's pickup address.
3. Buyer picks a courier (cheapest is pre-selected) and sees the exact fee.
4. One payment: goods + delivery fee (+ optional Woriki delivery fee, e.g. ₦200).
5. Bachs settles: goods money to the store (its own account once payouts are
   live), the delivery fee to Woriki's account.
6. As soon as the payment is confirmed, Woriki books that courier from its
   Shipbubble wallet. Waybill and tracking follow by themselves (as today).

## Money: who pays what

| Who | Pays | Gets |
|---|---|---|
| Buyer | goods + delivery fee | the goods, tracked |
| Store | nothing for delivery | the goods money |
| Woriki | the courier, from the wallet | the delivery fee back (+ its small fee) |

## The risks and how we handle them

- **Wallet float.** The wallet must have money before each booking. Keep a
  starting buffer (about ₦50,000); top it up from collected fees daily. If the
  wallet is low, Woriki books as soon as it is topped up and tells the store.
- **Price moves.** Prices are quoted at checkout and the courier is booked
  within minutes of payment, so changes are rare. Rule: if the price rose,
  Woriki absorbs up to ₦500; above that, the store is asked before booking.
- **Cancelled after booking.** If the courier has not picked up, cancel and
  refund the buyer the delivery fee. If picked up, the fee is not refunded.
- **Lost or damaged parcels.** Claimed with the courier through Shipbubble.
  Terms say: courier's cover first, then the store for goods it packed badly.
- **Failed delivery / return to sender.** The return fee is charged to the
  store if the store gave a wrong address, to the buyer if they were not
  reachable (written in the shipping policy).
- **Shipbubble terms.** Before building: confirm in writing that one account
  may book for many businesses (aggregator use) and ask for volume rates.

## What we build (in order)

1. **Database:** `delivery_quotes` (quote per checkout), `delivery_fee_kobo` on
   orders, a `delivery_ledger` (fee collected, courier cost, margin, refunds),
   a store switch `woriki_delivery`.
2. **Checkout:** live courier prices after the address; fee added to the total;
   the quote's price is what the database charges, never the browser.
3. **Payment:** fee included in the Bachs checkout; split so goods go to the
   store and the fee to Woriki.
4. **Booking:** reuse today's auto-booking with Woriki's own key (a server
   secret), plus the wallet-balance check and the price-move rule above.
5. **Dashboard:** store sees fee paid and courier booked; Woriki admin sees
   the ledger, wallet balance and margin.
6. **Policies:** update Shipping & delivery and Refunds & returns.
7. **Tests:** price tampering, double webhooks, low wallet, cancellations,
   50 checkouts at once.

## What you need to do before we build it

- Ask Shipbubble about aggregator use and rates; get Woriki's own business
  account approved.
- Decide the Woriki delivery fee (₦0 to start, or ₦100–₦300).
- Fund the wallet with the starting buffer.

## Recommendation

Launch on plan 1 (already built). Offer Woriki Delivery as an option once
there are about 50 active stores, starting with stores that ask for it.
