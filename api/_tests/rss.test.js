import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.stubEnv('SUPABASE_URL', 'https://abc.supabase.co');

const result = { data: [], error: null };
const calls = [];
const chain = new Proxy(
  {},
  {
    get(_, prop) {
      if (prop === 'then') return (resolve) => resolve(result);
      if (prop === 'maybeSingle') return () => Promise.resolve({ data: result.data[0] ?? null, error: null });
      return (...args) => {
        calls.push([prop, ...args]);
        return chain;
      };
    },
  }
);
vi.mock('../_lib/supabaseAdmin.js', () => ({ getSupabaseAdmin: () => ({ from: () => chain }) }));

const { buildRss } = await import('../_lib/rssFeed.js');
const { articleText, coverImage, escapeXml, stripTags } = await import('../_lib/articles.js');
const { default: rss } = await import('../rss.js');
const { default: pageMeta } = await import('../page-meta.js');

const row = {
  id: 'a1',
  title: 'Marsz & strajk <2026>',
  subtitle: 'Kilkaset osób',
  content: '<p>Treść <strong>artykułu</strong>&nbsp;o klimacie.</p><script>x()</script>',
  titleen: '',
  contenten: '',
  imgurl: ['articles/a.webp'],
  imgmeta: [{ alt: 'Tłum na placu', alten: 'Crowd', width: 1600, height: 900 }],
  ogimage: 'articles/og.jpg',
  keywords: ['klimat', 'Poznań'],
  keywordsen: [],
  published: '2026-12-01T10:00:00.000Z',
};

function res() {
  const r = { headers: {}, statusCode: 0, body: '' };
  r.setHeader = (k, v) => (r.headers[k.toLowerCase()] = v);
  r.status = (c) => ((r.statusCode = c), r);
  r.send = (b) => ((r.body = b), r);
  r.end = () => r;
  return r;
}

describe('articles helpers', () => {
  it('usuwa tagi i skrypty, dekoduje encje', () => {
    expect(stripTags(row.content)).toBe('Treść artykułu o klimacie.');
  });
  it('usuwa znaki niedozwolone w XML', () => {
    expect(escapeXml('a\u0001<b>￾')).toBe('a&lt;b&gt;');
  });
  it('zwraca null dla jezyka bez tlumaczenia', () => {
    expect(articleText(row, 'en')).toBeNull();
    expect(articleText(row, 'pl').keywords).toEqual(['klimat', 'Poznań']);
  });
  it('preferuje okladke JPEG 1200x630, a bez niej pierwszy obraz', () => {
    expect(coverImage(row, 'en')).toEqual({
      url: 'https://abc.supabase.co/storage/v1/object/public/mskearth/articles/og.jpg',
      type: 'image/jpeg',
      width: 1200,
      height: 630,
      alt: 'Crowd',
    });
    expect(coverImage({ ...row, ogimage: null }, 'pl')).toMatchObject({
      url: expect.stringContaining('/articles/a.webp'),
      type: 'image/webp',
      width: 1600,
      alt: 'Tłum na placu',
    });
    expect(coverImage({ ...row, ogimage: null, imgurl: [] }, 'pl')).toBeNull();
  });
});

describe('buildRss', () => {
  it('tworzy poprawny kanal RSS 2.0 z kategoriami i okladka', () => {
    const xml = buildRss({ lang: 'pl', rows: [row], title: 'Aktualności', description: 'Opis' });
    expect(xml).toMatch(/^<\?xml version="1.0" encoding="UTF-8"\?>/);
    expect(xml).toContain(
      '<atom:link href="https://msk.earth/pl/rss.xml" rel="self" type="application/rss+xml"/>'
    );
    expect(xml).toContain('<title>Marsz &amp; strajk &lt;2026&gt;</title>');
    expect(xml).toContain('<guid isPermaLink="true">https://msk.earth/pl/aktualnosci/a1</guid>');
    expect(xml).toContain('<pubDate>Tue, 01 Dec 2026 10:00:00 GMT</pubDate>');
    expect(xml).toContain('<category>Poznań</category>');
    expect(xml).toContain('medium="image" type="image/jpeg" width="1200" height="630"');
    expect(xml).not.toContain('<script');
    // Dokument musi sie parsowac jako XML.
    const doc = new DOMParser().parseFromString(xml, 'application/xml');
    expect(doc.querySelector('parsererror')).toBeNull();
    expect(doc.querySelectorAll('item')).toHaveLength(1);
  });

  it('pomija w kanale EN artykuly bez tlumaczenia', () => {
    const xml = buildRss({ lang: 'en', rows: [row] });
    expect(xml).not.toContain('<item>');
    expect(xml).toContain('<language>en</language>');
  });
});

describe('api/rss', () => {
  beforeEach(() => {
    calls.length = 0;
    result.data = [row];
  });

  it('zwraca kanal z naglowkami i filtruje tylko opublikowane artykuly', async () => {
    const r = res();
    await rss({ method: 'GET', query: { lang: 'pl' } }, r);
    expect(r.statusCode).toBe(200);
    expect(r.headers['content-type']).toBe('application/rss+xml; charset=utf-8');
    expect(r.body).toContain('<item>');
    expect(calls).toContainEqual(['eq', 'accepted', true]);
    expect(calls.find((c) => c[0] === 'lte')?.[1]).toBe('published');
  });

  it('odrzuca inne metody niz GET/HEAD', async () => {
    const r = res();
    await rss({ method: 'POST', query: {} }, r);
    expect(r.statusCode).toBe(405);
  });
});

describe('api/page-meta (podglad linku artykulu)', () => {
  beforeEach(() => {
    result.data = [row];
  });

  it('podaje okladke, jej wymiary, alt, slowa kluczowe i kanal RSS', async () => {
    const r = res();
    await pageMeta({ query: { lang: 'pl', rest: ['aktualnosci', 'a1'] } }, r);
    expect(r.statusCode).toBe(200);
    expect(r.body).toContain(
      '<meta property="og:image" content="https://abc.supabase.co/storage/v1/object/public/mskearth/articles/og.jpg">'
    );
    expect(r.body).toContain('<meta property="og:image:width" content="1200">');
    expect(r.body).toContain('<meta property="og:image:alt" content="Tłum na placu">');
    expect(r.body).toContain('<meta name="keywords" content="klimat, Poznań">');
    expect(r.body).toContain('<meta property="article:tag" content="Poznań">');
    expect(r.body).toContain('href="https://msk.earth/pl/rss.xml"');
  });
});
