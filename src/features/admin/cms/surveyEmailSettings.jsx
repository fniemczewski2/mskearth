import { useId } from 'react';
import PropTypes from 'prop-types';

import {
  BODY_MAX_LENGTH,
  DEFAULT_REMINDER,
  MAX_DAYS_BEFORE,
  MAX_REMINDERS,
  PLACEHOLDERS,
  SUBJECT_MAX_LENGTH,
  daysBeforeLabel,
  newReminderKey,
  renderTemplate,
  unknownPlaceholders,
} from '../../survey/emailTemplates.js';
import { formatDay } from '../../survey/slots.js';

const DAY_PRESETS = [0, 1, 2, 3, 7, 14];

function sampleVars(title) {
  const day = new Date(Date.now() + 7 * 86_400_000).toISOString().slice(0, 10);
  const next = new Date(Date.now() + 8 * 86_400_000).toISOString().slice(0, 10);
  return {
    imie: 'Anna Kowalska',
    tytul: title || 'Tytuł ankiety',
    data: formatDay(day, 'pl'),
    godzina: '12:00-13:00',
    terminy: `- ${formatDay(day, 'pl')}, 12:00-13:00\n- ${formatDay(next, 'pl')}, 14:00-15:00`,
    link: 'https://msk.earth/pl/ankieta/przyklad/rezerwacja#t=...',
  };
}

/** Kontrolki jednego szablonu: wlaczenie, temat, tresc, ostrzezenie o nieznanych znacznikach i podglad. */
function TemplateFields({ legend, hint, value, onChange, vars, children }) {
  const uid = useId();
  const unknown = [...new Set([...unknownPlaceholders(value.subject), ...unknownPlaceholders(value.body)])];

  return (
    <fieldset className="cms-card cms-card--outlined survey-email">
      <legend className="cms-label">{legend}</legend>
      {hint && <p className="cms-helperXs">{hint}</p>}

      <label className="cms-check">
        <input
          type="checkbox"
          checked={value.enabled}
          onChange={(e) => onChange({ ...value, enabled: e.target.checked })}
        />
        Wysyłaj tę wiadomość
      </label>

      {children}

      <label className="cms-labelWrap" htmlFor={`${uid}-subject`}>
        <span className="cms-label">Temat</span>
      </label>
      <input
        id={`${uid}-subject`}
        className="cms-input"
        value={value.subject}
        maxLength={SUBJECT_MAX_LENGTH}
        disabled={!value.enabled}
        onChange={(e) => onChange({ ...value, subject: e.target.value })}
      />

      <label className="cms-labelWrap" htmlFor={`${uid}-body`}>
        <span className="cms-label">Treść</span>
      </label>
      <textarea
        id={`${uid}-body`}
        className="cms-textarea"
        rows={10}
        value={value.body}
        maxLength={BODY_MAX_LENGTH}
        disabled={!value.enabled}
        aria-describedby={unknown.length ? `${uid}-unknown` : undefined}
        onChange={(e) => onChange({ ...value, body: e.target.value })}
      />

      {unknown.length > 0 && (
        <p id={`${uid}-unknown`} className="cms-errorList" role="alert">
          Nieznane znaczniki (zostaną wysłane bez zmian): {unknown.map((k) => `{${k}}`).join(', ')}
        </p>
      )}

      {value.enabled && (
        <details>
          <summary className="cms-detailsSummary">Podgląd z przykładowymi danymi</summary>
          <div className="survey-email__preview">
            <p className="cms-strong">{renderTemplate(value.subject, vars)}</p>
            <pre>{renderTemplate(value.body, vars)}</pre>
          </div>
        </details>
      )}
    </fieldset>
  );
}

TemplateFields.propTypes = {
  legend: PropTypes.string.isRequired,
  hint: PropTypes.string,
  value: PropTypes.shape({ enabled: PropTypes.bool, subject: PropTypes.string, body: PropTypes.string })
    .isRequired,
  onChange: PropTypes.func.isRequired,
  vars: PropTypes.object.isRequired,
  children: PropTypes.node,
};

