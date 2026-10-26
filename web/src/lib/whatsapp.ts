// Order updates a seller sends to a buyer on WhatsApp in one tap (wa.me opens
// WhatsApp with the message written; the seller can still edit it). The
// official WhatsApp Business API comes later; this works on every phone today.
import { naira } from './money.ts';

export type WaLang = 'en' | 'pcm';
export const WA_LANGS: { v: WaLang; label: string }[] = [{ v: 'en', label: 'English' }, { v: 'pcm', label: 'Pidgin' }];

export type WaOrder = {
  reference: string; status: string; tracking_token: string; subtotal_kobo: number;
  customers?: { name: string } | null;
  delivery?: { method?: string; pickup?: string; courier?: string } | null;
  payment_url?: string | null;
  courier?: string | null; waybill?: string | null;
};
export type WaStore = { name: string; slug: string };

/** Nigerian numbers to the international form wa.me needs: 0803… → 234803… */
export const waPhone = (p: string) => p.replace(/[^\d]/g, '').replace(/^0/, '234');
export const waLink = (phone: string | null | undefined, text: string) =>
  `https://wa.me/${phone ? waPhone(phone) : ''}?text=${encodeURIComponent(text)}`;

/** The message for where the order is now. */
export function orderUpdate(o: WaOrder, store: WaStore, origin: string, lang: WaLang = 'en'): string {
  const first = (o.customers?.name ?? '').trim().split(/\s+/)[0] || '';
  const track = `${origin}/t/${o.tracking_token}`;
  const shop = `${origin}/s/${store.slug}`;
  const total = naira(o.subtotal_kobo);
  const courier = o.courier ?? o.delivery?.courier ?? null;
  const pickup = o.delivery?.method === 'pickup' ? o.delivery.pickup ?? null : null;
  const ref = o.reference;
  const pcm = lang === 'pcm';
  const hi = pcm ? `Hello${first ? ` ${first}` : ''},` : `Hi${first ? ` ${first}` : ''},`;
  switch (o.status) {
    case 'pending_payment':
      return pcm
        ? `${hi} your order ${ref} from ${store.name} (${total}) dey wait for payment. ${o.payment_url ? `Pay here: ${o.payment_url}` : `Pay from here: ${track}`} We dey hold the goods for you small time.`
        : `${hi} your order ${ref} from ${store.name} (${total}) is waiting for payment. ${o.payment_url ? `Pay here: ${o.payment_url}` : `Pay from your order page: ${track}`} We are holding the items for you for a short time.`;
    case 'paid':
      return pcm
        ? `${hi} thank you! We don collect your money for order ${ref} (${total}). We dey pack am now. Follow am here: ${track}`
        : `${hi} thank you! We have received your payment for order ${ref} (${total}). We are packing it now. Track it here: ${track}`;
    case 'packaged':
      return pcm
        ? `${hi} we don pack your order ${ref}${pickup ? `. E ready make you come carry am for ${pickup}` : ', we go send am soon'}. Follow am here: ${track}`
        : `${hi} your order ${ref} is packed${pickup ? ` and ready for you to collect at ${pickup}` : ' and will be sent soon'}. Track it here: ${track}`;
    case 'dispatched':
      return pcm
        ? `${hi} your order ${ref} don commot${courier ? ` with ${courier}` : ''}${o.waybill ? ` (waybill ${o.waybill})` : ''}. Follow am here: ${track}`
        : `${hi} your order ${ref} is on its way${courier ? ` with ${courier}` : ''}${o.waybill ? ` (waybill ${o.waybill})` : ''}. Track it here: ${track}`;
    case 'arrived':
      return pcm
        ? `${hi} your order ${ref} don reach the park. Abeg come carry am, or look out for the delivery. Follow am here: ${track}`
        : `${hi} your order ${ref} has arrived at the park. Please collect it, or look out for the delivery. Track it here: ${track}`;
    case 'delivered':
      return pcm
        ? `${hi} your order ${ref} don land. Thank you say you buy from ${store.name}! If anything no correct, reply this message.`
        : `${hi} your order ${ref} has been delivered. Thank you for buying from ${store.name}! If anything is not right, reply to this message.`;
    case 'refund_due':
      return pcm
        ? `${hi} for order ${ref}: we owe you refund and e dey process. We go tell you once e land.`
        : `${hi} about order ${ref}: we owe you a refund and it is being processed. We will tell you when it is sent.`;
    case 'refunded':
      return pcm
        ? `${hi} we don send your refund for order ${ref}. Card refund fit take 5 to 10 working days to show.`
        : `${hi} your refund for order ${ref} has been sent. Card refunds can take 5 to 10 working days to show.`;
    default: // cancelled, expired
      return pcm
        ? `${hi} your order ${ref} don cancel because payment no complete. You fit order again here: ${shop}`
        : `${hi} your order ${ref} was cancelled because payment was not completed. You can order again here: ${shop}`;
  }
}

const KEY = 'woriki-wa-lang';
export function savedWaLang(): WaLang {
  try { return localStorage.getItem(KEY) === 'pcm' ? 'pcm' : 'en'; } catch { return 'en'; }
}
export function saveWaLang(l: WaLang) {
  try { localStorage.setItem(KEY, l); } catch { /* the choice just is not remembered */ }
}
