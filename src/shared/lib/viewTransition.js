// Przejscia miedzy widokami (View Transitions API). Nowy widok laduje dane asynchronicznie,
// wiec zrzut "po" jest robiony dopiero, gdy widok zglosi gotowosc (albo po limicie czasu).

const READY_TIMEOUT_MS = 1200;
let pendingResolve = null;

const supported = () =>
  typeof document !== 'undefined' &&
  typeof document.startViewTransition === 'function' &&
  !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

export function navigateWithTransition(navigate, to, options) {
  if (!supported()) {
    navigate(to, options);
    return;
  }
  document.startViewTransition(
    () =>
      new Promise((resolve) => {
        const done = () => {
          clearTimeout(timer);
          if (pendingResolve === done) pendingResolve = null;
          resolve();
        };
        const timer = setTimeout(done, READY_TIMEOUT_MS);
        pendingResolve = done;
        navigate(to, options);
      })
  );
}

/** Wywolywane przez widok docelowy po wyrenderowaniu tresci. */
export function signalViewReady() {
  pendingResolve?.();
}
