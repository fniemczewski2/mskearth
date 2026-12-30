import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubEnv('SUPABASE_URL', 'https://abc.supabase.co');

const root = resolve(import.meta.dirname, '../..');
const indexHtml = readFileSync(resolve(root, 'index.html'), 'utf8');

const db = { data: null, error: null };
const chain = new Proxy(
  {},
  { get: (_, p) => (p === 'maybeSingle' ? async () => ({ ...db }) : p === 'then' ? undefined : () => chain) }
);
vi.mock('../_lib/supabaseAdmin.js', () => ({ getSupabaseAdmin: () => ({ from: () => chain }) }));

const files = vi.hoisted(() => ({ dist: null }));
vi.mock('node:fs/promises', async (original) => {
  const real = await original();
  const readFile = async (file, enc) => {
    if (!String(file).includes('dist')) return real.readFile(file, enc);
    if (files.dist) return files.dist;
    throw new Error('ENOENT');
  };
  return { ...real, readFile, default: { ...real, readFile } };
});

const row = {
  id: 'a1',
  title: 'Marsz za $1 & <b>',
  subtitle: 'Opis artykułu',
  content: '<p>Treść</p>',
  imgurl: ['articles/a.webp'],
  imgmeta: [{ alt: 'Tłum' }],
  ogimage: 'articles/og.jpg',
  keywords: [],
  keywordsen: [],
  published: '2026-12-01T10:00:00.000Z',
};

async function get(host = 'msk.earth') {
  vi.resetModules();
  const { default: handler } = await import('../page-meta.js');
  const r = { headers: {}, statusCode: 0, body: '', location: null };
  r.setHeader = (k, v) => (r.headers[k.toLowerCase()] = v);
  r.status = (c) => ((r.statusCode = c), r);
  r.send = (b) => ((r.body = b), r);
  r.redirect = (c, l) => ((r.statusCode = c), (r.location = l), r);
  await handler({ headers: { host }, query: { app: '1', lang: 'pl', rest: 'aktualnosci/a1' } }, r);
  return r;
}

const meta = (html, prop) =>
  [...new DOMParser().parseFromString(html, 'text/html').querySelectorAll(`meta[property="${prop}"]`)].map(
    (m) => m.getAttribute('content')
  );

describe('artykul: aplikacja z metadanymi dla kazdego odbiorcy', () => {
  beforeEach(() => {
    files.dist = indexHtml;
    Object.assign(db, { data: row, error: null });
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
  });

  it('podmienia domyslna grafike i adres na dane artykulu, zostawiajac aplikacje', async () => {
    const r = await get();
    expect(r.statusCode).toBe(200);
    expect(meta(r.body, 'og:image')).toEqual([
      'https://abc.supabase.co/storage/v1/object/public/mskearth/articles/og.jpg',
    ]);
    expect(meta(r.body, 'og:url')).toEqual(['https://msk.earth/pl/aktualnosci/a1']);
    expect(meta(r.body, 'og:title')[0]).toContain('Marsz za $1 & <b>');
    expect(r.body).not.toContain('og-image.png');
    expect(r.body.match(/<title>/g)).toHaveLength(1);
    expect(r.body.match(/rel="canonical"/g)).toHaveLength(1);
    expect(r.body).toContain('<div id="root"></div>');
    expect(r.body).toContain('<script type="module"');
    expect(r.headers.vary).toBeUndefined();
  });

  it('brak artykulu: 404, noindex i nadal dzialajaca aplikacja', async () => {
    db.data = null;
    const r = await get();
    expect(r.statusCode).toBe(404);
    expect(r.body.match(/name="robots"/g)).toHaveLength(1);
    expect(r.body).toContain('content="noindex"');
    expect(r.body).toContain('<div id="root"></div>');
  });

  it('blad bazy: czytelnik dostaje aplikacje bez zmian, bez cache', async () => {
    db.error = { message: 'down' };
    const r = await get();
    expect(r.statusCode).toBe(200);
    expect(r.body).toBe(indexHtml);
    expect(r.headers['cache-control']).toBe('no-store');
  });

  it('bez pliku w paczce pobiera szablon z wlasnej domeny, a obcego hosta nie odpytuje', async () => {
    files.dist = null;
    fetch.mockResolvedValue({ ok: true, text: async () => indexHtml });
    expect((await get()).statusCode).toBe(200);
    expect(fetch.mock.calls[0][0]).toBe('https://msk.earth/');

    fetch.mockClear();
    const r = await get('zly.example.com');
    expect(fetch).not.toHaveBeenCalled();
    expect(r.statusCode).toBe(307);
    expect(r.location).toBe('/pl/aktualnosci/a1?static=1');
  });
});

describe('vercel.json', () => {
  it('kieruje artykuly do page-meta przed regula dla robotow i ma wyjscie awaryjne', () => {
    const { rewrites } = JSON.parse(readFileSync(resolve(root, 'vercel.json'), 'utf8'));
    const at = (fn) => rewrites.findIndex(fn);
    const app = at((r) => r.source === '/:lang(pl|en)/aktualnosci/:id' && r.missing?.[0]?.key === 'static');
    const bots = at((r) => r.has?.[0]?.key === 'user-agent');
    const fallback = at((r) => r.source === '/:lang(pl|en)/aktualnosci/:id' && r.destination === '/');
    expect(app).toBeGreaterThan(-1);
    expect(app).toBeLessThan(bots);
    expect(bots).toBeLessThan(fallback);
  });
});
