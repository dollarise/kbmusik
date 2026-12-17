drop policy if exists "Users manage own publications" on public.youtube_publications;

create policy "Users create scheduled publications only"
on public.youtube_publications
for insert
to authenticated
with check (
  user_id = (select auth.uid())
  and status = 'scheduled'
  and youtube_video_id is null
  and published_at is null
  and last_error is null
);

revoke insert on public.youtube_publications from authenticated;

grant insert (
  user_id,
  production_job_id,
  title,
  description,
  tags,
  playlist_id,
  privacy_status,
  scheduled_at,
  status,
  idempotency_key
) on public.youtube_publications to authenticated;
