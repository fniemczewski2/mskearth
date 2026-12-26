import { SITE_URL, STORAGE_BUCKET } from '../../src/shared/config/site.js';
import { OG_IMAGE_SIZE, SEO_DESCRIPTION_LENGTH } from './config.js';

// Wspolne dla api/page-meta.js (podglady linkow) i api/rss.js (kanal RSS).

/** Kolumny artykulu potrzebne do metadanych i kanalu RSS. */
export const ARTICLE_META_COLUMNS =
  'id, title, subtitle, content, titleen, subtitleen, contenten, imgurl, imgmeta, ogimage, keywords, keywordsen, published';

export const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]
  );

// XML 1.0 nie dopuszcza znakow sterujacych (poza tab, LF, CR) nawet w postaci encji.
const allowedInXml = (ch) => {
  const c = ch.codePointAt(0);
  return c === 0x9 || c === 0xa || c === 0xd || (c >= 0x20 && c !== 0xfffe && c !== 0xffff);
};
export const escapeXml = (value) => escapeHtml([...String(value ?? '')].filter(allowedInXml).join(''));

const ENTITIES = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", apos: "'" };

export const stripTags = (html) =>
  String(html ?? '')
    .replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&(nbsp|amp|lt|gt|quot|#39|apos);/g, (_, e) => ENTITIES[e])
    .replace(/\s+/g, ' ')
    .trim();

export function shorten(text, max = SEO_DESCRIPTION_LENGTH) {
  if (text.length <= max) return text;
  const cut = text.lastIndexOf(' ', max - 3);
  return `${text.slice(0, cut > 80 ? cut : max - 3).trimEnd()}...`;
}

export function storageUrl(pathOrUrl) {
  if (!pathOrUrl || typeof pathOrUrl !== 'string') return null;
  if (/^https?:\/\//i.test(pathOrUrl)) return pathOrUrl;
  const base = process.env.SUPABASE_URL ?? process.env.VITE_SUPABASE_URL;
  return base ? `${base.replace(/\/+$/, '')}/storage/v1/object/public/${STORAGE_BUCKET}/${pathOrUrl}` : null;
}

const fieldFor = (name, lang) => (lang === 'en' ? `${name}en` : name);

/** Tytul, opis, tresc i slowa kluczowe artykulu w danym jezyku (null, gdy brak wersji). */
export function articleText(row, lang) {
  const title = String(row?.[fieldFor('title', lang)] ?? '').trim();
  const body = stripTags(row?.[fieldFor('content', lang)]);
  if (!title || !body) return null;
  const subtitle = String(row[fieldFor('subtitle', lang)] ?? '').trim();
  const keywords = Array.isArray(row[fieldFor('keywords', lang)]) ? row[fieldFor('keywords', lang)] : [];
  return {
    title,
    subtitle,
    body,
    description: subtitle || shorten(body),
    keywords: keywords.filter((k) => typeof k === 'string' && k.trim()).map((k) => k.trim()),
  };
}

/**
 * Okladka do podgladow linkow: plik JPEG 1200x630 przygotowany w panelu (ogimage),
 * a dla starszych artykulow pierwszy obraz. Alt w jezyku strony.
 */
export function coverImage(row, lang) {
  const paths = Array.isArray(row?.imgurl) ? row.imgurl : row?.imgurl ? [row.imgurl] : [];
  const meta = Array.isArray(row?.imgmeta) ? (row.imgmeta[0] ?? {}) : {};
  const alt = meta.decorative ? '' : String((lang === 'en' && meta.alten) || meta.alt || '').trim();

  const og = storageUrl(row?.ogimage);
  if (og) return { url: og, type: 'image/jpeg', ...OG_IMAGE_SIZE, alt };

  const first = storageUrl(paths[0]);
  if (!first) return null;
  const ext = String(paths[0]).split('.').pop().toLowerCase();
  const type = {
    jpg: 'image/jpeg',
    jpeg: 'image/jpeg',
    png: 'image/png',
    webp: 'image/webp',
    avif: 'image/avif',
  }[ext];
  const size =
    Number.isInteger(meta.width) && Number.isInteger(meta.height)
      ? { width: meta.width, height: meta.height }
      : {};
  return { url: first, type, ...size, alt };
}

export const articleUrl = (lang, id) => `${SITE_URL}/${lang}/aktualnosci/${id}`;
export const feedUrl = (lang) => `${SITE_URL}/${lang}/rss.xml`;
