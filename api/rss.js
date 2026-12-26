import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { DEFAULT_LANG, LANGS } from '../src/shared/config/site.js';
import { ARTICLE_META_COLUMNS } from './_lib/articles.js';
import { log } from './_lib/log.js';
import { buildRss } from './_lib/rssFeed.js';
import { RSS_FEED } from './_lib/config.js';
import { getSupabaseAdmin } from './_lib/supabaseAdmin.js';

/**
 * Kanal RSS aktualnosci: /pl/rss.xml i /en/rss.xml (rewrite w vercel.json, /rss.xml = polski).
 * Tylko artykuly zaakceptowane, z data publikacji nie pozniejsza niz teraz.
 */
async function channelText(lang) {
  try {
    const file = path.join(process.cwd(), 'public', 'locales', `${lang}.json`);
    const t = JSON.parse(await readFile(file, 'utf8'));
    return { title: t.seo?.news?.title, description: t.seo?.news?.description };
  } catch {
    return {};
  }
}

export default async function handler(req, res) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.setHeader('Allow', 'GET, HEAD');
    return res.status(405).end();
  }
  const lang = LANGS.includes(req.query?.lang) ? req.query.lang : DEFAULT_LANG;

  try {
    const db = getSupabaseAdmin();
    if (!db) return res.status(503).send('Feed unavailable');

    // Zapas na artykuly bez wersji EN, ktore kanal angielski pomija.
    const { data, error } = await db
      .from('articles')
      .select(ARTICLE_META_COLUMNS)
      .eq('accepted', true)
      .not('published', 'is', null)
      .lte('published', new Date().toISOString())
      .order('published', { ascending: false })
      .limit(RSS_FEED.limit * 3);
    if (error) throw error;

    const xml = buildRss({ lang, rows: data ?? [], ...(await channelText(lang)) });
    res.setHeader('Content-Type', 'application/rss+xml; charset=utf-8');
    res.setHeader('Cache-Control', `public, s-maxage=${RSS_FEED.cacheSeconds}, stale-while-revalidate=3600`);
    return res.status(200).send(req.method === 'HEAD' ? '' : xml);
  } catch (err) {
    log.error('rss', err, { lang });
    return res.status(500).send('Feed error');
  }
}
