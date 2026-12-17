create unique index if not exists youtube_publications_unique_active_title_per_user
  on public.youtube_publications (
    user_id,
    (lower(regexp_replace(btrim(title), '\\s+', ' ', 'g')))
  )
  where status <> 'cancelled';
