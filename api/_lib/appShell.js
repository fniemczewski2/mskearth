import { readFile } from 'node:fs/promises';
import path from 'node:path';

import { SITE_HOST } from '../../src/shared/config/site.js';
import { APP_SHELL } from './config.js';

const cache = new Map();

const looksLikeApp = (html) => html.includes('id="root"') && html.includes('<script type="module"');

// Host z naglowka trafia do fetch, dlatego dozwolone sa tylko wlasna domena i wdrozenia Vercela.
const isTrustedHost = (host) => host === SITE_HOST || /^[a-z0-9-]+\.vercel\.app$/.test(host);

/**
 * Zbudowany index.html: z paczki funkcji (includeFiles w vercel.json), a gdy go tam nie ma,
 * pobrany z tego samego wdrozenia. Zwraca null, gdy oba sposoby zawioda.
 */
export async function loadAppShell(host) {
  const hit = cache.get(host);
  if (hit && Date.now() - hit.at < APP_SHELL.cacheMs) return hit.html;

  let html = await readFile(path.join(process.cwd(), 'dist', 'index.html'), 'utf8').catch(() => null);
  if (!html && isTrustedHost(host ?? '')) {
    html = await fetch(`https://${host}/`, { signal: AbortSignal.timeout(APP_SHELL.timeoutMs) })
      .then((res) => (res.ok ? res.text() : null))
      .catch(() => null);
  }
  if (!html || !looksLikeApp(html)) return null;

  cache.set(host, { html, at: Date.now() });
  return html;
}

const PAGE_TAGS = [
  /<title>[\s\S]*?<\/title>\s*/gi,
  /<meta\s[^>]*(?:name|property)="(?:description|keywords|og:[^"]*|article:[^"]*|twitter:[^"]*)"[^>]*>\s*/gi,
  /<link\s[^>]*rel="canonical"[^>]*>\s*/gi,
  /<link\s[^>]*type="application\/rss\+xml"[^>]*>\s*/gi,
];

/** Podmienia w index.html metadane strony glownej na metadane danej strony. */
export function injectMeta(html, { lang, head, noscript, noindex = false }) {
  let out = html;
  for (const re of PAGE_TAGS) out = out.replace(re, '');
  if (noindex) out = out.replace(/<meta\s[^>]*name="robots"[^>]*>\s*/gi, '');
  // Funkcje zamiast tekstu: "$" w tytule artykulu nie jest wtedy traktowany jako wzorzec replace.
  return out
    .replace(/<html lang="[^"]*"/i, () => `<html lang="${lang}"`)
    .replace(/<\/head>/i, () => `${head}\n</head>`)
    .replace(/<noscript>[\s\S]*?<\/noscript>/i, (m) => `<noscript>${noscript}</noscript>${m}`);
}
