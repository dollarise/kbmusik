create table if not exists public.shorts_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null default 'Choose Your Escape',
  scene_drive_ids jsonb not null,
  music_drive_id text,
  status text not null default 'queued' check (status in ('queued','processing','completed','failed','cancelled')),
  progress integer not null default 0 check (progress between 0 and 100),
  worker_id text,
  output_drive_id text,
  error_message text,
  started_at timestamptz,
  finished_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint shorts_scene_ids_object check (jsonb_typeof(scene_drive_ids) = 'object')
);
create index if not exists shorts_jobs_queue_idx on public.shorts_jobs (status, created_at);
alter table public.shorts_jobs enable row level security;
drop policy if exists "Users can view own shorts jobs" on public.shorts_jobs;
create policy "Users can view own shorts jobs" on public.shorts_jobs for select to authenticated using (auth.uid() = user_id);
revoke all on public.shorts_jobs from anon, authenticated;
grant select on public.shorts_jobs to authenticated;
grant all on public.shorts_jobs to service_role;
