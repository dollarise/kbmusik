-- Production jobs: users may only create a clean queued job from their own Drive assets.
drop policy if exists "Users manage own production jobs" on public.production_jobs;
create policy "Users read own production jobs"
on public.production_jobs for select to authenticated
using (user_id = (select auth.uid()));
create policy "Users create queued jobs from own assets"
on public.production_jobs for insert to authenticated
with check (
  user_id = (select auth.uid())
  and status = 'queued'
  and progress = 0
  and output_path is null
  and thumbnail_path is null
  and worker_id is null
  and exists (
    select 1 from public.media_assets m
    where m.id = music_asset_id
      and m.user_id = (select auth.uid())
      and m.asset_type = 'audio'
  )
  and exists (
    select 1 from public.media_assets v
    where v.id = background_asset_id
      and v.user_id = (select auth.uid())
      and v.asset_type = 'video'
  )
);
create policy "Users retry failed jobs or update completed thumbnails"
on public.production_jobs for update to authenticated
using (
  user_id = (select auth.uid())
  and (
    (status = 'failed' and output_path is null)
    or status = 'completed'
  )
)
with check (
  user_id = (select auth.uid())
  and (
    (status = 'queued' and output_path is null)
    or status = 'completed'
  )
);

revoke insert, update, delete on public.production_jobs from authenticated;
grant insert (user_id, title, duration_hours, music_asset_id, background_asset_id, status, progress)
on public.production_jobs to authenticated;
grant update (status, progress, worker_id, started_at, finished_at, error_message, updated_at, thumbnail_path)
on public.production_jobs to authenticated;
grant select on public.production_jobs to authenticated;

-- Media metadata: Drive media may be added; thumbnail metadata is tied to a completed owned job.
drop policy if exists "Users manage own media" on public.media_assets;
create policy "Users read own media"
on public.media_assets for select to authenticated
using (user_id = (select auth.uid()));
create policy "Users register own Drive media or job thumbnails"
on public.media_assets for insert to authenticated
with check (
  user_id = (select auth.uid())
  and (
    (
      asset_type in ('audio', 'video')
      and metadata->>'provider' = 'google_drive'
      and metadata->>'drive_file_id' = storage_path
    )
    or
    (
      asset_type = 'thumbnail'
      and storage_path like (select auth.uid()::text) || '/%'
      and exists (
        select 1 from public.production_jobs j
        where j.id::text = metadata->>'production_job_id'
          and j.user_id = (select auth.uid())
          and j.status = 'completed'
      )
    )
  )
);
create policy "Users remove own thumbnail metadata only"
on public.media_assets for delete to authenticated
using (
  user_id = (select auth.uid())
  and asset_type = 'thumbnail'
);

revoke insert, update, delete on public.media_assets from authenticated;
grant insert (user_id, asset_type, name, storage_path, mime_type, size_bytes, metadata)
on public.media_assets to authenticated;
grant delete on public.media_assets to authenticated;
grant select on public.media_assets to authenticated;
