import { useMemo, useState } from 'react';
import PropTypes from 'prop-types';

import { sanitizeArticle } from '../../../../shared/lib/sanitize.js';
import { SITE_HOST } from '../../../../shared/config/site.js';

function excerpt(html, max = 155) {
  const doc = new DOMParser().parseFromString(html || '', 'text/html');
  const text = (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
}

export default function ArticlePreview({ form, images }) {
  const [lang, setLang] = useState('pl');
  const en = lang === 'en';
  const title = en ? form.titleen : form.title;
  const subtitle = en ? form.subtitleen : form.subtitle;
  const content = en ? form.contenten : form.content;
  const html = useMemo(() => sanitizeArticle(content), [content]);

  const shown = images.map((img) => ({
    url: img.previewUrl,
    alt: img.decorative ? '' : (en && img.alten) || img.alt,
    caption: (en && img.captionen) || img.caption,
  }));

  return (
    <section className="cms-preview" aria-label="Podgląd artykułu">
      <div className="cms-previewBar">
        <span className="cms-label">Podgląd</span>
        <div className="cms-radioRow" role="group" aria-label="Język podglądu">
          {['pl', 'en'].map((l) => (
            <button
              key={l}
              type="button"
              className={`cms-toolBtn${lang === l ? ' is-active' : ''}`}
              aria-pressed={lang === l}
              onClick={() => setLang(l)}
            >
              {l.toUpperCase()}
            </button>
          ))}
        </div>
      </div>

      <figure className="cms-shareCard" aria-label="Podgląd udostępnienia linku">
        {shown[0]?.url && <img src={shown[0].url} alt="" />}
        <div>
          <small>{SITE_HOST}</small>
          <strong>{title || '(bez tytułu)'}</strong>
          <p>{subtitle || excerpt(content)}</p>
        </div>
      </figure>

      <article className="singleNewsElement cms-previewArticle" lang={lang}>
        {shown.length > 0 && (
          <div className="newsImages">
            {shown.map((img, i) => (
              <figure key={img.url || i}>
                <img className="singleNewsImg" src={img.url} alt={img.alt} />
                {img.caption && <figcaption>{img.caption}</figcaption>}
              </figure>
            ))}
          </div>
        )}
        <div className="singleNewsText">
          <p className="articleTitle cms-previewTitle">{title || '(bez tytułu)'}</p>
          {subtitle && <p className="articleSubtitle">{subtitle}</p>}
          <hr />
          {html ? (
            <div className="article-content" dangerouslySetInnerHTML={{ __html: html }} />
          ) : (
            <p className="cms-muted">{en ? 'Brak treści EN.' : 'Brak treści.'}</p>
          )}
        </div>
      </article>
    </section>
  );
}

ArticlePreview.propTypes = {
  form: PropTypes.object.isRequired,
  images: PropTypes.arrayOf(PropTypes.object).isRequired,
};
