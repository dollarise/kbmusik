alter table public.youtube_publications drop constraint if exists youtube_publications_status_check;
alter table public.youtube_publications add constraint youtube_publications_status_check
  check (status = any (array[
    'draft','scheduled','upload_requested','uploading','uploaded_scheduled',
    'uploaded_private','published','failed','needs_review','cancelled'
  ]::text[]));
