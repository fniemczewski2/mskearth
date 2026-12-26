import { Suspense, lazy, useEffect, useId, useMemo, useRef, useState } from 'react';
import PropTypes from 'prop-types';

import { ADMIN_PAGE_SIZE, ARTICLE_EDITOR } from '../../../shared/config/site.js';
import useAdminUser from '../useAdminUser.js';
import {
  fetchArticles,
  createArticle,
  updateArticle,
  deleteArticle,
  removeArticleFiles,
  toggleAccept,
  togglePinned,
} from '../../news/db/article.js';
import { uploadFile } from '../../../services/storage/useUploadFiles.js';
import { useConfirm } from '../../../shared/components/ConfirmDialog.jsx';
import ImageManager from './articles/ImageManager.jsx';
import ArticlePreview from './articles/ArticlePreview.jsx';
import {
  ARTICLE_IMAGE_PREFIX,
  articleFilePaths,
  draftableItems,
  imageColumns,
  itemsFromDraft,
  itemsFromRow,
  removedPaths,
  validateItems,
} from './articles/articleImages.js';
import { fetchImageBlob, makeOgImage, prepareUpload } from './articles/imageProcessing.js';
import { MAX_KEYWORDS, formatKeywords, keywordsError, parseKeywords } from './articles/keywords.js';
import {
  clearDraft,
  fromLocalInput,
  loadDraft,
  pruneDrafts,
  saveDraft,
  toLocalInput,
} from './articles/articleDraft.js';
import { isSafeHref } from './articles/richText.js';
import './articles/articles.css';
import Skeleton from '../../../shared/components/Skeleton.jsx';

// Edytor (Tiptap/ProseMirror) w osobnym pliku ladowanym dopiero w panelu artykulow.
const RichTextEditor = lazy(() => import('./articles/RichTextEditor.jsx'));

// Orientacyjne dlugosci: Google skraca tytuly i opisy w wynikach wyszukiwania (wedlug szerokosci w pikselach),
// a strona artykulu tnie opis z tresci na 155 znakach.

const TEXT_FIELDS = [
  'title',
  'subtitle',
  'content',
  'titleen',
  'subtitleen',
  'contenten',
  'author',
  'sourcelink',
  'sourcetext',
];

const emptyForm = {
  title: '',
  subtitle: '',
  content: '',
  titleen: '',
  subtitleen: '',
  contenten: '',
  author: '',
  sourcelink: '',
  sourcetext: '',
  keywords: '',
  keywordsen: '',
  accepted: false,
  published: null,
  pinned: false,
};

// Data publikacji liczona w chwili tworzenia formularza, nie przy zaladowaniu modulu.
const freshForm = (author = '') => ({ ...emptyForm, author, published: new Date().toISOString() });

function formFromRow(row, fallbackAuthor) {
  const form = { ...emptyForm };
  TEXT_FIELDS.forEach((k) => {
    form[k] = row[k] || '';
  });
  form.author = row.author || fallbackAuthor || '';
  form.keywords = formatKeywords(row.keywords);
  form.keywordsen = formatKeywords(row.keywordsen);
  form.accepted = Boolean(row.accepted);
  form.pinned = Boolean(row.pinned);
  form.published = row.published ?? null;
  return form;
}

const draftData = (form, images) => ({ form, images: draftableItems(images) });

// Porownanie szkicu z zapisana wersja: bez autora i daty, ktore formularz uzupelnia sam.
function sameContent(a, b) {
  const strip = (d) => ({ ...d, form: { ...d?.form, author: undefined, published: undefined } });
  return JSON.stringify(strip(a)) === JSON.stringify(strip(b));
}

function fmt(d) {
  const date = d ? new Date(d) : null;
  return date ? date.toLocaleString('pl-PL', { dateStyle: 'short', timeStyle: 'short' }) : '-';
}

function statusOf(row, now = Date.now()) {
  if (!row.published) return 'Szkic';
  const at = Date.parse(row.published);
  const when = fmt(row.published);
  if (!row.accepted) return `Do akceptacji (${when})`;
  return at > now ? `Zaplanowany: ${when}` : `Opublikowany: ${when}`;
}

