-- messages: owner-only, 2FA enrolled, and inserts must target the caller's own conversation.
create table public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations (id) on delete cascade,
  owner_id text not null default auth.uid(),
  role text not null check (role in ('user', 'assistant')),
  content text not null,
  client_message_id text not null,
  created_at timestamptz not null default now(),
  unique (conversation_id, client_message_id)
);

create index messages_owner_idx on public.messages (owner_id);
create index messages_conversation_created_idx on public.messages (conversation_id, created_at);

grant select, insert, update, delete on public.messages to authenticated;

alter table public.messages enable row level security;

create policy "owner_select" on public.messages for select to authenticated
  using (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.user_security s
                where s.user_id = (select auth.uid()) and s.second_step_enrolled)
  );

-- conversations RLS limits the exists() below to the caller's own rows.
create policy "owner_insert" on public.messages for insert to authenticated
  with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.user_security s
                where s.user_id = (select auth.uid()) and s.second_step_enrolled)
    and exists (select 1 from public.conversations c where c.id = conversation_id)
  );

create policy "owner_update" on public.messages for update to authenticated
  using (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.user_security s
                where s.user_id = (select auth.uid()) and s.second_step_enrolled)
  )
  with check (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.conversations c where c.id = conversation_id)
  );

create policy "owner_delete" on public.messages for delete to authenticated
  using (
    (select auth.uid()) = owner_id
    and exists (select 1 from public.user_security s
                where s.user_id = (select auth.uid()) and s.second_step_enrolled)
  );

-- Touch conversations.updated_at after each insert. Runs as the caller (RLS applies).
create function public.touch_conversation_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  update public.conversations set updated_at = now() where id = new.conversation_id;
  return new;
end;
$$;

create trigger messages_touch_conversation
  after insert on public.messages
  for each row execute function public.touch_conversation_updated_at();
