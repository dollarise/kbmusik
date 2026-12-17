alter table public.youtube_publications
  add column if not exists upload_session_url text,
  add column if not exists upload_file_size bigint;

create index if not exists youtube_publications_stale_upload_idx
  on public.youtube_publications (updated_at)
  where status = 'uploading';
