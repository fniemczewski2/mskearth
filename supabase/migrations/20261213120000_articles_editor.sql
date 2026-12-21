-- Edytor artykulow: metadane kazdego obrazu, kontrola konfliktow zapisu i usuwanie plikow ze Storage.
-- Uruchom PRZED wdrozeniem kodu, ktory czyta kolumny imgmeta i updated.

-- 1. Metadane obrazow w kolejnosci kolumny imgurl:
--    [{ "alt", "alten", "caption", "captionen", "decorative", "width"?, "height"? }, ...]
alter table public.articles
  add column if not exists imgmeta jsonb not null default '[]'::jsonb;

alter table public.articles drop constraint if exists articles_imgmeta_is_array;
alter table public.articles
  add constraint articles_imgmeta_is_array check (jsonb_typeof(imgmeta) = 'array');

-- (filter/order by odwoluja sie do u, wiec agregat liczy sie w podzapytaniu, nie w UPDATE.)
-- Dotychczasowy jeden alt (imgalt) trafia do kazdego obrazu artykulu. Typ imgurl moze byc
-- tablica tekstow, jsonb albo pojedynczy tekst, dlatego zapytanie dobieramy dynamicznie.
do $$
declare
  t text;
  meta_expr constant text :=
    $q$jsonb_build_object('alt', coalesce(a.imgalt, ''), 'alten', '', 'caption', '', 'captionen', '', 'decorative', false)$q$;
begin
  select data_type into t
  from information_schema.columns
  where table_schema = 'public' and table_name = 'articles' and column_name = 'imgurl';

  if t = 'ARRAY' then
    execute format(
      'update public.articles a set imgmeta = (select coalesce(jsonb_agg(%s order by u.ord) filter (where u.ord > 0), ''[]''::jsonb)
         from unnest(a.imgurl) with ordinality u(p, ord))
       where a.imgmeta = ''[]''::jsonb and a.imgurl is not null', meta_expr);
  elsif t = 'jsonb' then
    execute format(
      'update public.articles a set imgmeta = (select coalesce(jsonb_agg(%s order by u.ord) filter (where u.ord > 0), ''[]''::jsonb)
         from jsonb_array_elements(a.imgurl) with ordinality u(p, ord))
       where a.imgmeta = ''[]''::jsonb and jsonb_typeof(a.imgurl) = ''array''', meta_expr);
  elsif t in ('text', 'character varying') then
    execute format(
      'update public.articles a set imgmeta = jsonb_build_array(%s)
       where a.imgmeta = ''[]''::jsonb and coalesce(a.imgurl, '''') <> ''''', meta_expr);
  end if;
end;
$$;

-- 2. Znacznik ostatniej zmiany - zapis w panelu sprawdza, czy nikt nie zmienil artykulu w miedzyczasie.
alter table public.articles add column if not exists updated timestamptz;
update public.articles set updated = now() where updated is null;
alter table public.articles alter column updated set default now();
alter table public.articles alter column updated set not null;

create or replace function public.articles_touch_updated()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated := clock_timestamp();
  return new;
end;
$$;

drop trigger if exists articles_touch_updated on public.articles;
create trigger articles_touch_updated
  before update on public.articles
  for each row execute function public.articles_touch_updated();

-- 3. Administratorzy moga usuwac pliki artykulow (tylko katalog articles/ w buckecie mskearth).
drop policy if exists "articles images admin delete" on storage.objects;
create policy "articles images admin delete"
  on storage.objects
  for delete
  to authenticated
  using (
    bucket_id = 'mskearth'
    and (storage.foldername(name))[1] = 'articles'
    and public.is_admin()
  );
