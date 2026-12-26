import { ARTICLE_EDITOR } from '../../../../shared/config/site.js';
// Logika listy obrazow artykulu niezalezna od Reacta (testowana w articleImages.test.js).

export const MAX_IMAGES = ARTICLE_EDITOR.maxImages;
export const ARTICLE_IMAGE_PREFIX = 'articles';

let seq = 0;
const nextKey = () => `img-${Date.now().toString(36)}-${(seq += 1)}`;

const str = (v) => (typeof v === 'string' ? v : '');
const dim = (v) => (Number.isInteger(v) && v > 0 && v <= 20000 ? v : undefined);

/** Metadane jednego obrazu w kolumnie articles.imgmeta (ta sama kolejnosc co imgurl). */
export function normalizeMeta(meta, fallbackAlt = '') {
  const m = meta && typeof meta === 'object' ? meta : {};
  return {
    alt: str(m.alt) || str(fallbackAlt),
    alten: str(m.alten),
    caption: str(m.caption),
    captionen: str(m.captionen),
    decorative: m.decorative === true,
    width: dim(m.width),
    height: dim(m.height),
  };
}

/** Pozycje edytora z zapisanego wiersza: sciezka w Storage, publiczny URL i metadane. */
export function itemsFromRow(row) {
  const paths = Array.isArray(row?.imgPaths) ? row.imgPaths : [];
  const urls = Array.isArray(row?.imgurl) ? row.imgurl : [];
  const meta = Array.isArray(row?.imgmeta) ? row.imgmeta : [];
  return paths.map((path, i) => ({
    key: nextKey(),
    path,
    previewUrl: urls[i] ?? '',
    ...normalizeMeta(meta[i], row?.imgalt),
  }));
}

/** Nowa pozycja z pliku wybranego na dysku (wysylana dopiero przy zapisie artykulu). */
export function itemFromFile(file, previewUrl) {
  return {
    key: nextKey(),
    path: null,
    file,
    sourceFile: file,
    crop: null,
    previewUrl,
    ...normalizeMeta(null),
  };
}

/** Pozycje do szkicu: tylko obrazy juz zapisane w Storage (plikow lokalnych nie da sie zapisac). */
export function draftableItems(items) {
  return items
    .filter((it) => it.path && !it.crop)
    .map(({ path, previewUrl, alt, alten, caption, captionen, decorative, width, height }) => ({
      path,
      previewUrl,
      alt,
      alten,
      caption,
      captionen,
      decorative,
      width,
      height,
    }));
}

export function itemsFromDraft(list) {
  return (Array.isArray(list) ? list : [])
    .filter((it) => typeof it?.path === 'string' && it.path)
    .map((it) => ({
      key: nextKey(),
      path: it.path,
      previewUrl: str(it.previewUrl),
      ...normalizeMeta(it),
    }));
}

export function moveItem(items, index, delta) {
  const target = index + delta;
  if (index < 0 || index >= items.length || target < 0 || target >= items.length) return items;
  const next = items.slice();
  const [moved] = next.splice(index, 1);
  next.splice(target, 0, moved);
  return next;
}

/** Bledy walidacji: indeks obrazu -> komunikat. Alt jest wymagany, chyba ze obraz jest dekoracyjny. */
export function validateItems(items) {
  const errors = {};
  if (items.length > MAX_IMAGES) errors.list = `Maksymalnie ${MAX_IMAGES} obrazów w artykule.`;
  items.forEach((it, i) => {
    if (!it.decorative && !it.alt.trim()) {
      errors[i] = `Obraz ${i + 1}: dodaj tekst alternatywny albo oznacz obraz jako dekoracyjny.`;
    }
  });
  return errors;
}

/** Kolumny imgurl/imgmeta/imgalt po wyslaniu plikow: `paths[i]` to sciezka obrazu `items[i]`. */
export function imageColumns(items, paths) {
  const imgmeta = items.map((it) => {
    const meta = {
      alt: it.decorative ? '' : it.alt.trim(),
      alten: it.decorative ? '' : it.alten.trim(),
      caption: it.caption.trim(),
      captionen: it.captionen.trim(),
      decorative: Boolean(it.decorative),
    };
    // Wymiary pozwalaja przegladarce zarezerwowac miejsce na obraz (mniejsze przesuniecia ukladu).
    if (dim(it.width) && dim(it.height)) Object.assign(meta, { width: it.width, height: it.height });
    return meta;
  });
  return {
    imgurl: paths,
    imgmeta,
    // Stara kolumna z jednym altem: alt okladki, dla zgodnosci ze starszym kodem.
    imgalt: imgmeta[0]?.alt ?? '',
  };
}

/** Sciezki, ktore byly w artykule, a po zapisie juz nie sa uzywane (do usuniecia ze Storage). */
export function removedPaths(before, after) {
  const keep = new Set(after);
  return [...new Set(before)].filter((p) => p && !keep.has(p));
}

/** Tylko pliki artykulow: inne katalogi wspolnego bucketu nie sa nigdy usuwane z tego miejsca. */
export function articleFilePaths(paths) {
  return (paths ?? []).filter(
    (p) => typeof p === 'string' && p.startsWith(`${ARTICLE_IMAGE_PREFIX}/`) && !p.includes('..')
  );
}
