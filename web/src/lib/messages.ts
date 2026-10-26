// A store asking to be paid outside the checkout is the most common scam on
// marketplaces: buyers are warned on any message that looks like it.
const PAY_ASK = /\b\d{10}\b|account (number|no|details)|\bacct\b|pay (in)?to|transfer (to|into)|send (the )?money|\bopay\b|moniepoint|palmpay/i;
export const asksForPayment = (text: string) => PAY_ASK.test(text);
