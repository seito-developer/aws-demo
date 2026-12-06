-- Server-only tables. RLS is on; anon and authenticated get no grants and no policies.
-- Only service_role (createServerAdmin) can touch them. See design.md "マイグレーションの規則".
create table public.rate_limits (
  user_id text primary key,
  timestamps bigint[] not null default '{}',
  version bigint not null default 0
);

create table public.login_attempts (
  email_hash text primary key,
  failures bigint[] not null default '{}',
  locked_until bigint not null default 0,
  version bigint not null default 0
);

create table public.second_step_sends (
  email_hash text primary key,
  last_sent_at bigint not null
);

revoke all on public.rate_limits, public.login_attempts, public.second_step_sends from anon, authenticated;

alter table public.rate_limits enable row level security;
alter table public.login_attempts enable row level security;
alter table public.second_step_sends enable row level security;
