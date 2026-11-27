-- E-maile ankiet zapisow: potwierdzenie, anulowanie, przypomnienia i samodzielna zmiana rezerwacji.
-- Wymaga istniejacych tabel surveys, survey_slots, survey_bookings i funkcji book_survey_slots.

-- 1. Szablony i terminy wysylki per ankieta (null = wartosci domyslne z src/features/survey/emailTemplates.js).
alter table public.surveys add column if not exists email_settings jsonb;

-- 2. Wspolny identyfikator zapisow z jednego wyslania formularza. Link w e-mailu zawiera ten identyfikator
--    podpisany HMAC (api/_lib/surveyLinks.js); sam identyfikator nie wystarcza do zmiany rezerwacji.
alter table public.survey_bookings add column if not exists manage_id uuid;
create index if not exists survey_bookings_manage_id_idx on public.survey_bookings (manage_id);

-- Zapisy sprzed migracji: jedna grupa na ankiete i adres e-mail, zeby przypomnienia mialy link.
-- CTE "materialized": gen_random_uuid() liczone raz na grupe, a nie przy kazdym dopasowaniu wiersza.
with g as materialized (
  select survey_id, email, gen_random_uuid() as manage_id
  from public.survey_bookings
  where manage_id is null
  group by survey_id, email
)
update public.survey_bookings b
set manage_id = g.manage_id
from g
where b.manage_id is null and b.survey_id = g.survey_id and b.email = g.email;

-- 3. Dziennik wyslanych przypomnien (chroni przed podwojna wysylka). Typ booking_id jak survey_bookings.id.
do $$
declare
  v_type text;
begin
  select format_type(a.atttypid, a.atttypmod)
  into v_type
  from pg_attribute a
  where a.attrelid = 'public.survey_bookings'::regclass and a.attname = 'id' and not a.attisdropped;

  execute format(
    'create table if not exists public.survey_email_sends (
       booking_id %s not null references public.survey_bookings (id) on delete cascade,
       reminder_key text not null,
       status text not null default ''sent'' check (status in (''sent'', ''skipped'')),
       created_at timestamptz not null default now(),
       primary key (booking_id, reminder_key)
     )',
    v_type
  );
end;
$$;

alter table public.survey_email_sends enable row level security;
grant select, insert, delete on public.survey_email_sends to service_role;

drop policy if exists "survey_email_sends admin read" on public.survey_email_sends;
create policy "survey_email_sends admin read"
  on public.survey_email_sends
  for select
  to authenticated
  using (public.is_admin());

-- 4. Zmiana rezerwacji w jednej transakcji: usuniecie odznaczonych terminow i dopisanie nowych przez
--    book_survey_slots (limity miejsc, limit terminow na osobe, zamkniecie ankiety). Blad dopisania
--    cofa tez usuniecie. Pusta lista (z wyjatkiem terminow minionych) oznacza anulowanie rezerwacji.
create or replace function public.update_survey_booking(
  p_manage_id uuid,
  p_slot_ids uuid[],
  p_consent_version text
)
returns void
language plpgsql
security invoker
set search_path = public
as $$
declare
  v_survey_id public.survey_bookings.survey_id%type;
  v_name public.survey_bookings.name%type;
  v_email public.survey_bookings.email%type;
  v_slug public.surveys.slug%type;
  v_added uuid[];
begin
  select b.survey_id, b.name, b.email
  into v_survey_id, v_name, v_email
  from public.survey_bookings b
  where b.manage_id = p_manage_id
  order by b.created_at
  limit 1
  for update;

  if not found then
    raise exception 'booking_not_found';
  end if;

  -- Terminu, ktory juz sie rozpoczal, nie mozna usunac ani zamienic.
  if exists (
    select 1
    from public.survey_bookings b
    join public.survey_slots s on s.id = b.slot_id
    where b.manage_id = p_manage_id
      and not (b.slot_id = any (coalesce(p_slot_ids, '{}')))
      and ((s.slot_date + s.start_time) at time zone 'Europe/Warsaw') <= now()
  ) then
    raise exception 'slot_past';
  end if;

  delete from public.survey_bookings b
  where b.manage_id = p_manage_id
    and not (b.slot_id = any (coalesce(p_slot_ids, '{}')));

  select coalesce(array_agg(distinct x), '{}')
  into v_added
  from unnest(coalesce(p_slot_ids, '{}')) as x
  where not exists (
    select 1 from public.survey_bookings b where b.manage_id = p_manage_id and b.slot_id = x
  );

  if cardinality(v_added) > 0 then
    select s.slug into v_slug from public.surveys s where s.id = v_survey_id;
    perform public.book_survey_slots(v_slug, v_name, v_email, v_added, p_consent_version);

    update public.survey_bookings b
    set manage_id = p_manage_id
    where b.survey_id = v_survey_id
      and b.email = v_email
      and b.slot_id = any (v_added)
      and b.manage_id is null;
  end if;
end;
$$;

revoke all on function public.update_survey_booking(uuid, uuid[], text) from public, anon, authenticated;
grant execute on function public.update_survey_booking(uuid, uuid[], text) to service_role;
