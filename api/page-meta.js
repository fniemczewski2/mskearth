import { readFile } from 'node:fs/promises';
import path from 'node:path';

import {
  DEFAULT_LANG,
  DEFAULT_OG_IMAGE,
  LANGS,
  OG_LOCALE,
  ORG_NAME,
  PUBLIC_PATHS,
  SITE_URL,
} from '../src/shared/config/site.js';
import { ARTICLE_META_COLUMNS, articleText, coverImage, escapeHtml, feedUrl } from './_lib/articles.js';
import { log } from './_lib/log.js';
import { getSupabaseAdmin } from './_lib/supabaseAdmin.js';

/**
 * Wersja strony dla robotow, ktore nie wykonuja JavaScriptu (podglady linkow, czesc wyszukiwarek).
 * vercel.json kieruje tu zadania z ich User-Agent; ludzie dostaja aplikacje React.
 * Tresc (tytul, opis, obraz) jest ta sama, co w aplikacji.
 */
const SEO_KEYS = {
  '': 'home',
  '/aktualnosci': 'news',
  '/o-nas': 'about',
  '/miasta': 'cities',
  '/fundacja': 'foundation',
  '/kontakt': 'contact',
  '/wesprzyj': 'donate',
};
const locales = new Map();

async function loadLocale(lang) {
  if (!locales.has(lang)) {
    const file = path.join(process.cwd(), 'public', 'locales', `${lang}.json`);
    locales.set(lang, JSON.parse(await readFile(file, 'utf8')));
  }
  return locales.get(lang);
}

async function articleMeta(lang, id, t) {
  const db = getSupabaseAdmin();
  if (!db) return null;
  const { data, error } = await db
    .from('articles')
    .select(ARTICLE_META_COLUMNS)
    .eq('id', id)
    .eq('accepted', true)
    .not('published', 'is', null)
    .lte('published', new Date().toISOString())
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;

  const text = articleText(data, lang);
  if (!text) return null;

  return {
    title: `${text.title}${t.seo?.articleSuffix ?? ''}`,
    heading: text.title,
    description: text.description,
    text: text.body,
    image: coverImage(data, lang),
    keywords: text.keywords,
    type: 'article',
    published: data.published,
    langs: LANGS.filter((l) => articleText(data, l)),
  };
}

function render({ lang, url, meta, status }) {
  const image = meta.image ?? {
    url: `${SITE_URL}${DEFAULT_OG_IMAGE}`,
    type: 'image/png',
    width: 1200,
    height: 630,
  };
  const alternates =
    status === 200 && meta.langs.length > 1
      ? meta.langs
          .map(
            (l) =>
              `<link rel="alternate" hreflang="${l}" href="${escapeHtml(url.replace(`/${lang}`, `/${l}`))}">`
          )
          .join('')
      : '';
  const keywords = meta.keywords ?? [];
  const lines = [
    `<title>${escapeHtml(meta.title)}</title>`,
    `<meta name="description" content="${escapeHtml(meta.description)}">`,
    keywords.length ? `<meta name="keywords" content="${escapeHtml(keywords.join(', '))}">` : '',
    status === 200
      ? `<link rel="canonical" href="${escapeHtml(url)}">`
      : '<meta name="robots" content="noindex">',
    alternates,
    `<link rel="alternate" type="application/rss+xml" title="${escapeHtml(ORG_NAME)}" href="${escapeHtml(feedUrl(lang))}">`,
    `<meta property="og:type" content="${meta.type ?? 'website'}">`,
    `<meta property="og:site_name" content="${escapeHtml(ORG_NAME)}">`,
    `<meta property="og:title" content="${escapeHtml(meta.title)}">`,
    `<meta property="og:description" content="${escapeHtml(meta.description)}">`,
    `<meta property="og:url" content="${escapeHtml(url)}">`,
    `<meta property="og:image" content="${escapeHtml(image.url)}">`,
    image.type ? `<meta property="og:image:type" content="${image.type}">` : '',
    image.width ? `<meta property="og:image:width" content="${image.width}">` : '',
    image.height ? `<meta property="og:image:height" content="${image.height}">` : '',
    image.alt ? `<meta property="og:image:alt" content="${escapeHtml(image.alt)}">` : '',
    `<meta property="og:locale" content="${OG_LOCALE[lang]}">`,
    meta.published ? `<meta property="article:published_time" content="${escapeHtml(meta.published)}">` : '',
    ...keywords.map((k) => `<meta property="article:tag" content="${escapeHtml(k)}">`),
    '<meta name="twitter:card" content="summary_large_image">',
    `<meta name="twitter:title" content="${escapeHtml(meta.title)}">`,
    `<meta name="twitter:description" content="${escapeHtml(meta.description)}">`,
    `<meta name="twitter:image" content="${escapeHtml(image.url)}">`,
    image.alt ? `<meta name="twitter:image:alt" content="${escapeHtml(image.alt)}">` : '',
  ].filter(Boolean);

  return `<!doctype html>
<html lang="${lang}">
<head>
<meta charset="utf-8">
${lines.join('\n')}
</head>
<body>
<main>
<h1>${escapeHtml(meta.heading ?? meta.title)}</h1>
<p>${escapeHtml(meta.text ?? meta.description)}</p>
<p><a href="${escapeHtml(url)}">${escapeHtml(url)}</a></p>
</main>
</body>
</html>`;
}

export default async function handler(req, res) {
  const lang = LANGS.includes(req.query?.lang) ? req.query.lang : DEFAULT_LANG;
  const rest = []
    .concat(req.query?.rest ?? [])
    .join('/')
    .replace(/^\/+|\/+$/g, '');
  const pagePath = rest ? `/${rest}` : '';
  const url = `${SITE_URL}/${lang}${pagePath}`;

  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Vary', 'User-Agent');

  try {
    const t = await loadLocale(lang);
    const articleId = /^\/aktualnosci\/([\w-]{1,64})$/.exec(pagePath)?.[1];
    let meta = null;

    if (articleId) {
      meta = await articleMeta(lang, articleId, t);
    } else if (PUBLIC_PATHS.includes(pagePath)) {
      const seo = t.seo?.[SEO_KEYS[pagePath]] ?? {};
      meta = { title: seo.title ?? ORG_NAME, description: seo.description ?? '', langs: LANGS };
    }

    if (!meta) {
      const notFound = {
        title: t.seo?.notFound?.title ?? ORG_NAME,
        heading: t.notFound?.title,
        description: t.notFound?.message ?? '',
        langs: [],
      };
      res.setHeader('Cache-Control', 'public, s-maxage=60');
      return res.status(404).send(render({ lang, url, meta: notFound, status: 404 }));
    }

    res.setHeader('Cache-Control', 'public, s-maxage=600, stale-while-revalidate=3600');
    return res.status(200).send(render({ lang, url, meta, status: 200 }));
  } catch (err) {
    log.error('page_meta', err, { path: pagePath });
    return res.status(500).send('<!doctype html><title>Error</title>');
  }
}
