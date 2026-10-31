// The caller's sign-in level from their token (the token itself is checked by
// auth.getUser first). "aal2" means they typed their authenticator code.
export function aalOf(req: Request): string {
  try {
    const part = (req.headers.get('Authorization') ?? '').replace(/^Bearer\s+/i, '').split('.')[1] ?? '';
    const b64 = part.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((part.length + 3) % 4);
    return JSON.parse(atob(b64)).aal === 'aal2' ? 'aal2' : 'aal1';
  } catch { return 'aal1'; }
}
export const NEEDS_AUTHENTICATOR = 'This needs your authenticator code. Set it up or type it in Settings → Sign-in security, then try again.';
