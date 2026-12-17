create table if not exists public.youtube_upload_sessions (
  publication_id uuid primary key references public.youtube_publications(id) on delete cascade,
  session_url text not null,
  file_size bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.youtube_upload_sessions enable row level security;
revoke all on public.youtube_upload_sessions from anon, authenticated;
grant all on public.youtube_upload_sessions to service_role;

alter table public.youtube_publications
  drop column if exists upload_session_url,
  drop column if exists upload_file_size;
