import { CLIMATE_CLOCK } from '../shared/config/site.js';

let pending = null;

/** Jedno zapytanie na zaladowanie strony, wspolne dla zegara i paska wiadomosci. */
export function fetchClimateClock() {
  if (!pending) {
    pending = (async () => {
      let lastErr;
      for (let attempt = 0; attempt < CLIMATE_CLOCK.maxAttempts; attempt += 1) {
        try {
          const res = await fetch(CLIMATE_CLOCK.url, {
            signal: AbortSignal.timeout(CLIMATE_CLOCK.timeoutMs),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const data = await res.json();
          return data?.data?.modules ?? null;
        } catch (err) {
          lastErr = err;
          // Przerwa tylko przed kolejna proba, nie po ostatniej.
          if (attempt < CLIMATE_CLOCK.maxAttempts - 1) {
            await new Promise((r) => setTimeout(r, 2 ** attempt * CLIMATE_CLOCK.retryBaseMs));
          }
        }
      }
      pending = null;
      throw lastErr;
    })();
  }
  return pending;
}
