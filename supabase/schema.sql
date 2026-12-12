-- FoundIt's own data. Accessed only from the server with the service role key.
create table if not exists public.projects (
  id uuid primary key,
  owner_id uuid not null,
  updated_at timestamptz not null default now(),
  data jsonb not null
);
create index if not exists projects_owner_idx on public.projects (owner_id, updated_at desc);
alter table public.projects enable row level security; -- no policies: browser clients get no access
