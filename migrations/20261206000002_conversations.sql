-- conversations: owner-only, and only after the second step (2FA) is enrolled.
create table public.conversations (
  id uuid primary key default gen_random_uuid(),
  owner_id text not null default auth.uid(),
  title text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index conversations_owner_updated_idx on public.conversations (owner_id, updated_at desc);

grant select, insert, update, delete on public.conversations to authenticated;

alter table public.conversations enable row level security;

create policy "owner_select" on public.conversations for select to authenticated
  using (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.user_security s
                where s.user_id = (select auth.uid()) and s.second_step_enrolled)
  );

create policy "owner_insert" on public.conversations for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.user_security s
                where s.user_id = (select auth.uid()) and s.second_step_enrolled)
  );

create policy "owner_update" on public.conversations for update to authenticated
  using (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.user_security s
                where s.user_id = (select auth.uid()) and s.second_step_enrolled)
  )
  with check ((select auth.uid()) = owner_id);

create policy "owner_delete" on public.conversations for delete to authenticated
  using (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.user_security s
                where s.user_id = (select auth.uid()) and s.second_step_enrolled)
  );
