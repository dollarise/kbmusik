create table if not exists public.drive_upload_sessions (
  job_id uuid primary key references public.production_jobs(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  session_url text not null,
  file_size bigint not null check (file_size > 0),
  updated_at timestamptz not null default now()
);

alter table public.drive_upload_sessions enable row level security;
revoke all on table public.drive_upload_sessions from anon, authenticated;
grant all on table public.drive_upload_sessions to service_role;
