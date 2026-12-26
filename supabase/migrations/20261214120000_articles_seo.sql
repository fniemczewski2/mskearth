-- Slowa kluczowe artykulow (PL/EN) i okladka do podgladow linkow (JPEG 1200x630).
-- Uruchom PRZED wdrozeniem kodu, ktory czyta te kolumny (api/page-meta.js, api/rss.js, panel).

alter table public.articles add column if not exists keywords text[] not null default '{}';
alter table public.articles add column if not exists keywordsen text[] not null default '{}';
-- Sciezka w buckecie mskearth (katalog articles/), generowana w panelu przy zapisie artykulu.
alter table public.articles add column if not exists ogimage text;

alter table public.articles drop constraint if exists articles_keywords_limit;
alter table public.articles
  add constraint articles_keywords_limit
  check (coalesce(array_length(keywords, 1), 0) <= 10 and coalesce(array_length(keywordsen, 1), 0) <= 10);

alter table public.articles drop constraint if exists articles_ogimage_path;
alter table public.articles
  add constraint articles_ogimage_path
  check (ogimage is null or (ogimage like 'articles/%' and ogimage not like '%..%'));
