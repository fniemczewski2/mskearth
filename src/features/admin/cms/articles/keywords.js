// Slowa kluczowe artykulu: wpisywane po przecinku, zapisywane jako tablica tekstow.

import { ARTICLE_EDITOR } from '../../../../shared/config/site.js';

export const MAX_KEYWORDS = ARTICLE_EDITOR.maxKeywords;
const MAX_KEYWORD_LENGTH = ARTICLE_EDITOR.maxKeywordLength;

/** "klimat, Poznań;  strajk" -> ['klimat', 'Poznań', 'strajk'] (bez duplikatow, bez pustych). */
export function parseKeywords(text) {
  const seen = new Set();
  const list = [];
  for (const raw of String(text ?? '').split(/[,;\n]/)) {
    const k = raw.replace(/\s+/g, ' ').trim().replace(/^#/, '');
    if (!k) continue;
    const key = k.toLocaleLowerCase('pl');
    if (seen.has(key)) continue;
    seen.add(key);
    list.push(k);
  }
  return list;
}

export const formatKeywords = (list) => (Array.isArray(list) ? list.join(', ') : '');

/** Komunikat bledu albo pusty tekst. */
export function keywordsError(list, label = 'Słowa kluczowe') {
  if (list.length > MAX_KEYWORDS) return `${label}: maksymalnie ${MAX_KEYWORDS} (jest ${list.length}).`;
  const long = list.find((k) => [...k].length > MAX_KEYWORD_LENGTH);
  if (long) return `${label}: „${long.slice(0, 20)}…” ma ponad ${MAX_KEYWORD_LENGTH} znaków.`;
  return '';
}
