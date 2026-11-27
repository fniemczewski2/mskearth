-- Historia przebiegow automatyzacji (np. przypomnien Slack): uruchomienia z crona i reczne z panelu.
-- Zapisuje serwer kluczem secret; administratorzy czytaja historie w panelu (/admin/automatyzacje).
create table if not exists public.automation_runs (
  id uuid primary key default gen_random_uuid(),
  automation text not null,
  trigger text not null check (trigger in ('cron', 'manual')),
  actor_email text,
  started_at timestamptz not null default now(),
  status text not null check (status in ('ok', 'partial', 'skipped', 'error')),
  summary jsonb not null default '{}'::jsonb
);

create index if not exists automation_runs_automation_started_idx
  on public.automation_runs (automation, started_at desc);

alter table public.automation_runs enable row level security;
grant select, insert on public.automation_runs to service_role;

drop policy if exists "automation_runs admin read" on public.automation_runs;
create policy "automation_runs admin read"
  on public.automation_runs
  for select
  to authenticated
  using (public.is_admin());
