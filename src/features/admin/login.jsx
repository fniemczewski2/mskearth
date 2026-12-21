import { useEffect, useId, useState } from 'react';
import PropTypes from 'prop-types';

import { supabase } from '../../services/supabaseClient.js';
import { env } from '../../shared/config/env.js';
import { DOMAIN_ERROR } from './allowedDomains.js';
import './login.css';

/** Blad zwrocony przez Supabase/Google w adresie po przekierowaniu (?error=… lub #error=…). */
function readOAuthError() {
  const params = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const code = params.get('error') || hash.get('error');
  if (!code) return '';
  const description = params.get('error_description') || hash.get('error_description') || '';

  // Usuwamy parametry bledu z paska adresu, zeby nie wracaly po odswiezeniu.
  window.history.replaceState(null, '', window.location.pathname);

  if (code === 'access_denied' && !description) return 'Logowanie przez Google zostało anulowane.';
  if (/domen|domain|msk\.earth|fpmsk/i.test(description)) return DOMAIN_ERROR;
  return 'Nie udało się zalogować przez Google. Spróbuj ponownie.';
}

export default function SignInForm({ initialError = '' }) {
  const statusId = useId();

  const [status, setStatus] = useState(() =>
    initialError ? { type: 'error', message: initialError } : { type: 'idle', message: '' }
  );
  const [googleBusy, setGoogleBusy] = useState(false);

  useEffect(() => {
    const message = readOAuthError();
    if (message) setStatus({ type: 'error', message });
  }, []);

  useEffect(() => {
    if (initialError) setStatus({ type: 'error', message: initialError });
  }, [initialError]);

  async function handleGoogleSignIn() {
    if (googleBusy) return;
    setGoogleBusy(true);
    setStatus({ type: 'loading', message: 'Przekierowanie do Google…' });

    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: env.authCallbackUrl ?? `${window.location.origin}/admin`,
        // Zawsze pokazuj wybor konta, zeby latwo przelaczyc sie na konto organizacji.
        queryParams: { prompt: 'select_account' },
      },
    });

    if (error) {
      setGoogleBusy(false);
      setStatus({ type: 'error', message: 'Nie udało się rozpocząć logowania przez Google.' });
    }
  }

  return (
    <div className="login">
      <div className="loginContainer">
        <p
          id={statusId}
          role={status.type === 'error' ? 'alert' : 'status'}
          aria-live="polite"
          className={`formStatus ${
            status.type === 'error' ? 'is-error' : status.type === 'success' ? 'is-success' : ''
          }`}
        >
          {status.message}
        </p>

        <button
          type="button"
          className="loginBtn loginBtn--google"
          onClick={handleGoogleSignIn}
          aria-disabled={googleBusy ? 'true' : 'false'}
          aria-busy={googleBusy ? 'true' : 'false'}
        >
          {googleBusy ? 'Przekierowanie…' : 'Zaloguj przez Google'}
        </button>
        <p className="loginHint">Dostęp mają tylko konta Google w domenach @msk.earth i @fpmsk.org.pl.</p>
      </div>
    </div>
  );
}

SignInForm.propTypes = {
  initialError: PropTypes.string,
};
