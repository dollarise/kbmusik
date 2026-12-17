drop policy if exists "Users update own publications" on public.youtube_publications;

create policy "Users manage publication retry and cancel only"
on public.youtube_publications
for update
to authenticated
using (
  user_id = (select auth.uid())
  and status in ('scheduled', 'failed')
  and youtube_video_id is null
)
with check (
  user_id = (select auth.uid())
  and status in ('scheduled', 'cancelled')
  and youtube_video_id is null
);

revoke update on public.youtube_publications from authenticated;
grant update (status, scheduled_at, last_error, updated_at)
on public.youtube_publications to authenticated;
