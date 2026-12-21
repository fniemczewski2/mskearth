import { createClient } from '@supabase/supabase-js';

/** Czy zweryfikowany token Supabase pochodzi z logowania OAuth (Google), a nie z hasla. */
export function isOAuthToken(token) {
  try {
    const payload = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
    return Array.isArray(payload?.amr) && payload.amr.some((m) => m?.method === 'oauth');
  } catch {
    return false;
  }
}

/**
 * Panel przyjmuje tylko sesje Google: token z logowania haslem jest odrzucany.
 * Sprawdza token sesji Supabase z naglowka Authorization i uprawnienia administratora
 * (funkcja SQL is_admin wykonana w imieniu tego uzytkownika). Zwraca uzytkownika albo null.
 */
export async function requireAdmin(req) {
  const token = /^Bearer (.+)$/.exec(req.headers?.authorization ?? '')?.[1];
  const url = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  const key =
    process.env.SUPABASE_PUBLISHABLE_KEY ??
    process.env.SUPABASE_ANON_KEY ??
    process.env.VITE_SUPABASE_ANON_KEY;
  if (!token || !url || !key) return null;

  const asUser = createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: userData, error: userError } = await asUser.auth.getUser(token);
  if (userError || !userData?.user) return null;
  // Claim amr czytamy dopiero po weryfikacji tokenu przez Supabase (getUser).
  if (!isOAuthToken(token)) return null;

  const { data: isAdmin, error } = await asUser.rpc('is_admin');
  if (error || isAdmin !== true) return null;
  return userData.user;
}
