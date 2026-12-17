# kbmusik

Independent ambient music and long-form video production workspace.

## Product scope

- Create ambient music/video production jobs (1–6 hours and 8 hours).
- Queue-based rendering with isolated background workers.
- Track render progress, retries, failures, and completed outputs.
- Manage generated videos and thumbnails.
- Connect a YouTube channel with a dedicated OAuth application.
- Prepare metadata, playlists, privacy, scheduling, and upload status.
- Keep publication idempotent to avoid duplicate uploads.

## Architecture

- Web application: Next.js App Router + TypeScript.
- Data/auth/storage: dedicated Supabase project `ebaicpkefdmkuzdmafib`.
- Rendering: separate worker process using FFmpeg (not yet implemented in this repository).
- YouTube OAuth and thumbnail publishing: Supabase Edge Functions.
- Refresh tokens are AES-GCM encrypted before being stored; browser roles cannot read the encrypted token column.

## Implemented

- Private email magic-link sign-in page.
- Video Jadi page with private thumbnail upload, preview, replacement, and deletion.
- Private `kbmusik-thumbnails` bucket (JPEG/PNG, maximum 2 MB).
- YouTube OAuth start/callback function with one-time expiring state.
- YouTube channel connection screen.
- `youtube-thumbnail` function to update the thumbnail of a video that already has a YouTube video ID.\n- Thumbnail files are limited to JPEG/PNG at 2 MB, matching the YouTube upload endpoint.

## Required deployment secrets

Set these in Supabase Dashboard → Edge Functions → Secrets. Never commit them to Git:

- `YOUTUBE_CLIENT_ID`
- `YOUTUBE_CLIENT_SECRET`
- `YOUTUBE_REDIRECT_URI=https://ebaicpkefdmkuzdmafib.supabase.co/functions/v1/youtube-oauth`
- `TOKEN_ENCRYPTION_KEY` (32 random bytes as 64 hexadecimal characters)
- `APP_BASE_URL` (the public origin of the deployed kbmusik web app)

The Google OAuth consent screen must include the YouTube scopes used by the function, and the redirect URI must match exactly.

## Not yet implemented

- Background render worker and production-job creation flow.
- Full YouTube video upload, playlist selection, scheduling, and publication retry workflow.
- End-to-end OAuth and thumbnail test with the user's Google OAuth credentials.

No credentials, code, or infrastructure are shared with other projects. Secrets belong in deployment environment variables, never in Git.

<!-- Cloudflare Pages deployment trigger: 2026-12-17 -->


## Render worker

The FFmpeg worker lives in `render-worker/` and consumes jobs atomically through the
`kbmusik_claim_next_job` Supabase RPC. It uses exactly one audio asset and one looping
background video, then writes the MP4 to the private `kbmusik-renders` bucket.

Run it in a container built from `render-worker/Dockerfile`. Required environment:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side secret only)
- Optional: `WORKER_ID`, `POLL_INTERVAL_MS`, `FFMPEG_PRESET`, `FFMPEG_CRF`

The worker must be deployed and running before a queued production job can render.
