const SITE_URL = (Deno.env.get('SITE_URL') ?? 'https://woriki.pages.dev').trim().replace(/\/+$/, '');
// Woriki's own addresses: the domain, its www, and the original pages.dev address (kept working).
const ALLOWED_ORIGINS = new Set([SITE_URL, 'https://woriki.app', 'https://www.woriki.app', 'https://woriki.pages.dev', 'http://localhost:5180']);
// Requests from a Pro store's own connected domain (checked by the caller).
const trusted = new WeakSet<Request>();
export const trustOrigin = (req: Request) => { trusted.add(req); };

export function corsHeaders(req: Request): Record<string, string> {
  const origin = req.headers.get('origin') ?? '';
  return {
    'Access-Control-Allow-Origin': ALLOWED_ORIGINS.has(origin) || (origin && trusted.has(req)) ? origin : SITE_URL,
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}

/** True when the request comes from a page other than Woriki's own site. */
export function foreignOrigin(req: Request): string | null {
  const origin = req.headers.get('origin') ?? '';
  if (!origin || ALLOWED_ORIGINS.has(origin)) return null;
  try { return new URL(origin).hostname; } catch { return null; }
}

export function json(req: Request, status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders(req), 'Content-Type': 'application/json' },
  });
}

export { SITE_URL };
