import { ORG_NAME, SITE_URL } from '../../src/shared/config/site.js';
import { RSS_FEED } from './config.js';
import { articleText, articleUrl, coverImage, escapeXml, feedUrl, shorten } from './articles.js';

const rfc822 = (iso) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? null : d.toUTCString();
};

function itemXml(row, lang) {
  const text = articleText(row, lang);
  if (!text) return '';
  const link = articleUrl(lang, row.id);
  const cover = coverImage(row, lang);
  const summary = text.subtitle
    ? `${text.subtitle} ${shorten(text.body, RSS_FEED.summaryLength)}`
    : shorten(text.body, RSS_FEED.summaryLength);

  // Opis jako HTML (okladka + streszczenie), zakodowany encjami, tak jak wymaga RSS 2.0.
  const imgHtml = cover
    ? `<p><img src="${escapeXml(cover.url)}" alt="${escapeXml(cover.alt)}"${
        cover.width ? ` width="${cover.width}" height="${cover.height}"` : ''
      }></p>`
    : '';
  const descriptionHtml = `${imgHtml}<p>${escapeXml(summary)}</p>`;

  const pubDate = rfc822(row.published);
  return [
    '<item>',
    `<title>${escapeXml(text.title)}</title>`,
    `<link>${escapeXml(link)}</link>`,
    `<guid isPermaLink="true">${escapeXml(link)}</guid>`,
    pubDate ? `<pubDate>${pubDate}</pubDate>` : '',
    `<description>${escapeXml(descriptionHtml)}</description>`,
    ...text.keywords.map((k) => `<category>${escapeXml(k)}</category>`),
    cover
      ? `<media:content url="${escapeXml(cover.url)}" medium="image"${cover.type ? ` type="${cover.type}"` : ''}${
          cover.width ? ` width="${cover.width}" height="${cover.height}"` : ''
        }>${cover.alt ? `<media:description type="plain">${escapeXml(cover.alt)}</media:description>` : ''}</media:content>`
      : '',
    '</item>',
  ]
    .filter(Boolean)
    .join('\n');
}

/** Kanal RSS 2.0 z artykulami w danym jezyku (wiersze juz posortowane od najnowszych). */
export function buildRss({ lang, rows, title, description, now = new Date() }) {
  const items = rows
    .map((r) => itemXml(r, lang))
    .filter(Boolean)
    .slice(0, RSS_FEED.limit);
  const newest = rows.find((r) => articleText(r, lang))?.published;
  return `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom" xmlns:media="http://search.yahoo.com/mrss/">
<channel>
<title>${escapeXml(title || ORG_NAME)}</title>
<link>${escapeXml(`${SITE_URL}/${lang}/aktualnosci`)}</link>
<atom:link href="${escapeXml(feedUrl(lang))}" rel="self" type="application/rss+xml"/>
<description>${escapeXml(description || ORG_NAME)}</description>
<language>${lang === 'en' ? 'en' : 'pl'}</language>
<lastBuildDate>${rfc822(newest) ?? now.toUTCString()}</lastBuildDate>
<ttl>60</ttl>
<image>
<url>${escapeXml(`${SITE_URL}/icons/rss-144.png`)}</url>
<title>${escapeXml(title || ORG_NAME)}</title>
<link>${escapeXml(`${SITE_URL}/${lang}/aktualnosci`)}</link>
<width>144</width>
<height>144</height>
</image>
${items.join('\n')}
</channel>
</rss>
`;
}
