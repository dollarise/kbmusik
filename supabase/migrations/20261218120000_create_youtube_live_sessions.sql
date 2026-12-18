create table if not exists public.youtube_live_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  source_asset_id uuid not null references public.media_assets(id) on delete restrict,
  title text not null,
  description text not null default '',
  scheduled_start_at timestamptz not null,
  scheduled_end_at timestamptz,
  privacy_status text not null default 'private' check (privacy_status in ('private','unlisted','public')),
  status text not null default 'draft' check (status in ('draft','preparing','scheduled','starting','live','ended','failed','cancelled')),
  youtube_broadcast_id text unique,
  youtube_stream_id text,
  encrypted_stream_key text,
  ingestion_address text,
  watch_url text,
  started_at timestamptz,
  ended_at timestamptz,
  last_error text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists youtube_live_sessions_user_created_idx
  on public.youtube_live_sessions (user_id, created_at desc);
create index if not exists youtube_live_sessions_due_idx
  on public.youtube_live_sessions (status, scheduled_start_at);

alter table public.youtube_live_sessions enable row level security;
revoke all on table public.youtube_live_sessions from anon, authenticated;
grant all on table public.youtube_live_sessions to service_role;
