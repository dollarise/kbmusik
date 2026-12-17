alter table public.media_assets drop constraint if exists media_assets_asset_type_check;
alter table public.media_assets add constraint media_assets_asset_type_check
  check (asset_type = any (array['audio'::text, 'video'::text, 'image'::text, 'thumbnail'::text]));