/** Edycja e-maili ankiety: potwierdzenie, anulowanie i przypomnienia z terminem wysylki. */
export default function SurveyEmailSettings({ value, onChange, title }) {
  const uid = useId();
  const vars = sampleVars(title);
  const setReminder = (index, next) =>
    onChange({ ...value, reminders: value.reminders.map((r, i) => (i === index ? next : r)) });

  return (
    <section className="survey-emails" aria-labelledby={`${uid}-heading`}>
      <h2 id={`${uid}-heading`} className="cms-heading">
        Powiadomienia e-mail
      </h2>
      <p className="cms-helperXs">
        Znaczniki w temacie i treści zostaną zastąpione danymi zapisu:{' '}
        {PLACEHOLDERS.map((p, i) => (
          <span key={p.key}>
            <code>{`{${p.key}}`}</code> {p.label}
            {i < PLACEHOLDERS.length - 1 ? '; ' : '.'}
          </span>
        ))}
      </p>

      <TemplateFields
        legend="Potwierdzenie zapisu"
        hint="Wysyłane od razu po zapisie oraz po samodzielnej zmianie terminów."
        value={value.confirmation}
        onChange={(confirmation) => onChange({ ...value, confirmation })}
        vars={vars}
      />

      <TemplateFields
        legend="Anulowanie zapisu"
        hint="Wysyłane, gdy osoba sama zrezygnuje przez link z wiadomości. {terminy} to anulowane terminy."
        value={value.cancellation}
        onChange={(cancellation) => onChange({ ...value, cancellation })}
        vars={vars}
      />

      {value.reminders.map((reminder, index) => (
        <TemplateFields
          key={reminder.key}
          legend={`Przypomnienie ${index + 1}: ${daysBeforeLabel(reminder.daysBefore)}`}
          hint="Wysyłane raz dziennie około 8:00 (9:00 latem) osobno dla każdego zarezerwowanego terminu."
          value={reminder}
          onChange={(next) => setReminder(index, next)}
          vars={vars}
        >
          <div className="survey-email__days">
            <label className="cms-labelWrap" htmlFor={`${uid}-days-${reminder.key}`}>
              <span className="cms-label">Ile dni przed terminem</span>
            </label>
            <input
              id={`${uid}-days-${reminder.key}`}
              className="cms-input"
              type="number"
              min="0"
              max={MAX_DAYS_BEFORE}
              value={reminder.daysBefore}
              disabled={!reminder.enabled}
              list={`${uid}-day-presets`}
              onChange={(e) => setReminder(index, { ...reminder, daysBefore: e.target.value })}
            />
            <button
              type="button"
              className="cms-btn cms-btnDanger"
              onClick={() => onChange({ ...value, reminders: value.reminders.filter((_, i) => i !== index) })}
            >
              Usuń przypomnienie
            </button>
          </div>
        </TemplateFields>
      ))}

      <datalist id={`${uid}-day-presets`}>
        {DAY_PRESETS.map((d) => (
          <option key={d} value={d} label={daysBeforeLabel(d)} />
        ))}
      </datalist>

      {value.reminders.length < MAX_REMINDERS && (
        <button
          type="button"
          className="cms-btn"
          onClick={() =>
            onChange({
              ...value,
              reminders: [...value.reminders, { ...DEFAULT_REMINDER, key: newReminderKey(), daysBefore: 7 }],
            })
          }
        >
          Dodaj przypomnienie
        </button>
      )}
    </section>
  );
}

SurveyEmailSettings.propTypes = {
  value: PropTypes.shape({
    confirmation: PropTypes.object.isRequired,
    cancellation: PropTypes.object.isRequired,
    reminders: PropTypes.arrayOf(PropTypes.object).isRequired,
  }).isRequired,
  onChange: PropTypes.func.isRequired,
  title: PropTypes.string,
};
