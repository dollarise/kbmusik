-- A cancelled schedule frees its time slot, but its title remains part of the channel history.
-- Never allow a previously used title to be scheduled again, regardless of publication status.
drop index if exists public.youtube_publications_unique_active_title_per_user;

create unique index youtube_publications_unique_title_per_user
  on public.youtube_publications (
    user_id,
    (lower(regexp_replace(btrim(title), '[[:space:]]+', ' ', 'g')))
  );
