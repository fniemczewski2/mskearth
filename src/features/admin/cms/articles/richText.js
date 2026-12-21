// Funkcje pomocnicze edytora tresci (bez Reacta i Tiptap, testowane w richText.test.js).

/** Dozwolone adresy linkow: http(s), mailto, tel i sciezki wzgledne w serwisie (zgodnie z sanitize.js). */
export function isSafeHref(href) {
  const v = String(href ?? '').trim();
  if (!v) return false;
  if (/^\/(?!\/)/.test(v)) return true;
  if (/^(mailto|tel):\S+$/i.test(v)) return true;
  try {
    const url = new URL(v);
    return (url.protocol === 'https:' || url.protocol === 'http:') && Boolean(url.hostname);
  } catch {
    return false;
  }
}

/** "msk.earth/x" -> "https://msk.earth/x"; pozostale wartosci bez zmian. */
export function normalizeHref(href) {
  const v = String(href ?? '').trim();
  if (/^[a-z0-9-]+(\.[a-z0-9-]+)+(\/|$)/i.test(v)) return `https://${v}`;
  return v;
}

/**
 * Czysci HTML wklejany z Worda, Google Docs i stron WWW: komentarze warunkowe, style,
 * meta, obrazy (obrazy dodaje sie w sekcji "Obrazy") i atrybuty prezentacyjne.
 * Pozostale tagi i tak filtruje schemat edytora.
 */
export function cleanPastedHtml(html) {
  const doc = new DOMParser().parseFromString(String(html ?? ''), 'text/html');
  doc
    .querySelectorAll('style, meta, link, script, title, img, picture, svg, o\\:p')
    .forEach((n) => n.remove());

  const walker = doc.createTreeWalker(doc.body, NodeFilter.SHOW_COMMENT);
  const comments = [];
  while (walker.nextNode()) comments.push(walker.currentNode);
  comments.forEach((c) => c.remove());

  doc.body.querySelectorAll('*').forEach((el) => {
    for (const attr of [...el.attributes]) {
      const name = attr.name.toLowerCase();
      // "style" z font-weight zostaje: Google Docs oznacza nim pogrubienia, a caly wklejony
      // tekst owija w <b style="font-weight:normal">, ktorego nie wolno uznac za pogrubienie.
      const keepStyle = name === 'style' && /font-weight/i.test(attr.value);
      if (name === 'href' || keepStyle) continue;
      el.removeAttribute(attr.name);
    }
  });
  return doc.body.innerHTML;
}

/** Pusty dokument edytora ("<p></p>") zapisujemy jako pusty tekst, bez pustych akapitow na koncu. */
export function normalizeEditorHtml(html) {
  // Edytor dodaje pusty akapit na koncu dokumentu (rozszerzenie trailingNode) - nie zapisujemy go.
  const v = String(html ?? '')
    .trim()
    .replace(/(<p>(\s|<br\s*\/?>)*<\/p>)+$/i, '');
  return v.trim();
}
