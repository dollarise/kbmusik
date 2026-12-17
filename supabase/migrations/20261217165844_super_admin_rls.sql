create or replace function public.is_kbmusik_super_admin()
returns boolean
language sql
stable
set search_path = ''
as $$
  select
    coalesce((select auth.jwt() -> 'app_metadata' ->> 'role') = 'super_admin', false)
    and lower(coalesce((select auth.jwt() ->> 'email'), '')) = 'edi@kbmusik.com';
$$;

revoke all on function public.is_kbmusik_super_admin() from public, anon;
grant execute on function public.is_kbmusik_super_admin() to authenticated;

drop policy if exists "Users read own activity" on public.activity_logs;
create policy "Users read own activity"
on public.activity_logs for select to authenticated
using ((select auth.uid()) = user_id or (select public.is_kbmusik_super_admin()));

drop policy if exists "Users manage own settings" on public.app_settings;
create policy "Users manage own settings"
on public.app_settings for all to authenticated
using ((select auth.uid()) = user_id or (select public.is_kbmusik_super_admin()))
with check ((select auth.uid()) = user_id or (select public.is_kbmusik_super_admin()));

drop policy if exists "Users manage own media" on public.media_assets;
create policy "Users manage own media"
on public.media_assets for all to authenticated
using ((select auth.uid()) = user_id or (select public.is_kbmusik_super_admin()))
with check ((select auth.uid()) = user_id or (select public.is_kbmusik_super_admin()));

drop policy if exists "Users manage own production jobs" on public.production_jobs;
create policy "Users manage own production jobs"
on public.production_jobs for all to authenticated
using ((select auth.uid()) = user_id or (select public.is_kbmusik_super_admin()))
with check ((select auth.uid()) = user_id or (select public.is_kbmusik_super_admin()));

drop policy if exists "Users read own profile" on public.profiles;
create policy "Users read own profile"
on public.profiles for select to authenticated
using ((select auth.uid()) = id or (select public.is_kbmusik_super_admin()));

drop policy if exists "Users update own profile" on public.profiles;
create policy "Users update own profile"
on public.profiles for update to authenticated
using ((select auth.uid()) = id or (select public.is_kbmusik_super_admin()))
with check ((select auth.uid()) = id or (select public.is_kbmusik_super_admin()));

drop policy if exists "Users read own YouTube connection" on public.youtube_connections;
create policy "Users read own YouTube connection"
on public.youtube_connections for select to authenticated
using ((select auth.uid()) = user_id or (select public.is_kbmusik_super_admin()));

drop policy if exists "Users manage own publications" on public.youtube_publications;
create policy "Users manage own publications"
on public.youtube_publications for insert to authenticated
with check ((select auth.uid()) = user_id or (select public.is_kbmusik_super_admin()));

drop policy if exists "Users read own publications" on public.youtube_publications;
create policy "Users read own publications"
on public.youtube_publications for select to authenticated
using ((select auth.uid()) = user_id or (select public.is_kbmusik_super_admin()));

drop policy if exists "Users update own publications" on public.youtube_publications;
create policy "Users update own publications"
on public.youtube_publications for update to authenticated
using ((select auth.uid()) = user_id or (select public.is_kbmusik_super_admin()))
with check ((select auth.uid()) = user_id or (select public.is_kbmusik_super_admin()));
