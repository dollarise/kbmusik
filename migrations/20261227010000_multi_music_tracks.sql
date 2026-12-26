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
  and (
    cardinality(music_asset_ids) = 0
    or (
      cardinality(music_asset_ids) between 1 and 6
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
    )
  )
  and exists (
    select 1 from public.media_assets legacy_music
    where legacy_music.id = music_asset_id
      and legacy_music.user_id = (select auth.uid())
      and legacy_music.asset_type = 'audio'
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


-- Include selected audio IDs in the claimed job payload for the render worker.
create or replace function public.kbmusik_claim_next_job(p_worker_id text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_job public.production_jobs%rowtype;
  v_music public.media_assets%rowtype;
  v_video public.media_assets%rowtype;
begin
  select * into v_job
  from public.production_jobs
  where status = 'queued'
  order by created_at
  for update skip locked
  limit 1;

  if not found then return null; end if;

  select * into v_music from public.media_assets where id = v_job.music_asset_id and user_id = v_job.user_id;
  select * into v_video from public.media_assets where id = v_job.background_asset_id and user_id = v_job.user_id;

  if v_music.id is null or v_video.id is null then
    update public.production_jobs set status='failed', error_message='File musik atau video latar tidak ditemukan.', finished_at=now(), updated_at=now() where id=v_job.id;
    return null;
  end if;

  update public.production_jobs
  set status='processing', progress=1, worker_id=p_worker_id, attempt_count=attempt_count+1, started_at=now(), updated_at=now(), error_message=null
  where id=v_job.id;

  return jsonb_build_object(
    'id',v_job.id,'user_id',v_job.user_id,'title',v_job.title,'duration_hours',v_job.duration_hours,
    'music_storage_path',v_music.storage_path,'music_name',v_music.name,
    'music_asset_ids',v_job.music_asset_ids,
    'video_storage_path',v_video.storage_path,'video_name',v_video.name
  );
end;
$function$;
