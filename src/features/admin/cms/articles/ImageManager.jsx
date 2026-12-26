import { Suspense, lazy, useEffect, useId, useRef, useState } from 'react';
import PropTypes from 'prop-types';

import { assertAllowedFile } from '../../../../services/storage/useUploadFiles.js';
import { MAX_IMAGES, itemFromFile, moveItem } from './articleImages.js';
import { fetchImageBlob, processImage } from './imageProcessing.js';
import { ARTICLE_EDITOR, UPLOAD_LIMITS } from '../../../../shared/config/site.js';

// Kadrowanie (react-easy-crop) ladowane dopiero po kliknieciu "Kadruj".
const CropDialog = lazy(() => import('./CropDialog.jsx'));

const ACCEPT = 'image/jpeg,image/png,image/webp,image/avif';

/**
 * Lista obrazow artykulu: alt i podpis dla kazdego obrazu, kolejnosc (pierwszy = okladka),
 * kadrowanie i usuwanie. Pliki trafiaja do Storage dopiero przy zapisie artykulu.
 */
export default function ImageManager({ items, onChange, errors = {}, disabled = false }) {
  const baseId = useId();
  const listRef = useRef(null);
  const createdUrls = useRef(new Set());
  const [addErrors, setAddErrors] = useState([]);
  const [busy, setBusy] = useState('');
  const [announcement, setAnnouncement] = useState('');
  const [cropping, setCropping] = useState(null);

  const track = (url) => {
    createdUrls.current.add(url);
    return url;
  };

  // Zwalniamy podglady blob:, ktorych nie ma juz na liscie.
  useEffect(() => {
    const used = new Set(items.flatMap((it) => [it.previewUrl, it.sourceUrl]).filter(Boolean));
    for (const url of createdUrls.current) {
      if (!used.has(url) && url !== cropping?.url) {
        URL.revokeObjectURL(url);
        createdUrls.current.delete(url);
      }
    }
  }, [items, cropping]);

  useEffect(
    () => () => {
      createdUrls.current.forEach((url) => URL.revokeObjectURL(url));
      createdUrls.current.clear();
    },
    []
  );

  const update = (index, patch) => onChange(items.map((it, i) => (i === index ? { ...it, ...patch } : it)));

  const focusControl = (key, action) => {
    requestAnimationFrame(() => {
      listRef.current?.querySelector(`[data-key="${key}"] [data-action="${action}"]`)?.focus();
    });
  };

  async function handleFiles(fileList) {
    const files = Array.from(fileList ?? []);
    if (!files.length) return;
    const room = MAX_IMAGES - items.length;
    const errs = [];
    if (files.length > room) {
      errs.push(`Można dodać jeszcze ${Math.max(room, 0)} z ${MAX_IMAGES} obrazów.`);
    }
    const added = [];
    for (const file of files.slice(0, Math.max(room, 0))) {
      try {
        await assertAllowedFile(file, 'image');
        added.push(itemFromFile(file, track(URL.createObjectURL(file))));
      } catch (e) {
        errs.push(e?.message || String(e));
      }
    }
    setAddErrors(errs);
    if (added.length) {
      onChange([...items, ...added]);
      setAnnouncement(`Dodano obrazów: ${added.length}. Uzupełnij tekst alternatywny.`);
    }
  }

  function move(index, delta) {
    const next = moveItem(items, index, delta);
    if (next === items) return;
    onChange(next);
    const key = items[index].key;
    setAnnouncement(`Obraz przeniesiony na pozycję ${index + delta + 1} z ${items.length}.`);
    focusControl(key, delta < 0 ? 'up' : 'down');
  }

  function remove(index) {
    const next = items.filter((_, i) => i !== index);
    onChange(next);
    setAnnouncement(`Usunięto obraz ${index + 1}. Plik zostanie skasowany po zapisie artykułu.`);
    const neighbour = next[Math.min(index, next.length - 1)];
    if (neighbour) focusControl(neighbour.key, 'remove');
  }

  async function startCrop(index) {
    const it = items[index];
    setBusy(`Wczytywanie obrazu ${index + 1}…`);
    try {
      let sourceFile = it.sourceFile;
      let sourceUrl = it.sourceUrl;
      if (!sourceFile) {
        const blob = await fetchImageBlob(it.previewUrl);
        sourceFile = new File([blob], it.path?.split('/').pop() || 'obraz', { type: blob.type });
      }
      if (!sourceUrl) sourceUrl = track(URL.createObjectURL(sourceFile));
      setCropping({ index, key: it.key, url: sourceUrl, sourceFile });
    } catch (e) {
      setAddErrors([e?.message || 'Nie udało się wczytać obrazu do kadrowania.']);
    } finally {
      setBusy('');
    }
  }

  async function applyCrop(result) {
    const { index, key, url, sourceFile } = cropping;
    setCropping(null);
    setBusy('Przygotowywanie podglądu…');
    try {
      let previewUrl = url;
      if (result) {
        const preview = await processImage(sourceFile, {
          crop: result.area,
          maxSide: ARTICLE_EDITOR.thumbnailSide,
        });
        previewUrl = track(URL.createObjectURL(preview.file));
      }
      const it = items[index];
      if (it?.key !== key) return;
      const originalPath = it.originalPath ?? it.path ?? null;
      const originalUrl = it.originalUrl ?? (it.path ? it.previewUrl : null);
      if (!result && originalPath) {
        // Rezygnacja z kadru zapisanego obrazu: wracamy do pliku w Storage, bez ponownego wysylania.
        update(index, { path: originalPath, file: undefined, crop: null, previewUrl: originalUrl });
      } else {
        update(index, {
          // Przyciety obraz to nowy plik: stara sciezka zostanie usunieta ze Storage po zapisie.
          path: null,
          file: sourceFile,
          sourceFile,
          sourceUrl: url,
          originalPath,
          originalUrl,
          crop: result,
          previewUrl,
        });
      }
      setAnnouncement(result ? `Obraz ${index + 1} przycięty.` : `Usunięto kadr obrazu ${index + 1}.`);
    } catch (e) {
      setAddErrors([e?.message || 'Nie udało się przyciąć obrazu.']);
    } finally {
      setBusy('');
      focusControl(key, 'crop');
    }
  }

  return (
    <fieldset className="cms-fieldset cms-images" disabled={disabled}>
      <legend className="cms-label">
        Obrazy ({items.length}/{MAX_IMAGES})
      </legend>
      <p className="cms-helperXs">
        Pierwszy obraz jest okładką artykułu. Do podglądu linku (Facebook, LinkedIn, komunikatory) okładka
        jest przycinana od środka do 1200×630 px; żeby wybrać kadr samodzielnie, wykadruj ją w proporcji
        1,91:1. Przed wysłaniem każdy plik jest zmniejszany do {ARTICLE_EDITOR.maxImageSide} px na dłuższym
        boku i zapisywany jako WebP. Pliki trafiają na serwer dopiero po kliknięciu „Zapisz”.
      </p>

      {errors.list && (
        <p className="cms-fieldError" role="alert">
          {errors.list}
        </p>
      )}

      {items.length > 0 && (
        <ol className="cms-imageList" ref={listRef}>
          {items.map((it, i) => {
            const altId = `${baseId}-alt-${it.key}`;
            const errId = `${baseId}-err-${it.key}`;
            const err = errors[i];
            return (
              <li key={it.key} data-key={it.key} className="cms-imageItem">
                <div className="cms-imageThumb">
                  {it.previewUrl ? <img src={it.previewUrl} alt="" /> : <span>brak podglądu</span>}
                  <span className="cms-imageBadge">
                    {i + 1}
                    {i === 0 ? ' · okładka' : ''}
                    {it.crop ? ' · przycięty' : ''}
                    {!it.path ? ' · nowy' : ''}
                  </span>
                </div>

                <div className="cms-imageFields">
                  <label className="cms-labelWrap" htmlFor={altId}>
                    <span className="cms-label">Tekst alternatywny (PL){it.decorative ? '' : ' *'}</span>
                    <input
                      id={altId}
                      className="cms-input"
                      value={it.alt}
                      disabled={it.decorative}
                      maxLength={300}
                      aria-invalid={err ? 'true' : undefined}
                      aria-describedby={err ? errId : undefined}
                      placeholder="Co widać na zdjęciu i dlaczego jest ważne"
                      onChange={(e) => update(i, { alt: e.target.value })}
                    />
                  </label>
                  <label className="cms-labelWrap">
                    <span className="cms-label">Tekst alternatywny (EN)</span>
                    <input
                      className="cms-input"
                      lang="en"
                      value={it.alten}
                      disabled={it.decorative}
                      maxLength={300}
                      placeholder="Puste = wersja polska"
                      onChange={(e) => update(i, { alten: e.target.value })}
                    />
                  </label>
                  <label className="cms-check">
                    <input
                      type="checkbox"
                      checked={it.decorative}
                      onChange={(e) => update(i, { decorative: e.target.checked })}
                    />
                    Obraz dekoracyjny (nie niesie treści, czytniki ekranu go pominą)
                  </label>
                  <label className="cms-labelWrap">
                    <span className="cms-label">Podpis pod zdjęciem (PL, opcjonalnie)</span>
                    <input
                      className="cms-input"
                      value={it.caption}
                      maxLength={300}
                      placeholder="np. autor zdjęcia, miejsce"
                      onChange={(e) => update(i, { caption: e.target.value })}
                    />
                  </label>
                  <label className="cms-labelWrap">
                    <span className="cms-label">Podpis (EN, opcjonalnie)</span>
                    <input
                      className="cms-input"
                      lang="en"
                      value={it.captionen}
                      maxLength={300}
                      onChange={(e) => update(i, { captionen: e.target.value })}
                    />
                  </label>
                  {err && (
                    <p id={errId} className="cms-fieldError">
                      {err}
                    </p>
                  )}
                </div>

                <div className="cms-imageActions">
                  <button
                    type="button"
                    className="cms-btn"
                    data-action="up"
                    disabled={i === 0}
                    aria-label={`Przesuń obraz ${i + 1} wyżej`}
                    onClick={() => move(i, -1)}
                  >
                    <i className="bi bi-arrow-up" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="cms-btn"
                    data-action="down"
                    disabled={i === items.length - 1}
                    aria-label={`Przesuń obraz ${i + 1} niżej`}
                    onClick={() => move(i, 1)}
                  >
                    <i className="bi bi-arrow-down" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="cms-btn"
                    data-action="crop"
                    aria-label={`Kadruj obraz ${i + 1}`}
                    onClick={() => startCrop(i)}
                  >
                    <i className="bi bi-crop" aria-hidden="true" />
                  </button>
                  <button
                    type="button"
                    className="cms-btnDanger"
                    data-action="remove"
                    aria-label={`Usuń obraz ${i + 1}`}
                    onClick={() => remove(i)}
                  >
                    <i className="bi bi-trash-fill" aria-hidden="true" />
                  </button>
                </div>
              </li>
            );
          })}
        </ol>
      )}

      {items.length < MAX_IMAGES && (
        <label className="cms-labelWrap">
          <span className="cms-label">
            Dodaj obrazy (JPG, PNG, WebP, AVIF, maks. {UPLOAD_LIMITS.imageMaxBytes / 1024 / 1024} MB)
          </span>
          <input
            type="file"
            multiple
            accept={ACCEPT}
            onChange={async (e) => {
              const input = e.target;
              await handleFiles(input.files);
              input.value = '';
            }}
          />
        </label>
      )}

      {busy && <p className="cms-helperXs">{busy}</p>}
      {addErrors.length > 0 && (
        <ul className="cms-helperXs cms-errorList" role="alert">
          {addErrors.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      )}
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>

      {cropping && (
        <Suspense fallback={<p className="cms-helperXs">Ładowanie kadrowania…</p>}>
          <CropDialog
            imageUrl={cropping.url}
            initial={items[cropping.index]?.crop ?? undefined}
            title={`Kadrowanie obrazu ${cropping.index + 1}`}
            onApply={applyCrop}
            onCancel={() => {
              const key = cropping.key;
              setCropping(null);
              focusControl(key, 'crop');
            }}
          />
        </Suspense>
      )}
    </fieldset>
  );
}

ImageManager.propTypes = {
  items: PropTypes.arrayOf(PropTypes.object).isRequired,
  onChange: PropTypes.func.isRequired,
  errors: PropTypes.object,
  disabled: PropTypes.bool,
};
