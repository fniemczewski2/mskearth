import { describe, expect, it } from 'vitest';

import { cleanPastedHtml, isSafeHref, normalizeEditorHtml, normalizeHref } from './richText.js';

describe('isSafeHref', () => {
  it('przepuszcza http(s), mailto, tel i sciezki w serwisie', () => {
    for (const ok of [
      'https://msk.earth',
      'http://example.org/a?b=1',
      'mailto:a@b.pl',
      'tel:+48123',
      '/pl/kontakt',
    ]) {
      expect(isSafeHref(ok)).toBe(true);
    }
  });
  it('odrzuca niebezpieczne i niepelne adresy', () => {
    for (const bad of ['javascript:alert(1)', 'data:text/html,x', '//evil.com', 'ftp://x', '', 'https://']) {
      expect(isSafeHref(bad)).toBe(false);
    }
  });
  it('uzupelnia brakujacy protokol', () => {
    expect(normalizeHref('msk.earth/pl')).toBe('https://msk.earth/pl');
    expect(normalizeHref('/pl')).toBe('/pl');
  });
});

describe('cleanPastedHtml', () => {
  it('usuwa style, komentarze Worda, obrazy i atrybuty', () => {
    const html =
      '<!--[if gte mso 9]><xml></xml><![endif]--><style>p{}</style><p class="MsoNormal" style="color:red">Tekst <img src="x.png"><a href="https://a.pl" onclick="x()">link</a></p>';
    expect(cleanPastedHtml(html)).toBe('<p>Tekst <a href="https://a.pl">link</a></p>');
  });
  it('zachowuje font-weight z Google Docs', () => {
    const html =
      '<b style="font-weight:normal;" id="docs-internal-guid-1"><span style="font-weight:700">B</span></b>';
    expect(cleanPastedHtml(html)).toBe(
      '<b style="font-weight:normal;"><span style="font-weight:700">B</span></b>'
    );
  });
});

describe('normalizeEditorHtml', () => {
  it('pusty dokument zapisuje jako pusty tekst', () => {
    expect(normalizeEditorHtml('<p></p>')).toBe('');
    expect(normalizeEditorHtml('<p><br></p><p></p>')).toBe('');
    expect(normalizeEditorHtml('<p>a</p>')).toBe('<p>a</p>');
    expect(normalizeEditorHtml('<h3>a</h3><hr><p></p>')).toBe('<h3>a</h3><hr>');
    expect(normalizeEditorHtml('<p></p><p>a</p>')).toBe('<p></p><p>a</p>');
  });
});
