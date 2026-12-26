import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';

import Seo from '../../shared/components/Seo.jsx';
import { useTranslations } from '../../shared/i18n/useTranslations.js';
import { NEWS_PAGE_SIZE, NEWS_PREVIEW_LENGTH, SITE_URL } from '../../shared/config/site.js';
import Skeleton from '../../shared/components/Skeleton.jsx';
import { fetchPublishedArticles } from './db/article.js';
import TransitionLink from '../../shared/components/TransitionLink.jsx';
import { signalViewReady } from '../../shared/lib/viewTransition.js';
import { imageText } from './imageText.js';
import { reportError } from '../../shared/lib/reportError.js';

function toPlainText(html = '') {
  // DOMParser dekoduje encje (&amp;, &nbsp;) i nie wykonuje skryptow.
  const doc = new DOMParser().parseFromString(html, 'text/html');
  return (doc.body.textContent ?? '').replace(/\s+/g, ' ').trim();
}

function News() {
  const { t, lang } = useTranslations();
  const [articles, setArticles] = useState([]);
  const [status, setStatus] = useState('loading');
  const [hasMore, setHasMore] = useState(false);
  const loadingRef = useRef(false);

  const loadPage = useCallback(async (offset) => {
    if (loadingRef.current) return;
    loadingRef.current = true;
    setStatus('loading');
    try {
      // Jeden wiersz ponad strone mowi, czy sa starsze wpisy.
      const list = await fetchPublishedArticles({ limit: NEWS_PAGE_SIZE + 1, offset });
      setHasMore(list.length > NEWS_PAGE_SIZE);
      setArticles((prev) => [...(offset === 0 ? [] : prev), ...list.slice(0, NEWS_PAGE_SIZE)]);
      setStatus('ready');
    } catch (err) {
      reportError('news.load', err);
      setStatus('error');
    } finally {
      loadingRef.current = false;
    }
  }, []);

  useEffect(() => {
    loadPage(0);
  }, [loadPage]);

  useLayoutEffect(() => {
    if (status !== 'loading') signalViewReady();
  }, [status]);

  const loading = status === 'loading';
  const failed = status === 'error';

  const suffix = lang === 'pl' ? '' : lang;
  const field = (name) => `${name}${suffix}`;

  const visible = articles
    .map((article) => {
      const title = (article[field('title')] || '').trim();
      const text = toPlainText(article[field('content')] || '');
      return { article, title, text };
    })
    // Artykul jest widoczny w danym jezyku, gdy ma tytul i tresc (podtytul jest opcjonalny).
    .filter(({ title, text }) => title && text);

  return (
    <main className="news">
      <Seo
        title={t.seo?.news?.title ?? 'Aktualności - Młodzieżowy Strajk Klimatyczny'}
        description={t.seo?.news?.description}
        url={`${SITE_URL}/${lang}/aktualnosci`}
      />
      <div className="page-intro">
        <h1>{t.news?.h1 || 'Aktualności'}</h1>
        <p className="newsRss">
          <a href={`/${lang}/rss.xml`} type="application/rss+xml">
            <i className="bi bi-rss-fill" aria-hidden="true" /> {t.news?.rss || 'Kanał RSS'}
          </a>
        </p>
        <span className="section-divider" aria-hidden="true" />
      </div>

      {failed && (
        <div className="emptyState" role="alert">
          <i className="bi bi-exclamation-triangle emptyStateIcon" aria-hidden="true" />
          <p>{t.news?.loadError || 'Nie udało się wczytać aktualności.'}</p>
          <button type="button" className="primaryBtn" onClick={() => loadPage(articles.length)}>
            {t.news?.retry || 'Spróbuj ponownie'}
          </button>
        </div>
      )}

      {status === 'ready' && visible.length === 0 && (
        <div className="emptyState">
          <i className="bi bi-journal-richtext emptyStateIcon" aria-hidden="true" />
          <p>{t.news?.empty || 'Nie mamy jeszcze żadnych wpisów. Zajrzyj tu wkrótce.'}</p>
        </div>
      )}

      {visible.map(({ article, title, text }, i) => {
        const href = `/${lang}/aktualnosci/${article.id}`;
        const preview =
          text.length > NEWS_PREVIEW_LENGTH ? `${text.slice(0, NEWS_PREVIEW_LENGTH).trimEnd()}…` : text;
        const subtitle = article[field('subtitle')];

        return (
          <article className="newsElement stagger-item" style={{ '--i': i }} key={article.id}>
            {article.imgurl?.length > 0 && (
              <div className="newsImages">
                <img
                  className="newsImg"
                  style={{ viewTransitionName: `news-cover-${article.id}` }}
                  src={article.imgurl[0]}
                  alt={imageText(article.images?.[0], lang).alt}
                  lang={imageText(article.images?.[0], lang).altLang}
                  loading="lazy"
                  decoding="async"
                />
              </div>
            )}

            <div className="newsText">
              <h2 className="newsTitle" style={{ viewTransitionName: `news-title-${article.id}` }}>
                <TransitionLink to={href} state={{ article }}>
                  {title}
                </TransitionLink>
              </h2>
              {subtitle && <p className="newsSubtitle">{subtitle}</p>}
              <hr />
              <p>{preview}</p>
              <div className="newsBottomData">
                <TransitionLink to={href} state={{ article }} aria-hidden="true" tabIndex={-1}>
                  {t.news?.more || 'Czytaj dalej'}
                </TransitionLink>
              </div>
            </div>
          </article>
        );
      })}
      {loading && <Skeleton variant="news" count={3} />}

      {hasMore && !loading && !failed && (
        <div className="buttonContainer">
          <button type="button" className="primaryBtn" onClick={() => loadPage(articles.length)}>
            {t.news?.loadMore || 'Wczytaj starsze wpisy'}
          </button>
        </div>
      )}
    </main>
  );
}

export default News;
