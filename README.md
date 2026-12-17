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
- Data/auth/storage: a dedicated Supabase project.
- Rendering: separate worker process using FFmpeg.
- YouTube: dedicated OAuth client and encrypted refresh-token storage.

No credentials, code, or infrastructure are shared with other projects. Secrets belong in deployment environment variables, never in Git.

## Status

Foundation initialized. Product UI, worker implementation, OAuth flow, and deployment configuration are next.