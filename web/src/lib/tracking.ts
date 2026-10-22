// The delivery steps and their words, shared by every tracking view.
export const STEPS = [
  { key: 'paid', label: 'Paid' }, { key: 'packaged', label: 'Packaged' }, { key: 'dispatched', label: 'Waybill sent' },
  { key: 'arrived', label: 'At the park' }, { key: 'delivered', label: 'Delivered' },
];
/** A courier brings it to the door: the words of a courier trip, not a motor park. */
export const COURIER_STEPS = [
  { key: 'paid', label: 'Paid' }, { key: 'packaged', label: 'Packaged' }, { key: 'dispatched', label: 'Picked up' },
  { key: 'arrived', label: 'Out for delivery' }, { key: 'delivered', label: 'Delivered' },
];
export const stepsFor = (courier: boolean) => (courier ? COURIER_STEPS : STEPS);
export const headlineFor = (status: string, courier: boolean) => (courier && status === 'arrived' ? 'Out for delivery' : HEADLINE[status] ?? status);
export const HEADLINE: Record<string, string> = {
  pending_payment: 'Waiting for your payment', paid: 'Paid. Packing soon.', packaged: 'Packed and ready', dispatched: 'On the way',
  arrived: 'At the park', delivered: 'Delivered', expired: 'Payment time ran out', cancelled: 'Order cancelled', refund_due: 'Refund on the way', refunded: 'Refunded',
};
export const when = (iso: string) => new Date(iso).toLocaleString('en-NG', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
