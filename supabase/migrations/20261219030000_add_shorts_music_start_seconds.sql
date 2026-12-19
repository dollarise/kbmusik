alter table public.shorts_jobs
  add column if not exists music_start_seconds double precision not null default 0
  check (music_start_seconds >= 0 and music_start_seconds <= 3600);
