import { useCallback, useEffect, useState } from 'react';

import { useConfirm } from '../../shared/components/ConfirmDialog.jsx';
import { INTL_LOCALE } from '../../shared/config/site.js';
import { adminRequest } from './adminApi.js';

const SLACK_URL = '/api/slack-reminders';

const when = new Intl.DateTimeFormat(INTL_LOCALE.pl, {
  dateStyle: 'full',
  timeStyle: 'short',
  timeZone: 'Europe/Warsaw',
});
const short = new Intl.DateTimeFormat(INTL_LOCALE.pl, {
  dateStyle: 'short',
  timeStyle: 'short',
  timeZone: 'Europe/Warsaw',
});

const STATUS_LABELS = { ok: 'wysłano', partial: 'część błędów', skipped: 'pominięto', error: 'błąd' };
const REASONS = { odd_week: 'tydzień bez wysyłki' };

function runResult(run) {
  const s = run.summary ?? {};
  if (run.status === 'skipped') return REASONS[s.reason] ?? s.reason ?? '';
  if (s.error) return s.error;
  const parts = [`${s.sent ?? 0} os.`, `${s.tasks ?? 0} zadań`];
  if (s.failed) parts.push(`błędy: ${s.failed}`);
  if (s.selected) parts.push('wybrane osoby');
  return parts.join(', ');
}

const personLabel = (user) => user.name ?? user.id;

