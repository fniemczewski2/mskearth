import { supabase, toPublicUrl } from '../../../services/supabaseClient.js';
import { ADMIN_PAGE_SIZE, NEWS_PAGE_SIZE, STORAGE_BUCKET } from '../../../shared/config/site.js';
import { articleFilePaths, normalizeMeta } from '../../admin/cms/articles/articleImages.js';

const PUBLIC_COLUMNS = `
  id, title, subtitle, content,
  titleen, subtitleen, contenten,
  imgurl, imgalt, imgmeta, ogimage, keywords, keywordsen, author, created, published,
  sourcelink, sourcetext, pinned
`;

const ADMIN_COLUMNS = `${PUBLIC_COLUMNS}, accepted, updated`;

function mapArticleRow(a) {
  if (!a) return null;
  const paths = Array.isArray(a.imgurl) ? a.imgurl : a.imgurl ? [a.imgurl] : [];
  const meta = Array.isArray(a.imgmeta) ? a.imgmeta : [];
  const urls = paths.map((p) => toPublicUrl(p));
  return {
    ...a,
    imgPaths: paths,
    imgurl: urls.filter(Boolean),
    ogimagePath: a.ogimage ?? null,
    ogimageUrl: a.ogimage ? toPublicUrl(a.ogimage) : '',
    keywords: Array.isArray(a.keywords) ? a.keywords : [],
    keywordsen: Array.isArray(a.keywordsen) ? a.keywordsen : [],
    imgmeta: paths.map((_, i) => normalizeMeta(meta[i], a.imgalt)),
    // Obrazy do wyswietlenia: adres i metadane w tej samej kolejnosci.
    images: paths
      .map((_, i) => ({ url: urls[i], ...normalizeMeta(meta[i], a.imgalt) }))
      .filter((img) => img.url),
  };
}

/** Lista na strone aktualnosci: tylko opublikowane, bez przyszlych dat. */
export async function fetchPublishedArticles({ limit = NEWS_PAGE_SIZE, offset = 0 } = {}) {
  const { data, error } = await supabase
    .from('articles')
    .select(
      'id, title, subtitle, content, titleen, subtitleen, contenten, imgurl, imgalt, imgmeta, published, pinned'
    )
    .eq('accepted', true)
    .not('published', 'is', null)
    .lte('published', new Date().toISOString())
    .order('pinned', { ascending: false })
    .order('published', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) throw error;
  return (data ?? []).map(mapArticleRow);
}

export async function getPublishedArticleById(id) {
  const { data, error } = await supabase
    .from('articles')
    .select(PUBLIC_COLUMNS)
    .eq('id', id)
    .eq('accepted', true)
    .not('published', 'is', null)
    .lte('published', new Date().toISOString())
    .maybeSingle();

  if (error) throw error;
  return mapArticleRow(data);
}

/** Strona listy w panelu: najnowsze wpisy, takze nieopublikowane. */
export async function fetchArticles({ limit = ADMIN_PAGE_SIZE, offset = 0 } = {}) {
  const { data, error } = await supabase
    .from('articles')
    .select(ADMIN_COLUMNS)
    .order('created', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error) throw error;
  return (data ?? []).map(mapArticleRow);
}

class ArticleConflictError extends Error {
  constructor() {
    super(
      'Ktoś zmienił ten artykuł po otwarciu go do edycji. Twoje zmiany są w szkicu tej przeglądarki: ' +
        'odśwież listę, otwórz artykuł ponownie i przywróć szkic albo przenieś zmiany ręcznie.'
    );
    this.name = 'ArticleConflictError';
  }
}

export async function createArticle(payload) {
  const { data, error } = await supabase.from('articles').insert(payload).select('id, updated').single();
  if (error) throw error;
  return data;
}

/**
 * Zapis z kontrola konfliktu: aktualizuje wiersz tylko wtedy, gdy kolumna `updated`
 * ma nadal wartosc z chwili otwarcia formularza.
 */
export async function updateArticle(id, payload, expectedUpdated) {
  let query = supabase.from('articles').update(payload).eq('id', id);
  query = expectedUpdated ? query.eq('updated', expectedUpdated) : query;
  const { data, error } = await query.select('id, updated');
  if (error) throw error;
  if (!data?.length) throw new ArticleConflictError();
  return data[0];
}

/** Usuwa pliki artykulow ze Storage (tylko katalog articles/). Bledy nie przerywaja zapisu. */
export async function removeArticleFiles(paths) {
  const list = articleFilePaths(paths);
  if (!list.length) return { removed: 0, error: null };
  const { data, error } = await supabase.storage.from(STORAGE_BUCKET).remove(list);
  return { removed: data?.length ?? 0, error };
}

export async function deleteArticle(id, paths = []) {
  const { error } = await supabase.from('articles').delete().eq('id', id);
  if (error) throw error;
  return removeArticleFiles(paths);
}

/**
 * Przelacza pole logiczne tylko wtedy, gdy w bazie nadal jest wartosc widziana przez administratora.
 * Dwie osoby klikajace jednoczesnie nie nadpisza sobie zmian.
 */
async function toggleFlag(id, column, current) {
  const { data, error } = await supabase
    .from('articles')
    .update({ [column]: !current })
    .eq('id', id)
    .eq(column, Boolean(current))
    .select('id, updated, accepted, pinned');
  if (error) throw error;
  if (!data?.length)
    throw new Error('Artykuł został w międzyczasie zmieniony. Odśwież listę i spróbuj ponownie.');
  return data[0];
}

export const toggleAccept = (id, current) => toggleFlag(id, 'accepted', current);
export const togglePinned = (id, current) => toggleFlag(id, 'pinned', current);