function CharCount({ id, value, hint }) {
  const n = [...(value ?? '')].length;
  const over = n > hint;
  return (
    <span id={id} className={`cms-counter${over ? ' is-over' : ''}`}>
      {n}/{hint} znaków{over ? ' - wyszukiwarki mogą skrócić ten tekst' : ''}
    </span>
  );
}

CharCount.propTypes = {
  id: PropTypes.string.isRequired,
  value: PropTypes.string,
  hint: PropTypes.number.isRequired,
};

function KeywordsField({ id, label, value, onChange, lang }) {
  const list = parseKeywords(value);
  const error = keywordsError(list, label);
  return (
    <div className="cms-labelWrap">
      <label className="cms-label" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className="cms-input"
        lang={lang}
        value={value}
        placeholder={lang === 'en' ? 'climate strike, Poznań, youth' : 'strajk klimatyczny, Poznań, młodzież'}
        aria-describedby={`${id}-help`}
        aria-invalid={error ? 'true' : undefined}
        onChange={(e) => onChange(e.target.value)}
      />
      <span id={`${id}-help`} className={`cms-counter${error ? ' is-over' : ''}`}>
        {error || `${list.length}/${MAX_KEYWORDS} - oddziel przecinkami`}
      </span>
      {list.length > 0 && !error && (
        <ul className="cms-keywordList" aria-label={`${label}: podgląd`}>
          {list.map((k) => (
            <li key={k}>{k}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

KeywordsField.propTypes = {
  id: PropTypes.string.isRequired,
  label: PropTypes.string.isRequired,
  value: PropTypes.string.isRequired,
  onChange: PropTypes.func.isRequired,
  lang: PropTypes.string,
};

export default function ArticlesCMS() {
  const uid = useId();
  const { confirm, dialog } = useConfirm();
  const user = useAdminUser();
  const formRef = useRef(null);

  const [rows, setRows] = useState([]);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [formErr, setFormErr] = useState('');
  const [notice, setNotice] = useState('');
  const [hasMore, setHasMore] = useState(false);

  const [editingId, setEditingId] = useState(null);
  const [baseUpdated, setBaseUpdated] = useState(null);
  const [originalPaths, setOriginalPaths] = useState([]);
  const [baseOg, setBaseOg] = useState(null);
  const [form, setForm] = useState(() => freshForm());
  const [images, setImages] = useState([]);
  const [imageErrors, setImageErrors] = useState({});
  const [saved, setSaved] = useState(() => draftData(freshForm(), []));
  const [draftOffer, setDraftOffer] = useState(null);
  const [draftStatus, setDraftStatus] = useState('');
  const [showPreview, setShowPreview] = useState(false);
  const [saving, setSaving] = useState(false);
  const [progress, setProgress] = useState('');

  const setField = (key) => (e) => setForm((f) => ({ ...f, [key]: e.target.value }));

  // Wczytuje pierwsze `count` wierszy; "Wczytaj więcej" zwieksza liczbe o kolejna strone.
  const load = async (count = Math.max(rows.length, ADMIN_PAGE_SIZE)) => {
    setLoading(true);
    try {
      const list = await fetchArticles({ limit: count + 1 });
      setHasMore(list.length > count);
      setRows(list.slice(0, count));
    } catch (e) {
      setErr(e?.message || String(e));
    } finally {
      setLoading(false);
    }
  };

  const offerDraft = (id, savedData, rowUpdated) => {
    const draft = loadDraft(id);
    const stale = draft && rowUpdated && Date.parse(draft.savedAt) < Date.parse(rowUpdated);
    if (!draft || stale || sameContent(draft.data, savedData)) {
      if (stale) clearDraft(id);
      setDraftOffer(null);
      return;
    }
    setDraftOffer(draft);
  };

  useEffect(() => {
    pruneDrafts();
    load(ADMIN_PAGE_SIZE);
    offerDraft(null, draftData(freshForm(), []), null);
    // Jednorazowe wczytanie po zamontowaniu; load zalezy od biezacego stanu listy.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Autor nowego artykulu: e-mail zalogowanej osoby, gdy sesja wczyta sie po otwarciu panelu.
  useEffect(() => {
    if (!editingId && user?.email) setForm((f) => (f.author ? f : { ...f, author: user.email }));
  }, [user?.email, editingId]);

  const current = useMemo(() => draftData(form, images), [form, images]);
  const dirty = !sameContent(current, saved) || form.published !== saved.form.published;

  // Autozapis szkicu w tej przegladarce (tekst i zapisane juz obrazy; nowe pliki nie).
  useEffect(() => {
    if (!dirty || draftOffer) return undefined;
    const t = setTimeout(() => {
      if (saveDraft(editingId, current)) {
        setDraftStatus(`Szkic zapisany w tej przeglądarce o ${new Date().toLocaleTimeString('pl-PL')}.`);
      }
    }, ARTICLE_EDITOR.draftDelayMs);
    return () => clearTimeout(t);
  }, [current, dirty, editingId, draftOffer]);

  const resetEditor = (id, nextForm, nextImages, rowUpdated, ogPath = null) => {
    setEditingId(id);
    setBaseOg(ogPath);
    setBaseUpdated(rowUpdated ?? null);
    setForm(nextForm);
    setImages(nextImages);
    setOriginalPaths(nextImages.map((it) => it.path).filter(Boolean));
    setImageErrors({});
    setFormErr('');
    setDraftStatus('');
    setProgress('');
    const snapshot = draftData(nextForm, nextImages);
    setSaved(snapshot);
    offerDraft(id, snapshot, rowUpdated);
  };

  const startCreate = () => resetEditor(null, freshForm(user?.email || ''), [], null);

  const startEdit = (row) => {
    setErr('');
    setFormErr('');
    setNotice('');
    resetEditor(row.id, formFromRow(row, user?.email), itemsFromRow(row), row.updated, row.ogimagePath);
    requestAnimationFrame(() => formRef.current?.querySelector('input')?.focus());
  };

  const cancelEdit = async () => {
    if (
      dirty &&
      !(await confirm('Odrzucić niezapisane zmiany? Szkic w tej przeglądarce zostanie usunięty.'))
    ) {
      return;
    }
    clearDraft(editingId);
    startCreate();
  };

  const restoreDraft = () => {
    const { form: f, images: imgs } = draftOffer.data;
    setForm((prev) => ({ ...prev, ...f }));
    setImages(itemsFromDraft(imgs));
    setDraftOffer(null);
    setDraftStatus(
      'Przywrócono szkic. Nowe zdjęcia, które nie zostały wtedy zapisane, trzeba dodać ponownie.'
    );
  };

  const discardDraft = () => {
    clearDraft(editingId);
    setDraftOffer(null);
  };

  async function handleSubmit(e) {
    e.preventDefault();
    setFormErr('');
    setNotice('');

    const imgErrors = validateItems(images);
    setImageErrors(imgErrors);
    if (Object.keys(imgErrors).length) {
      setFormErr('Popraw opisy obrazów zaznaczone poniżej.');
      requestAnimationFrame(() => formRef.current?.querySelector('[aria-invalid="true"]')?.focus());
      return;
    }
    const keywords = parseKeywords(form.keywords);
    const keywordsen = parseKeywords(form.keywordsen);
    const kwError = keywordsError(keywords) || keywordsError(keywordsen, 'Słowa kluczowe (EN)');
    if (kwError) {
      setFormErr(kwError);
      return;
    }
    if (form.sourcelink.trim() && !isSafeHref(form.sourcelink.trim())) {
      setFormErr('Link do źródła musi zaczynać się od https://.');
      return;
    }

    setSaving(true);
    const uploaded = [];
    try {
      const paths = [];
      const finalItems = [];
      const processed = new Map();
      for (const [i, it] of images.entries()) {
        if (it.path) {
          paths.push(it.path);
          finalItems.push(it);
          continue;
        }
        setProgress(`Przygotowywanie i wysyłanie obrazu ${i + 1} z ${images.length}…`);
        const { file, width, height } = await prepareUpload(it.sourceFile ?? it.file, it.crop?.area ?? null);
        const path = await uploadFile(file, { prefix: ARTICLE_IMAGE_PREFIX });
        uploaded.push(path);
        paths.push(path);
        processed.set(i, file);
        finalItems.push({ ...it, width, height });
      }

      // Okladka do podgladow linkow: JPEG 1200x630 z pierwszego obrazu, tworzona przy zmianie okladki.
      let ogimage = paths.length ? baseOg : null;
      let ogWarning = '';
      if (paths.length && (paths[0] !== originalPaths[0] || !baseOg)) {
        setProgress('Przygotowywanie okładki do udostępniania…');
        try {
          const source = processed.get(0) ?? (await fetchImageBlob(finalItems[0].previewUrl));
          const og = await makeOgImage(source);
          ogimage = await uploadFile(og.file, { prefix: ARTICLE_IMAGE_PREFIX });
          uploaded.push(ogimage);
        } catch {
          ogimage = paths[0] === originalPaths[0] ? baseOg : null;
          ogWarning =
            ' Nie udało się przygotować okładki do udostępniania - podgląd linku użyje pierwszego obrazu.';
        }
      }
      setProgress('Zapisywanie artykułu…');

      const payload = { published: form.published, accepted: form.accepted, pinned: form.pinned };
      TEXT_FIELDS.forEach((k) => {
        payload[k] = form[k];
      });
      Object.assign(payload, imageColumns(finalItems, paths), { keywords, keywordsen, ogimage });

      if (editingId) await updateArticle(editingId, payload, baseUpdated);
      else await createArticle(payload);
      uploaded.length = 0;

      clearDraft(editingId);
      const stale = removedPaths(
        [...originalPaths, baseOg].filter(Boolean),
        [...paths, ogimage].filter(Boolean)
      );
      const cleanup = await removeArticleFiles(stale);
      const expected = articleFilePaths(stale).length;
      if (cleanup.error || cleanup.removed < expected) {
        setNotice(
          `Artykuł zapisany. Nie udało się usunąć ${expected - cleanup.removed} starych plików ze Storage ` +
            '(sprawdź uprawnienia usuwania w Supabase).' +
            ogWarning
        );
      } else {
        setNotice((editingId ? 'Zapisano zmiany.' : 'Dodano artykuł.') + ogWarning);
      }
      await load();
      resetEditor(null, freshForm(user?.email || ''), [], null);
    } catch (e2) {
      // Wyslane pliki nieprzypisane do zapisanego artykulu od razu usuwamy.
      if (uploaded.length) await removeArticleFiles(uploaded);
      setFormErr(e2?.message || String(e2));
    } finally {
      setSaving(false);
      setProgress('');
    }
  }

  async function handleDelete(row) {
    if (!(await confirm('Usunąć ten artykuł razem z jego obrazami?'))) return;
    setErr('');
    setNotice('');
    try {
      const cleanup = await deleteArticle(row.id, row.imgPaths);
      clearDraft(row.id);
      const expected = articleFilePaths(row.imgPaths).length;
      if (cleanup.error || cleanup.removed < expected) {
        setNotice(`Artykuł usunięty. Nie udało się usunąć ${expected - cleanup.removed} plików ze Storage.`);
      }
      if (editingId === row.id) startCreate();
      await load();
    } catch (e) {
      setErr(e?.message || String(e));
    }
  }

  async function handleToggle(row, kind) {
    setErr('');
    try {
      const updated =
        kind === 'accept' ? await toggleAccept(row.id, row.accepted) : await togglePinned(row.id, row.pinned);
      // Przelaczenie edytowanego artykulu z listy nie moze wywolac konfliktu przy zapisie formularza.
      if (updated && editingId === row.id) {
        setBaseUpdated(updated.updated);
        setForm((f) => ({ ...f, accepted: updated.accepted, pinned: updated.pinned }));
        setSaved((s) => ({ ...s, form: { ...s.form, accepted: updated.accepted, pinned: updated.pinned } }));
      }
      await load();
    } catch (e) {
      setErr(e?.message || String(e));
    }
  }

  const publishedFuture = form.published && Date.parse(form.published) > Date.now();
  const ids = {
    title: `${uid}-title`,
    subtitle: `${uid}-subtitle`,
    titleen: `${uid}-titleen`,
    subtitleen: `${uid}-subtitleen`,
    keywords: `${uid}-keywords`,
    keywordsen: `${uid}-keywordsen`,
    published: `${uid}-published`,
    publishedHelp: `${uid}-published-help`,
  };

  return (
    <div className="cms-page">
      {dialog}
      {err && (
        <div className="cms-error" role="alert">
          {err}
        </div>
      )}
      {notice && (
        <div className="cms-notice" role="status">
          {notice}
        </div>
      )}
      {loading && rows.length === 0 ? (
        <Skeleton variant="list" count={4} />
      ) : rows.length === 0 ? (
        <div className="cms-empty">Brak artykułów.</div>
      ) : (
        <aside className="cms-card">
          <table className="cms-table">
            <thead>
              <tr>
                <th className="cms-th">Tytuł</th>
                <th className="cms-th">Autor</th>
                <th className="cms-th">Status</th>
                <th className="cms-th">Przypięty</th>
                <th className="cms-th cms-th--right">Akcje</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} aria-current={editingId === r.id ? 'true' : undefined}>
                  <td className="cms-td">
                    <div className="cms-strong">{r.title || '(bez tytułu)'}</div>
                    {r.subtitle && <div className="cms-muted">{r.subtitle}</div>}
                  </td>
                  <td className="cms-td">{r.author || '-'}</td>
                  <td className="cms-td">{statusOf(r)}</td>
                  <td className="cms-td">{r.pinned ? 'Tak' : 'Nie'}</td>
                  <td className="cms-td">
                    <div className="cms-actions">
                      <button
                        type="button"
                        className="cms-btn"
                        onClick={() => startEdit(r)}
                        aria-label={`Edytuj: ${r.title || 'bez tytułu'}`}
                      >
                        <i className="bi bi-pencil-fill" aria-hidden="true"></i>
                      </button>
                      <button
                        type="button"
                        className="cms-btn"
                        onClick={() => handleToggle(r, 'accept')}
                        aria-label={`${r.accepted ? 'Cofnij akceptację' : 'Zaakceptuj'}: ${r.title || 'bez tytułu'}`}
                      >
                        {r.accepted ? (
                          <i className="bi bi-eye-slash-fill" aria-hidden="true"></i>
                        ) : (
                          <i className="bi bi-send-check-fill" aria-hidden="true"></i>
                        )}
                      </button>
                      <button
                        type="button"
                        className="cms-btn"
                        onClick={() => handleToggle(r, 'pin')}
                        aria-label={`${r.pinned ? 'Odepnij' : 'Przypnij'}: ${r.title || 'bez tytułu'}`}
                      >
                        {r.pinned ? (
                          <i className="bi bi-pin-angle" aria-hidden="true"></i>
                        ) : (
                          <i className="bi bi-pin-fill" aria-hidden="true"></i>
                        )}
                      </button>
                      <button
                        type="button"
                        className="cms-btnDanger"
                        onClick={() => handleDelete(r)}
                        aria-label={`Usuń: ${r.title || 'bez tytułu'}`}
                      >
                        <i className="bi bi-trash-fill" aria-hidden="true"></i>
                      </button>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {hasMore && (
            <button
              type="button"
              className="cms-btn cms-gapTop"
              onClick={() => load(rows.length + ADMIN_PAGE_SIZE)}
            >
              Wczytaj więcej
            </button>
          )}
        </aside>
      )}

      <aside className="cms-card">
        <div className="cms-headingRow">
          <h2 className="cms-heading">{editingId ? 'Edytuj artykuł' : 'Nowy artykuł'}</h2>
          {editingId && (
            <button type="button" className="cms-btn" onClick={cancelEdit}>
              Nowy artykuł
            </button>
          )}
        </div>

        {draftOffer && (
          <div className="cms-draftOffer" role="status">
            <p>
              Ta przeglądarka ma niezapisany szkic {editingId ? 'tego artykułu' : 'nowego artykułu'} z{' '}
              {fmt(draftOffer.savedAt)}.
            </p>
            <div className="cms-actions">
              <button type="button" className="cms-btnPrimary" onClick={restoreDraft}>
                Przywróć szkic
              </button>
              <button type="button" className="cms-btn" onClick={discardDraft}>
                Odrzuć szkic
              </button>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} ref={formRef}>
          <div className="cms-labelWrap">
            <label className="cms-label" htmlFor={ids.title}>
              Tytuł *
            </label>
            <input
              id={ids.title}
              className="cms-input"
              value={form.title}
              onChange={setField('title')}
              aria-describedby={`${ids.title}-count`}
              required
            />
            <CharCount id={`${ids.title}-count`} value={form.title} hint={ARTICLE_EDITOR.titleHint} />
          </div>
          <div className="cms-labelWrap">
            <label className="cms-label" htmlFor={ids.subtitle}>
              Podtytuł (także opis w wyszukiwarkach)
            </label>
            <input
              id={ids.subtitle}
              className="cms-input"
              value={form.subtitle}
              onChange={setField('subtitle')}
              aria-describedby={`${ids.subtitle}-count`}
            />
            <CharCount
              id={`${ids.subtitle}-count`}
              value={form.subtitle}
              hint={ARTICLE_EDITOR.subtitleHint}
            />
          </div>

          <Suspense fallback={<p className="cms-helperXs">Ładowanie edytora…</p>}>
            <RichTextEditor
              label="Treść"
              value={form.content}
              onChange={(html) => setForm((f) => ({ ...f, content: html }))}
            />
          </Suspense>

          <KeywordsField
            id={ids.keywords}
            label="Słowa kluczowe"
            value={form.keywords}
            onChange={(v) => setForm((f) => ({ ...f, keywords: v }))}
          />
          <p className="cms-helperXs">
            Trafiają do danych strukturalnych artykułu (schema.org), tagów podglądu linku i kategorii w RSS.
            Google nie bierze pod uwagę znacznika meta keywords, więc ważniejsze są tytuł, podtytuł i treść.
          </p>

          <details className="cms-gapTop">
            <summary className="cms-detailsSummary">Wersja EN</summary>
            <div className="cms-detailsBody" lang="en">
              <div className="cms-labelWrap">
                <label className="cms-label" htmlFor={ids.titleen}>
                  Tytuł (EN)
                </label>
                <input
                  id={ids.titleen}
                  className="cms-input"
                  value={form.titleen}
                  onChange={setField('titleen')}
                  aria-describedby={`${ids.titleen}-count`}
                />
                <CharCount id={`${ids.titleen}-count`} value={form.titleen} hint={ARTICLE_EDITOR.titleHint} />
              </div>
              <div className="cms-labelWrap">
                <label className="cms-label" htmlFor={ids.subtitleen}>
                  Podtytuł (EN)
                </label>
                <input
                  id={ids.subtitleen}
                  className="cms-input"
                  value={form.subtitleen}
                  onChange={setField('subtitleen')}
                  aria-describedby={`${ids.subtitleen}-count`}
                />
                <CharCount
                  id={`${ids.subtitleen}-count`}
                  value={form.subtitleen}
                  hint={ARTICLE_EDITOR.subtitleHint}
                />
              </div>
              <Suspense fallback={<p className="cms-helperXs">Ładowanie edytora…</p>}>
                <RichTextEditor
                  label="Treść (EN)"
                  lang="en"
                  value={form.contenten}
                  onChange={(html) => setForm((f) => ({ ...f, contenten: html }))}
                />
              </Suspense>
              <KeywordsField
                id={ids.keywordsen}
                label="Słowa kluczowe (EN)"
                lang="en"
                value={form.keywordsen}
                onChange={(v) => setForm((f) => ({ ...f, keywordsen: v }))}
              />
            </div>
          </details>

          <ImageManager items={images} onChange={setImages} errors={imageErrors} disabled={saving} />

          <label className="cms-labelWrap">
            <span className="cms-label">Źródło (link i tekst)</span>
            <input
              aria-label="Link do źródła"
              placeholder="https://…"
              className="cms-input"
              inputMode="url"
              value={form.sourcelink}
              onChange={setField('sourcelink')}
            />
            <input
              aria-label="Opis źródła"
              placeholder="Źródło: opis"
              className="cms-input cms-gapTop"
              value={form.sourcetext}
              onChange={setField('sourcetext')}
            />
          </label>

          <fieldset className="cms-fieldset">
            <legend className="cms-label">Publikacja</legend>
            <div className="cms-checkGrid">
              <label className="cms-check">
                <input
                  type="checkbox"
                  checked={form.accepted}
                  onChange={(e) => setForm((f) => ({ ...f, accepted: e.target.checked }))}
                />
                Zaakceptowany
              </label>
              <label className="cms-check">
                <input
                  type="checkbox"
                  checked={form.pinned}
                  onChange={(e) => setForm((f) => ({ ...f, pinned: e.target.checked }))}
                />
                Przypięty
              </label>
              <label className="cms-check">
                <input
                  type="checkbox"
                  checked={Boolean(form.published)}
                  onChange={(e) =>
                    setForm((f) => ({
                      ...f,
                      published: e.target.checked ? (f.published ?? new Date().toISOString()) : null,
                    }))
                  }
                />
                Opublikowany
              </label>
            </div>
            {form.published && (
              <div className="cms-labelWrap">
                <label className="cms-label" htmlFor={ids.published}>
                  Data i godzina publikacji
                </label>
                <input
                  id={ids.published}
                  type="datetime-local"
                  className="cms-input cms-inputNarrow"
                  value={toLocalInput(form.published)}
                  aria-describedby={ids.publishedHelp}
                  onChange={(e) => {
                    const iso = fromLocalInput(e.target.value);
                    if (iso) setForm((f) => ({ ...f, published: iso }));
                  }}
                />
                <span id={ids.publishedHelp} className="cms-helperXs">
                  {publishedFuture
                    ? `Zaplanowany: artykuł pojawi się na stronie ${fmt(form.published)}${
                        form.accepted ? '' : ', jeśli zostanie zaakceptowany'
                      }.`
                    : 'Data z przeszłości lub obecna: artykuł jest widoczny od razu po akceptacji.'}
                </span>
              </div>
            )}
          </fieldset>

          <button
            type="button"
            className="cms-btn cms-gapTop"
            aria-expanded={showPreview}
            onClick={() => setShowPreview((v) => !v)}
          >
            <i className={`bi ${showPreview ? 'bi-eye-slash' : 'bi-eye'}`} aria-hidden="true" />{' '}
            {showPreview ? 'Ukryj podgląd' : 'Pokaż podgląd'}
          </button>
          {showPreview && <ArticlePreview form={form} images={images} />}

          <p className="cms-helperXs" role="status" aria-live="polite">
            {progress || draftStatus}
          </p>

          {formErr && (
            <div className="cms-error" role="alert">
              {formErr}
            </div>
          )}

          <div className="cms-formActions">
            {editingId && (
              <button type="button" className="cms-btn" onClick={cancelEdit} disabled={saving}>
                Anuluj
              </button>
            )}
            <button type="submit" disabled={saving} className="cms-btnPrimary">
              {saving ? 'Zapisywanie…' : editingId ? 'Zapisz zmiany' : 'Dodaj artykuł'}
            </button>
          </div>
        </form>
      </aside>
    </div>
  );
}
