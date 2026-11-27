import { supabase } from '../../services/supabaseClient.js';

/**
 * Zadanie do funkcji api/ dostepnych tylko dla administratorow (token sesji w naglowku Authorization).
 * Blad ma pola code, status i body z odpowiedzi serwera.
 */
export async function adminRequest(url, options = {}) {
  const { data } = await supabase.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw Object.assign(new Error('Sesja wygasła. Zaloguj się ponownie.'), { code: 'no_session' });

  const res = await fetch(url, {
    ...options,
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
      ...(options.body ? { 'Content-Type': 'application/json' } : {}),
      ...options.headers,
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok && res.status !== 207) {
    throw Object.assign(new Error(body.error ?? `Błąd ${res.status}`), {
      code: body.code,
      status: res.status,
      body,
    });
  }
  return body;
}
