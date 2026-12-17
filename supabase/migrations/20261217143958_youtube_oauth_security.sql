create table if not exists public.youtube_oauth_states (
  state_hash text primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
alter table public.youtube_oauth_states enable row level security;
revoke all on table public.youtube_oauth_states from anon, authenticated;
grant all on table public.youtube_oauth_states to service_role;

drop policy if exists "Users manage own YouTube connection" on public.youtube_connections;
drop policy if exists "Users update own YouTube connection" on public.youtube_connections;

revoke select on table public.youtube_connections from authenticated;
grant select (id, user_id, channel_id, channel_title, channel_handle, token_key_version, scopes, connected_at, updated_at)
  on table public.youtube_connections to authenticated;
