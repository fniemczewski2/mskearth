import PropTypes from 'prop-types';

import { DEFAULT_OG_IMAGE, LANGS, OG_LOCALE, SITE_URL } from '../config/site.js';

function alternateFor(url, lang) {
  return url.replace(/^(https:\/\/[^/]+)\/(pl|en)(?=\/|$)/, `$1/${lang}`);
}

export default function Seo({
  title,
  description,
  image,
  url,
  type = 'website',
  noindex = false,
  langs = LANGS,
  keywords = [],
  imageAlt = '',
  imageSize = null,
}) {
  const absImage = image?.startsWith('http') ? image : `${SITE_URL}${image ?? DEFAULT_OG_IMAGE}`;
  const hasLangPrefix = url && /^https:\/\/[^/]+\/(pl|en)(\/|$)/.test(url);
  const pageLang = url?.match(/^https:\/\/[^/]+\/(pl|en)(?=\/|$)/)?.[1];
  // Alternatywy jezykowe tylko gdy jest ich wiecej niz jedna (np. artykul bez tlumaczenia EN).
  const showAlternates = hasLangPrefix && !noindex && langs.length > 1;

  return (
    <>
      <title>{title}</title>
      {noindex && <meta name="robots" content="noindex" />}
      {description && <meta name="description" content={description} />}
      {keywords.length > 0 && <meta name="keywords" content={keywords.join(', ')} />}
      {pageLang && (
        <link
          rel="alternate"
          type="application/rss+xml"
          title={pageLang === 'en' ? 'News (RSS)' : 'Aktualności (RSS)'}
          href={`${SITE_URL}/${pageLang}/rss.xml`}
        />
      )}
      {url && !noindex && <link rel="canonical" href={url} />}
      {showAlternates &&
        langs.map((l) => <link key={l} rel="alternate" hrefLang={l} href={alternateFor(url, l)} />)}
      {showAlternates && langs.includes('pl') && (
        <link rel="alternate" hrefLang="x-default" href={alternateFor(url, 'pl')} />
      )}
      <meta property="og:type" content={type} />
      <meta property="og:title" content={title} />
      {description && <meta property="og:description" content={description} />}
      <meta property="og:image" content={absImage} />
      {imageSize && <meta property="og:image:width" content={String(imageSize.width)} />}
      {imageSize && <meta property="og:image:height" content={String(imageSize.height)} />}
      {imageAlt && <meta property="og:image:alt" content={imageAlt} />}
      {type === 'article' && keywords.map((k) => <meta key={k} property="article:tag" content={k} />)}
      {url && <meta property="og:url" content={url} />}
      {pageLang && <meta property="og:locale" content={OG_LOCALE[pageLang]} />}
      <meta name="twitter:card" content="summary_large_image" />
      <meta name="twitter:title" content={title} />
      {description && <meta name="twitter:description" content={description} />}
      <meta name="twitter:image" content={absImage} />
    </>
  );
}

Seo.propTypes = {
  title: PropTypes.string.isRequired,
  description: PropTypes.string,
  image: PropTypes.string,
  url: PropTypes.string,
  type: PropTypes.string,
  noindex: PropTypes.bool,
  langs: PropTypes.arrayOf(PropTypes.oneOf(LANGS)),
  keywords: PropTypes.arrayOf(PropTypes.string),
  imageAlt: PropTypes.string,
  imageSize: PropTypes.shape({ width: PropTypes.number, height: PropTypes.number }),
};
