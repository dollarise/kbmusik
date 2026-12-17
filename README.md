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
- Data/auth/queue: dedicated Supabase project `ebaicpkefdmkuzdmafib`; media files are stored in Google Drive.
- Rendering: separate FFmpeg worker; source media and rendered MP4 files are stored in Google Drive.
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

## Implemented workflows

- Background FFmpeg render worker with atomic queue claiming, progress reporting, and stale-job recovery.
- Rendered MP4 and source media stored in the dedicated Google Drive YouTube folder.
- YouTube resumable upload, playlist selection, scheduling, publication history, cancellation, and safe retry.
- Interrupted YouTube uploads resume from a private service-role-only session table; expired sessions move to manual review rather than starting a potentially duplicate upload.
- Playlist insertion checks for an existing entry before adding a video again.
- Separate Google Drive and YouTube OAuth connections and encrypted refresh tokens.

## Remaining verification

- A real end-to-end render and YouTube upload has not been run against the user's channel. The code and database paths have been implemented, but live media processing remains untested.

No credentials, code, or infrastructure are shared with other projects. Secrets belong in deployment environment variables, never in Git.

<!-- Cloudflare Pages deployment trigger: 2026-12-17 -->


## Render worker

The FFmpeg worker lives in `render-worker/` and consumes jobs atomically through the
`kbmusik_claim_next_job` Supabase RPC. It uses exactly one audio asset and one looping
background video, then uploads the finished MP4 to Google Drive. Supabase stores only asset metadata, job state, and queue information (plus small private thumbnails).

Run it in a container built from `render-worker/Dockerfile`. Required environment:
- `SUPABASE_URL`
- `SUPABASE_SERVICE_ROLE_KEY` (server-side secret only)
- Optional: `WORKER_ID`, `POLL_INTERVAL_MS`, `FFMPEG_PRESET`, `FFMPEG_CRF`

The worker must be deployed and running before a queued production job can render.

Google OAuth now requests the `drive.file` scope alongside YouTube scopes. Reconnect the Google account once from Publikasi YouTube to grant Drive access. The Drive Edge Function uses the encrypted refresh token already stored in `youtube_connections`; no Google token is placed in the browser or GitHub. Optional `GOOGLE_DRIVE_FOLDER_ID` places uploads in a specific Drive folder; when unset, files are stored in the connected account's Drive root.


## Separate Google connections

KBMusik keeps Google Drive and YouTube authorization independent. `drive-oauth` stores its encrypted refresh token in `drive_connections` and requests only `drive.file`; `youtube-oauth` stores a separate encrypted refresh token in `youtube_connections` and requests only YouTube scopes. Drive media operations use only the Drive connection. Add the callback `https://ebaicpkefdmkuzdmafib.supabase.co/functions/v1/drive-oauth` to the Google OAuth client's authorized redirect URIs (the existing YouTube callback remains separate).
