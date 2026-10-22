// A Pro store can use its own domain (shop.adabeads.com). Woriki's own hosts
// show the Woriki site; any other host is looked up as a store's domain.
const OWN = [/^localhost$/, /^127\.0\.0\.1$/, /^\[::1\]$/, /(^|\.)woriki\.pages\.dev$/, /(^|\.)woriki\.com$/, /(^|\.)woriki\.app$/, /\.localhost$/, /\.test$/];

export const isWorikiHost = (host: string) => OWN.some((r) => r.test(host.toLowerCase()));
