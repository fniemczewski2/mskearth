import crypto from 'node:crypto';

/** Vercel Cron wysyla naglowek "Authorization: Bearer <CRON_SECRET>"; bez ustawionego sekretu wywolanie jest odrzucane. */
export function isCronAuthorized(req) {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const got = Buffer.from(String(req.headers?.authorization ?? ''));
  const expected = Buffer.from(`Bearer ${secret}`);
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}
