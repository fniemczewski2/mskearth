import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useLocation, useParams } from 'react-router-dom';

import Skeleton from '../../shared/components/Skeleton.jsx';
import Seo from '../../shared/components/Seo.jsx';
import { useConfirm } from '../../shared/components/ConfirmDialog.jsx';
import { API_ROUTES, REQUEST_TIMEOUT_MS, SITE_URL } from '../../shared/config/site.js';
import { useTranslations } from '../../shared/i18n/useTranslations.js';
import { formatDay, groupByDate } from './slots.js';
import './survey.css';

/** Token z linku w e-mailu: we fragmencie adresu (#t=...), wiec nie trafia do serwera z zadaniem strony. */
function readToken(hash) {
  return new URLSearchParams(hash.replace(/^#/, '')).get('t') ?? '';
}

async function call(body) {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
  try {
    const res = await fetch(API_ROUTES.surveyBook, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body),
      signal: controller.signal,
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw Object.assign(new Error(data.code || `HTTP ${res.status}`), { code: data.code });
    return data;
  } finally {
    clearTimeout(timeoutId);
  }
}

export default function ManageBookingPage() {
  const { slug } = useParams();
  const { hash } = useLocation();
  const token = readToken(hash);
  const { t, lang } = useTranslations();
  const s = useMemo(() => t.survey ?? {}, [t.survey]);
  const { confirm, dialog } = useConfirm({
    confirmLabel: s.manageCancelConfirm || 'Tak, anuluj',
    cancelLabel: s.manageCancelKeep || 'Nie',
  });

  const [state, setState] = useState({ status: 'loading', survey: null, booking: null });
  const [selected, setSelected] = useState(() => new Set());
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState({ type: '', text: '' });

  const errorText = useCallback(
    (code) =>
      ({
        booking_not_found: s.manageNotFound,
        slot_full: s.errSlotFull,
        too_many_slots: s.errTooMany,
        already_booked: s.errAlready,
        slot_past: s.manageErrPast,
        survey_closed: s.errClosed,
        rate_limited: s.errRate,
      })[code] ||
      s.errGeneric ||
      'Nie udało się zapisać. Spróbuj ponownie.',
    [s]
  );

  const load = useCallback(async () => {
    if (!token) {
      setState({ status: 'invalid', survey: null, booking: null });
      return;
    }
    try {
      const data = await call({ action: 'view', token });
      setState({ status: 'ready', survey: data.survey, booking: data.booking });
      // Zaznaczenie obejmuje tylko przyszle terminy; minione sa liczone osobno i zawsze zostaja w rezerwacji.
      setSelected(new Set(data.booking.slots.filter((x) => !x.past).map((x) => x.id)));
    } catch (err) {
      setState({
        status: err.code === 'booking_not_found' ? 'invalid' : 'error',
        survey: null,
        booking: null,
      });
    }
  }, [token]);

  useEffect(() => {
    load();
  }, [load]);

  const { survey, booking } = state;
  const mine = useMemo(
    () => new Set(booking?.slots.filter((x) => !x.past).map((x) => x.id) ?? []),
    [booking]
  );
  const pastMine = useMemo(
    () => new Set(booking?.slots.filter((x) => x.past).map((x) => x.id) ?? []),
    [booking]
  );
  const max = survey?.max_slots_per_user ?? 1;
  const days = useMemo(() => groupByDate(survey?.slots ?? []), [survey]);
  const changed = selected.size !== mine.size || [...selected].some((id) => !mine.has(id));
  const hasFuture = (booking?.slots ?? []).some((x) => !x.past);

  const canToggle = (slot) => {
    if (slot.past) return false;
    if (selected.has(slot.id) || mine.has(slot.id)) return true;
    return !survey?.closed && slot.free > 0 && selected.size + pastMine.size < max;
  };

  const toggle = (id) => {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
    setNotice({ type: '', text: '' });
  };

  const run = async (fn) => {
    setBusy(true);
    setNotice({ type: '', text: '' });
    try {
      await fn();
    } catch (err) {
      setNotice({ type: 'error', text: errorText(err.code) });
      if (['slot_full', 'slot_past', 'survey_closed'].includes(err.code)) await load();
    } finally {
      setBusy(false);
    }
  };

  const save = () => {
    // aria-disabled zamiast disabled: przycisk zostaje w kolejnosci Tab i czytnik odczytuje podpowiedz.
    if (busy || !changed) return undefined;
    return run(async () => {
      if (selected.size === 0) {
        setNotice({
          type: 'error',
          text: s.manageErrEmpty || 'Wybierz co najmniej jeden termin albo anuluj rezerwację.',
        });
        return;
      }
      const data = await call({ action: 'update', token, slotIds: [...selected, ...pastMine] });
      await load();
      setNotice({
        type: 'ok',
        text: data.emailSent
          ? s.manageSavedEmail || 'Zapisaliśmy zmiany. Potwierdzenie wysłaliśmy e-mailem.'
          : s.manageSaved || 'Zapisaliśmy zmiany.',
      });
    });
  };

  const cancelAll = async () => {
    if (busy) return;
    if (!(await confirm(s.manageCancelQuestion || 'Anulować rezerwację wszystkich przyszłych terminów?')))
      return;
    run(async () => {
      await call({ action: 'cancel', token });
      setState((prev) => ({ ...prev, status: 'cancelled' }));
    });
  };

  const seo = (
    <Seo
      title={`${s.manageTitle || 'Twoja rezerwacja'} | MSK`}
      url={`${SITE_URL}/${lang}/ankieta/${slug}/rezerwacja`}
      noindex
    />
  );

  if (state.status === 'loading') {
    return (
      <main className="survey">
        {seo}
        <Skeleton variant="page" />
      </main>
    );
  }

  if (state.status !== 'ready') {
    const text = {
      invalid: s.manageNotFound || 'Link jest nieprawidłowy albo rezerwacja została już anulowana.',
      error: s.loadError || 'Nie udało się wczytać ankiety.',
      cancelled: s.manageCancelled || 'Rezerwacja została anulowana.',
    }[state.status];
    return (
      <main className="survey">
        {seo}
        <div className="page-intro">
          <h1>
            {state.status === 'cancelled'
              ? s.manageCancelledTitle || 'Anulowano'
              : s.manageTitle || 'Twoja rezerwacja'}
          </h1>
          <span className="section-divider" aria-hidden="true" />
        </div>
        <div className="panel survey-panel" role={state.status === 'cancelled' ? 'status' : 'alert'}>
          <p>{text}</p>
          {state.status === 'error' && (
            <button className="primaryBtn" type="button" onClick={load}>
              {s.retry || 'Spróbuj ponownie'}
            </button>
          )}
          {state.status !== 'error' && (
            <Link className="primaryBtn" to={`/${lang}/ankieta/${slug}`}>
              {s.manageBackToSurvey || 'Przejdź do formularza zapisów'}
            </Link>
          )}
        </div>
      </main>
    );
  }

  return (
    <main className="survey">
      {seo}
      {dialog}
      <div className="page-intro">
        <h1>{survey.title}</h1>
        <span className="section-divider" aria-hidden="true" />
      </div>

      <div className="panel survey-panel">
        <h2>{s.manageCurrent || 'Twoje terminy'}</h2>
        <p>{booking.name}</p>
        <ul className="survey-booked">
          {booking.slots.map((x) => (
            <li key={x.id}>
              {formatDay(x.date, lang)}, {x.start}-{x.end}
              {x.past ? ` (${s.past || 'minął'})` : ''}
            </li>
          ))}
        </ul>

        {hasFuture && (
          <>
            <fieldset className="survey-slots" aria-describedby="manage-limit">
              <legend className="formLabel">{s.manageChange || 'Zmień terminy'}</legend>
              <p id="manage-limit" className="survey-limit" aria-live="polite">
                {(s.limit || 'Wybrano {n} z {max}')
                  .replace('{n}', selected.size + pastMine.size)
                  .replace('{max}', max)}
              </p>
              {survey.closed && (
                <p>{s.manageClosed || 'Zapisy są zamknięte: możesz tylko zrezygnować z terminów.'}</p>
              )}
              {days.map((day) => (
                <div className="survey-day" key={day.date}>
                  <h3 className="survey-dayTitle">{formatDay(day.date, lang)}</h3>
                  <div className="survey-slotList">
                    {day.slots.map((slot) => {
                      const checked = selected.has(slot.id) || pastMine.has(slot.id);
                      const enabled = canToggle(slot);
                      const hint = slot.past
                        ? s.past || 'minął'
                        : mine.has(slot.id)
                          ? s.manageYours || 'Twój termin'
                          : slot.free <= 0
                            ? s.full || 'brak miejsc'
                            : (s.free || 'wolne: {n}').replace('{n}', slot.free);
                      return (
                        <label
                          key={slot.id}
                          className={`survey-slot${checked ? ' is-checked' : ''}${!enabled && !checked ? ' is-disabled' : ''}`}
                        >
                          <input
                            type="checkbox"
                            checked={checked}
                            disabled={!enabled}
                            onChange={() => toggle(slot.id)}
                          />
                          <span className="survey-slotTime">
                            {slot.start}-{slot.end}
                          </span>
                          <span className="survey-slotHint">{hint}</span>
                        </label>
                      );
                    })}
                  </div>
                </div>
              ))}
            </fieldset>

            <div className="survey-manageActions">
              <button
                className="survey-saveBtn"
                type="button"
                onClick={save}
                aria-disabled={busy || !changed ? 'true' : 'false'}
                aria-describedby={changed ? undefined : 'manage-save-hint'}
              >
                <i className="bi bi-check2" aria-hidden="true" />
                {busy ? s.sending || 'Zapisywanie…' : s.manageSave || 'Zapisz zmiany'}
              </button>
              <button
                className="survey-cancelBtn"
                type="button"
                onClick={cancelAll}
                aria-disabled={busy ? 'true' : 'false'}
              >
                <i className="bi bi-x" aria-hidden="true" />
                {s.manageCancel || 'Anuluj rezerwację'}
              </button>
            </div>
            {!changed && (
              <p id="manage-save-hint" className="survey-saveHint">
                {s.manageSaveHint || 'Zaznacz lub odznacz termin, żeby zapisać zmiany.'}
              </p>
            )}
          </>
        )}

        <div role="status" aria-live="polite">
          {notice.text && (
            <p className={notice.type === 'error' ? 'formError' : 'formStatus formStatus--ok'}>
              {notice.text}
            </p>
          )}
        </div>
      </div>
    </main>
  );
}