/** Przypomnienia Slack: stan, podglad odbiorcow i tresci, reczna wysylka, historia przebiegow. */
function SlackReminders() {
  const { confirm, dialog } = useConfirm({ confirmLabel: 'Wyślij', cancelLabel: 'Anuluj' });
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState('');
  const [selected, setSelected] = useState(() => new Set());
  const [previewId, setPreviewId] = useState(null);
  const [sending, setSending] = useState(false);
  const [result, setResult] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    setErr('');
    try {
      const body = await adminRequest(SLACK_URL);
      setData(body);
      setSelected(new Set(body.preview?.users?.map((u) => u.id) ?? []));
      setPreviewId(body.preview?.users?.[0]?.id ?? null);
    } catch (e) {
      setErr(e.message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const users = data?.preview?.users ?? [];
  const nameOf = (id) => personLabel(users.find((u) => u.id === id) ?? { id });
  const allSelected = users.length > 0 && selected.size === users.length;

  const toggle = (id) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const send = async () => {
    const ids = [...selected];
    if (!ids.length) return;
    const tasks = users.filter((u) => selected.has(u.id)).reduce((sum, u) => sum + u.tasks.length, 0);
    const who = allSelected ? `wszystkim (${ids.length} os.)` : `${ids.length} wybranym osobom`;
    if (
      !(await confirm(
        `Wysłać teraz przypomnienia ${who}? Łącznie ${tasks} zadań. Wiadomości przyjdą na Slacku od bota.`
      ))
    )
      return;

    setSending(true);
    setErr('');
    setResult(null);
    const payload = { action: 'send', ...(allSelected ? {} : { userIds: ids }) };
    try {
      let body;
      try {
        body = await adminRequest(SLACK_URL, { method: 'POST', body: JSON.stringify(payload) });
      } catch (e) {
        if (e.code !== 'recent_run') throw e;
        const at = short.format(new Date(e.body.run.started_at));
        if (!(await confirm(`Przypomnienia zostały już wysłane o ${at}. Wysłać ponownie?`))) return;
        body = await adminRequest(SLACK_URL, {
          method: 'POST',
          body: JSON.stringify({ ...payload, repeat: true }),
        });
      }
      setResult(body);
      await load();
    } catch (e) {
      setErr(e.message);
    } finally {
      setSending(false);
    }
  };

  const preview = users.find((u) => u.id === previewId);

  return (
    <section className="cms-card" aria-busy={loading ? 'true' : 'false'}>
      {dialog}
      <div className="cms-headingRow">
        <h2 className="cms-heading">Przypomnienia o zadaniach (Slack)</h2>
        <button type="button" className="cms-btn" onClick={load} aria-disabled={loading ? 'true' : 'false'}>
          {loading ? 'Sprawdzanie...' : 'Sprawdź ponownie'}
        </button>
      </div>

      <details className="automation-help">
        <summary className="cms-detailsSummary">Jak to działa</summary>
        <ul>
          <li>
            Bot czyta listę zadań w Slack Lists i wybiera zadania o statusie:{' '}
            {data?.openStatuses ?? 'otwartym'}, które mają przypisaną osobę.
          </li>
          <li>
            Każda osoba dostaje od bota prywatną wiadomość z linkiem do listy, a w wątku pod nią listę swoich
            zadań. Zadanie przypisane kilku osobom trafia do każdej z nich.
          </li>
          <li>
            Automatycznie: w poniedziałki o 11:00 (12:00 latem), co drugi tydzień. Uruchamia to Vercel Cron;
            na planie Hobby godzina może się przesunąć w obrębie godziny.
          </li>
          <li>
            Ręcznie: przycisk poniżej wysyła od razu, niezależnie od tygodnia, wszystkim albo zaznaczonym
            osobom. Ręczna wysyłka nie zmienia harmonogramu automatycznego.
          </li>
          <li>Osoby bez otwartych zadań i zadania bez przypisanej osoby są pomijane.</li>
        </ul>
      </details>

      {err && (
        <div className="cms-error" role="alert">
          {err}
        </div>
      )}

      {data && (
        <dl className="finance-figures">
          <div>
            <dt>Konfiguracja</dt>
            <dd>{data.config.ok ? 'kompletna' : `brak: ${data.config.missing.join(', ')}`}</dd>
          </div>
          <div>
            <dt>Ten tydzień</dt>
            <dd>{data.schedule.sendWeek ? 'tydzień wysyłki' : 'tydzień bez wysyłki'}</dd>
          </div>
          <div>
            <dt>Następna automatyczna wysyłka</dt>
            <dd>{when.format(new Date(data.schedule.nextRun))}</dd>
          </div>
        </dl>
      )}

      {data?.preview?.error && (
        <p className="cms-error" role="alert">
          Nie udało się pobrać listy ze Slacka: {data.preview.error}
        </p>
      )}

      {data?.preview && !data.preview.error && (
        <>
          <h3 className="cms-label">
            Odbiorcy ({users.length}), stan z {short.format(new Date(data.preview.fetchedAt))}
          </h3>
          {data.preview.namesError && (
            <p className="cms-helperXs">
              Zamiast imion widać identyfikatory Slack: bot nie ma uprawnienia users:read (
              {data.preview.namesError}).
            </p>
          )}
          {users.length === 0 ? (
            <p className="cms-empty">Nikt nie ma teraz otwartych zadań.</p>
          ) : (
            <table className="cms-table">
              <thead>
                <tr>
                  <th className="cms-th">
                    <input
                      type="checkbox"
                      aria-label="Zaznacz wszystkich"
                      checked={allSelected}
                      onChange={() => setSelected(allSelected ? new Set() : new Set(users.map((u) => u.id)))}
                    />
                  </th>
                  <th className="cms-th">Osoba</th>
                  <th className="cms-th">Zadania</th>
                  <th className="cms-th cms-th--right">Podgląd</th>
                </tr>
              </thead>
              <tbody>
                {users.map((u) => (
                  <tr key={u.id}>
                    <td className="cms-td">
                      <input
                        type="checkbox"
                        aria-label={`Wyślij do: ${personLabel(u)}`}
                        checked={selected.has(u.id)}
                        onChange={() => toggle(u.id)}
                      />
                    </td>
                    <td className="cms-td">
                      <div className="cms-strong">{personLabel(u)}</div>
                      {u.name && <div className="cms-muted">{u.id}</div>}
                    </td>
                    <td className="cms-td">
                      <details>
                        <summary>{u.tasks.length}</summary>
                        <ul>
                          {u.tasks.map((task, i) => (
                            <li key={`${i}-${task}`}>{task}</li>
                          ))}
                        </ul>
                      </details>
                    </td>
                    <td className="cms-td">
                      <div className="cms-actions">
                        <button
                          type="button"
                          className="cms-btn"
                          aria-pressed={previewId === u.id}
                          onClick={() => setPreviewId(u.id)}
                        >
                          Pokaż
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}

          {preview && (
            <div className="survey-email__preview" aria-live="polite">
              <p className="cms-label">Wiadomość do: {personLabel(preview)}</p>
              <pre>{preview.messages.main}</pre>
              <p className="cms-label">W wątku:</p>
              <pre>{preview.messages.thread}</pre>
            </div>
          )}

          {users.length > 0 && (
            <div className="cms-formActions">
              <button
                type="button"
                className="cms-btnPrimary"
                onClick={send}
                disabled={sending || selected.size === 0}
              >
                {sending
                  ? 'Wysyłanie...'
                  : allSelected
                    ? `Wyślij teraz wszystkim (${users.length})`
                    : `Wyślij teraz zaznaczonym (${selected.size})`}
              </button>
            </div>
          )}
        </>
      )}

      {result && (
        <div role="status" className="automation-result">
          <p className="cms-strong">
            Wysłano: {result.sent}, błędy: {result.failed}.
          </p>
          {result.results?.some((r) => !r.ok) && (
            <ul className="cms-errorList">
              {result.results
                .filter((r) => !r.ok)
                .map((r) => (
                  <li key={r.userId}>
                    {nameOf(r.userId)}: {r.error}
                  </li>
                ))}
            </ul>
          )}
        </div>
      )}

      <h3 className="cms-label">Historia</h3>
      {data && data.runs === null && (
        <p className="cms-helperXs">
          Historia jest niedostępna: uruchom migrację 20261127120000_automation_runs.sql.
        </p>
      )}
      {data?.runs?.length === 0 && <p className="cms-empty">Brak zapisanych przebiegów.</p>}
      {data?.runs?.length > 0 && (
        <table className="cms-table">
          <thead>
            <tr>
              <th className="cms-th">Kiedy</th>
              <th className="cms-th">Uruchomienie</th>
              <th className="cms-th">Status</th>
              <th className="cms-th">Wynik</th>
            </tr>
          </thead>
          <tbody>
            {data.runs.map((run) => (
              <tr key={run.started_at}>
                <td className="cms-td">{short.format(new Date(run.started_at))}</td>
                <td className="cms-td">
                  {run.trigger === 'cron'
                    ? 'automatycznie'
                    : `ręcznie${run.actor_email ? ` (${run.actor_email})` : ''}`}
                </td>
                <td className="cms-td">{STATUS_LABELS[run.status] ?? run.status}</td>
                <td className="cms-td">{runResult(run)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}

export default function AutomationsPanel() {
  return (
    <div className="cms-page">
      <SlackReminders />
    </div>
  );
}
