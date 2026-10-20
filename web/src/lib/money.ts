const ngn = new Intl.NumberFormat('en-NG', { style: 'currency', currency: 'NGN', maximumFractionDigits: 0 });

/** Prices are stored in kobo. */
export const naira = (kobo: number) => ngn.format(kobo / 100);
