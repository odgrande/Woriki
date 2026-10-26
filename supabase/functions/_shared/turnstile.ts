// I1: Cloudflare Turnstile on the server. With no secret set the check is
// off and everyone passes, so nothing breaks before the founders add keys.

type Fetch = (url: string, init: { method: string; body: URLSearchParams }) => Promise<{ json: () => Promise<unknown> }>;

export async function isHuman(token: unknown, ip: string, secret: string, fetcher: Fetch = fetch as unknown as Fetch): Promise<boolean> {
  if (!secret) return true;
  if (typeof token !== 'string' || token.length < 10 || token.length > 2048) return false;
  const body = new URLSearchParams({ secret, response: token });
  if (ip) body.set('remoteip', ip);
  try {
    const res = await fetcher('https://challenges.cloudflare.com/turnstile/v0/siteverify', { method: 'POST', body });
    const out = (await res.json()) as { success?: unknown };
    return out.success === true;
  } catch {
    return false;   // cannot ask Cloudflare: treat as not checked, the buyer can try again
  }
}
