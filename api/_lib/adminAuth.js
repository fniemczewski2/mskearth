import { createClient } from '@supabase/supabase-js';

/**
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

  const { data: isAdmin, error } = await asUser.rpc('is_admin');
  if (error || isAdmin !== true) return null;
  return userData.user;
}
