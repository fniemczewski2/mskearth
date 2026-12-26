import PropTypes from 'prop-types';

const Line = ({ width = '100%', className = '' }) => (
  <span className={`skeleton-block skeleton-line ${className}`} style={{ inlineSize: width }} />
);
Line.propTypes = { width: PropTypes.string, className: PropTypes.string };

const Lines = ({ count = 3 }) => (
  <span className="skeleton-lines">
    {Array.from({ length: count }, (_, i) => (
      <Line key={i} width={i === count - 1 ? '62%' : '100%'} />
    ))}
  </span>
);
Lines.propTypes = { count: PropTypes.number };

const VARIANTS = {
  text: () => <Lines count={4} />,
  page: () => (
    <>
      <Line className="skeleton-heading" width="46%" />
      <span className="skeleton-block skeleton-panel" />
    </>
  ),
  article: () => (
    <>
      <span className="skeleton-block skeleton-media" />
      <Line className="skeleton-heading" width="72%" />
      <Lines count={6} />
    </>
  ),
  news: ({ count }) => (
    <span className="skeleton-grid">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="skeleton-card">
          <span className="skeleton-block skeleton-media" />
          <Line className="skeleton-heading" width="80%" />
          <Lines count={3} />
        </span>
      ))}
    </span>
  ),
  cards: ({ count }) => (
    <span className="skeleton-grid skeleton-grid--small">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="skeleton-card">
          <span className="skeleton-block skeleton-avatar" />
          <Line width="70%" />
          <Line width="50%" />
        </span>
      ))}
    </span>
  ),
  list: ({ count }) => (
    <span className="skeleton-list">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="skeleton-block skeleton-row" />
      ))}
    </span>
  ),
  chips: ({ count }) => (
    <span className="skeleton-chips">
      {Array.from({ length: count }, (_, i) => (
        <span key={i} className="skeleton-block skeleton-chip" />
      ))}
    </span>
  ),
};

/** Szkielet tresci w czasie ladowania: zajmuje miejsce docelowego ukladu i jest ogloszony czytnikom ekranu. */
// Bez zaleznosci od routera i tlumaczen: szkielet pokazuje sie takze przed ich wczytaniem i w panelu.
const DEFAULT_LABEL = { pl: 'Ładowanie…', en: 'Loading…' };

export default function Skeleton({ variant = 'text', count = 3, label }) {
  const lang = typeof document === 'undefined' ? 'pl' : document.documentElement.lang;
  const Body = VARIANTS[variant] ?? VARIANTS.text;
  return (
    <div className={`skeleton skeleton--${variant}`} role="status" aria-live="polite">
      <span className="sr-only">{label ?? DEFAULT_LABEL[lang] ?? DEFAULT_LABEL.pl}</span>
      <span className="skeleton-body" aria-hidden="true">
        <Body count={count} />
      </span>
    </div>
  );
}

Skeleton.propTypes = {
  variant: PropTypes.oneOf(Object.keys(VARIANTS)),
  count: PropTypes.number,
  label: PropTypes.string,
};
