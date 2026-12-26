import { useId, useRef, useState } from 'react';

import { useTranslations } from '../../shared/i18n/useTranslations.js';
import {
  DONATION,
  EMAIL_RE,
  NAME_MAX_LENGTH,
  PRIVACY_POLICY_PATH,
  SITE_URL,
} from '../../shared/config/site.js';
import useCheckout from './useCheckout.js';

const AMOUNTS = DONATION.barPresets;

export default function DonateBar() {
  const { t, lang } = useTranslations();
  const d = t.donate ?? {};
  const uid = useId();

  const [amount, setAmount] = useState(DONATION.barDefaultAmount);
  const [isRecurring, setIsRecurring] = useState(false);
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [newsletter, setNewsletter] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const emailRef = useRef(null);
  const { busy, err, fallbackUrl, startPayment } = useCheckout({ t, lang });

  const emailValid = EMAIL_RE.test(email.trim());
  const showEmailError = (submitted || email !== '') && !emailValid;

  const currency = d.currencySuffix ?? 'zł';

  function handlePay() {
    setSubmitted(true);
    if (!emailValid) {
      emailRef.current?.focus();
      return;
    }
    startPayment({ amount, name, email: email.trim(), newsletter, isRecurring });
  }

  return (
    <section className="donateBar" aria-label={d.h2 ?? 'Wesprzyj MSK'}>
      <div className="donateBar__fields">
        <label className="sr-only" htmlFor={`${uid}-name`}>
          {d.nameLabel ?? 'Imię'}
        </label>
        <input
          id={`${uid}-name`}
          className="formField"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder={d.namePlaceholder ?? 'Imię'}
          autoComplete="name"
          maxLength={NAME_MAX_LENGTH}
        />

        <label className="sr-only" htmlFor={`${uid}-email`}>
          {d.emailLabel ?? 'E-mail'}
        </label>
        <input
          id={`${uid}-email`}
          ref={emailRef}
          className="formField"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          placeholder="E-mail"
          autoComplete="email"
          required
          aria-invalid={showEmailError ? 'true' : 'false'}
          aria-describedby={showEmailError ? `${uid}-email-error` : undefined}
        />
      </div>
      {showEmailError && (
        <p id={`${uid}-email-error`} className="formError">
          {email.trim() === ''
            ? (d.emailRequired ?? 'Podaj adres e-mail - wyślemy na niego potwierdzenie.')
            : (d.invalidEmail ?? 'Podaj poprawny adres e-mail.')}
        </p>
      )}

      <div className="donateBar__row" role="group" aria-label={d.paymentType ?? 'Rodzaj wsparcia'}>
        <button type="button" aria-pressed={!isRecurring} onClick={() => setIsRecurring(false)}>
          {d.onetime ?? 'Jednorazowo'}
        </button>
        <button type="button" aria-pressed={isRecurring} onClick={() => setIsRecurring(true)}>
          {d.recurring ?? 'Co miesiąc'}
        </button>
      </div>

      <div className="donateBar__row" role="group" aria-label={d.amountsAria ?? 'Wybierz kwotę'}>
        {AMOUNTS.map((value) => (
          <button key={value} type="button" aria-pressed={amount === value} onClick={() => setAmount(value)}>
            {value}&nbsp;{currency}
          </button>
        ))}
      </div>

      <div className="donateBar__consents">
        <div className="agreementContainer">
          <input
            id={`${uid}-newsletter`}
            type="checkbox"
            checked={newsletter}
            onChange={(e) => setNewsletter(e.target.checked)}
          />
          <label className="agreement" htmlFor={`${uid}-newsletter`}>
            {d.newsletter ?? 'Chcę otrzymywać newsletter fundacji (opcjonalnie).'}
          </label>
        </div>
        <p id={`${uid}-notice`} className="agreement privacy-notice">
          {d.privacyNotice ?? 'Darowiznę otrzymuje Fundacja Przyjaciół Młodzieżowego Strajku Klimatycznego.'}{' '}
          {/* Pasek jest osadzany na innych domenach, wiec link musi byc bezwzgledny. */}
          <a href={`${SITE_URL}${PRIVACY_POLICY_PATH}`} target="_blank" rel="noopener noreferrer">
            {t.cookies?.policy ?? 'Polityka prywatności'}
            <span className="sr-only"> {t.a11y?.opensNewTab ?? '(otwiera się w nowej karcie)'}</span>
          </a>
        </p>
      </div>

      {fallbackUrl && (
        <p className="formStatus" role="status">
          <a href={fallbackUrl} target="_blank" rel="noopener noreferrer">
            {d.openCheckout ?? 'Jeśli płatność się nie otworzyła, kliknij tutaj'}
            <span className="sr-only"> {t.a11y?.opensNewTab ?? '(otwiera się w nowej karcie)'}</span>
          </a>
        </p>
      )}

      {err && (
        <p className="formError" role="alert">
          {err}
        </p>
      )}

      <button
        type="button"
        className="primaryBtn donateBar__submit"
        onClick={handlePay}
        aria-disabled={busy ? 'true' : 'false'}
        aria-describedby={`${uid}-notice`}
      >
        {busy
          ? (d.redirecting ?? 'Przekierowywanie…')
          : `${d.payCta ?? 'Wpłać'} ${amount} ${currency}${isRecurring ? (d.monthlySuffix ?? ' / mies.') : ''}`}
      </button>
    </section>
  );
}
