-- Allow each production to combine one to six independently uploaded ambient music tracks.
alter table public.production_jobs
  add column if not exists music_asset_ids uuid[] not null default '{}'::uuid[];

update public.production_jobs
set music_asset_ids = array[music_asset_id]
where music_asset_id is not null
  and cardinality(music_asset_ids) = 0;

alter table public.production_jobs
  drop constraint if exists production_jobs_music_asset_ids_limit;
alter table public.production_jobs
  add constraint production_jobs_music_asset_ids_limit
  check (cardinality(music_asset_ids) between 0 and 6);

drop policy if exists "Users create queued jobs from own assets" on public.production_jobs;
create policy "Users create queued jobs from own assets"
on public.production_jobs for insert to authenticated
with check (
  user_id = (select auth.uid())
  and status = 'queued'
  and progress = 0
  and output_path is null
  and thumbnail_path is null
  and worker_id is null
  and cardinality(music_asset_ids) between 1 and 6
  and music_asset_id = music_asset_ids[1]
  and not exists (
    select 1
    from unnest(music_asset_ids) as selected(asset_id)
    where not exists (
      select 1 from public.media_assets m
      where m.id = selected.asset_id
        and m.user_id = (select auth.uid())
        and m.asset_type = 'audio'
    )
  )
  and exists (
    select 1 from public.media_assets v
    where v.id = background_asset_id
      and v.user_id = (select auth.uid())
      and v.asset_type = 'video'
  )
);

revoke insert on public.production_jobs from authenticated;
grant insert (user_id, title, duration_hours, music_asset_id, music_asset_ids, background_asset_id, status, progress)
on public.production_jobs to authenticated;
