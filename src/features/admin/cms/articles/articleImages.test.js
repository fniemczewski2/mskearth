import { describe, expect, it } from 'vitest';

import {
  articleFilePaths,
  draftableItems,
  imageColumns,
  itemFromFile,
  itemsFromDraft,
  itemsFromRow,
  moveItem,
  normalizeMeta,
  removedPaths,
  validateItems,
} from './articleImages.js';

const row = {
  imgPaths: ['articles/a.webp', 'articles/b.webp'],
  imgurl: ['https://x.supabase.co/a.webp', 'https://x.supabase.co/b.webp'],
  imgmeta: [{ alt: 'Marsz', caption: 'Fot. MSK', width: 1600, height: 900 }],
  imgalt: 'Stary alt',
};

describe('articleImages', () => {
  it('czyta metadane z wiersza, a brakujace uzupelnia starym altem', () => {
    const items = itemsFromRow(row);
    expect(items).toHaveLength(2);
    expect(items[0]).toMatchObject({
      path: 'articles/a.webp',
      alt: 'Marsz',
      caption: 'Fot. MSK',
      width: 1600,
    });
    expect(items[1]).toMatchObject({ path: 'articles/b.webp', alt: 'Stary alt', decorative: false });
    expect(items[0].key).not.toBe(items[1].key);
  });

  it('odrzuca bledne wymiary i typy', () => {
    expect(normalizeMeta({ alt: 5, width: -1, height: 1.5, decorative: 'tak' })).toEqual({
      alt: '',
      alten: '',
      caption: '',
      captionen: '',
      decorative: false,
      width: undefined,
      height: undefined,
    });
  });

  it('zmienia kolejnosc i ignoruje ruch poza liste', () => {
    const list = ['a', 'b', 'c'];
    expect(moveItem(list, 0, 1)).toEqual(['b', 'a', 'c']);
    expect(moveItem(list, 2, -2)).toEqual(['c', 'a', 'b']);
    expect(moveItem(list, 0, -1)).toBe(list);
    expect(moveItem(list, 2, 1)).toBe(list);
  });

  it('wymaga altu, chyba ze obraz jest dekoracyjny', () => {
    const items = itemsFromRow(row);
    items[1].alt = ' ';
    expect(validateItems(items)).toEqual({ 1: expect.stringContaining('Obraz 2') });
    items[1].decorative = true;
    expect(validateItems(items)).toEqual({});
  });

  it('buduje kolumny imgurl/imgmeta/imgalt w kolejnosci listy', () => {
    const items = itemsFromRow(row);
    items[1] = { ...items[1], decorative: true, alt: 'nie zapisze sie', caption: ' Podpis ' };
    const cols = imageColumns([items[1], items[0]], ['articles/b.webp', 'articles/a.webp']);
    expect(cols.imgurl).toEqual(['articles/b.webp', 'articles/a.webp']);
    expect(cols.imgmeta[0]).toEqual({
      alt: '',
      alten: '',
      caption: 'Podpis',
      captionen: '',
      decorative: true,
    });
    expect(cols.imgmeta[1]).toMatchObject({ alt: 'Marsz', width: 1600, height: 900 });
    expect(cols.imgalt).toBe('');
  });

  it('wskazuje pliki do usuniecia tylko z katalogu articles/', () => {
    expect(removedPaths(['articles/a', 'articles/b', 'articles/a'], ['articles/b'])).toEqual(['articles/a']);
    expect(articleFilePaths(['articles/a.webp', 'cities/x.webp', 'articles/../cities/x', null])).toEqual([
      'articles/a.webp',
    ]);
  });

  it('do szkicu trafiaja tylko obrazy zapisane w Storage', () => {
    const items = [...itemsFromRow(row), itemFromFile(new Blob(['x']), 'blob:1')];
    items[0] = { ...items[0], crop: { area: {} } };
    const draft = draftableItems(items);
    expect(draft.map((d) => d.path)).toEqual(['articles/b.webp']);
    expect(itemsFromDraft([...draft, { path: '' }, null])).toHaveLength(1);
  });
});
