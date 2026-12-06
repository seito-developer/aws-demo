-- user_security: a user may read only their own row. Writes are server-only (service_role).
create table public.user_security (
  user_id text primary key,
  second_step_enrolled boolean not null default false,
  updated_at timestamptz not null default now()
);

grant select on public.user_security to authenticated;

alter table public.user_security enable row level security;

create policy "owner_select" on public.user_security for select to authenticated
  using ((select auth.uid()) = user_id);
