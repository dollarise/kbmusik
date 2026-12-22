import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GOOGLE_CLIENT_ID = Deno.env.get("YOUTUBE_CLIENT_ID")!;
const GOOGLE_CLIENT_SECRET = Deno.env.get("YOUTUBE_CLIENT_SECRET")!;
const DRIVE_CLIENT_ID = Deno.env.get("DRIVE_CLIENT_ID")!;
const DRIVE_CLIENT_SECRET = Deno.env.get("DRIVE_CLIENT_SECRET")!;
const TOKEN_ENCRYPTION_KEY = Deno.env.get("TOKEN_ENCRYPTION_KEY") || "";
const APP_BASE_URL = Deno.env.get("APP_BASE_URL") || "https://kbmusik.web.id";
const LIVE_STREAMER_URL = (Deno.env.get("LIVE_STREAMER_URL") || "https://kbmusik-live-production.up.railway.app").replace(/\/$/, "");
const LIVE_CONTROL_TOKEN = Deno.env.get("LIVE_CONTROL_TOKEN") || "";

const SCOPES = {
  youtube: "https://www.googleapis.com/auth/youtube.force-ssl",
  drive: "https://www.googleapis.com/auth/drive.file",
};
const ALLOWED_ORIGINS = new Set([
  APP_BASE_URL,
  "https://live.kbmusik.web.id",
  "https://feature-youtube-live-workspa.kbgiling.pages.dev",
  "http://localhost:3000",
]);
function corsHeadersFor(req: Request) {
  const origin = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : APP_BASE_URL,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}
function json(data: unknown, statusOrReq: number | Request = 200, request?: Request) {
  const status = typeof statusOrReq === "number" ? statusOrReq : 200;
  const req = statusOrReq instanceof Request ? statusOrReq : request;
  return new Response(JSON.stringify(data), { status, headers: { ...(req ? corsHeadersFor(req) : {}), "Content-Type": "application/json" } });
}
function fromBase64(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
function toBase64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}
function keyBytes() {
  if (!/^[0-9a-fA-F]{64}$/.test(TOKEN_ENCRYPTION_KEY)) throw new Error("TOKEN_ENCRYPTION_KEY belum dikonfigurasi.");
  return new Uint8Array(TOKEN_ENCRYPTION_KEY.match(/.{2}/g)!.map((part) => parseInt(part, 16)));
}
async function encrypt(value: string) {
  const key = await crypto.subtle.importKey("raw", keyBytes(), "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(value));
  return "v1." + toBase64(iv) + "." + toBase64(new Uint8Array(cipher));
}
async function decrypt(value: string) {
  const [version, iv, cipher] = value.split(".");
  if (version !== "v1" || !iv || !cipher) throw new Error("Format secret LIVE tersimpan tidak valid.");
  const key = await crypto.subtle.importKey("raw", keyBytes(), "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(iv) }, key, fromBase64(cipher));
  return new TextDecoder().decode(plain);
}
async function refreshGoogleToken(userId: string, table: "youtube_connections" | "drive_connections", scope: string, admin: ReturnType<typeof createClient>) {
  const { data: connection, error } = await admin.from(table)
    .select("encrypted_refresh_token,scopes").eq("user_id", userId).maybeSingle();
  if (error || !connection?.encrypted_refresh_token) throw new Error(table === "drive_connections" ? "Google Drive belum terhubung." : "YouTube belum terhubung.");
  if (!Array.isArray(connection.scopes) || !connection.scopes.includes(scope)) {
    throw new Error(table === "drive_connections" ? "Izin Google Drive untuk membaca video belum tersedia." : "Izin YouTube LIVE belum tersedia. Hubungkan ulang YouTube dari Pengaturan.");
  }
  const refreshToken = await decrypt(connection.encrypted_refresh_token);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: table === "drive_connections" ? DRIVE_CLIENT_ID : GOOGLE_CLIENT_ID, client_secret: table === "drive_connections" ? DRIVE_CLIENT_SECRET : GOOGLE_CLIENT_SECRET, refresh_token: refreshToken, grant_type: "refresh_token" }),
  });
  const tokens = await response.json();
  if (!response.ok || !tokens.access_token) throw new Error("Token Google gagal diperbarui.");
  return tokens.access_token as string;
}
async function youtubeApi(accessToken: string, url: string, init: RequestInit = {}) {
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: "Bearer " + accessToken, "Content-Type": "application/json", ...(init.headers || {}) },
  });
  const body = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(body.error?.message || "YouTube API gagal: HTTP " + response.status);
  return body;
}
async function streamer(path: string, body?: unknown, method = "POST") {
  if (!LIVE_STREAMER_URL || !LIVE_CONTROL_TOKEN) throw new Error("LIVE_STREAMER_URL dan LIVE_CONTROL_TOKEN belum disiapkan pada Supabase Edge Function Secrets.");
  const response = await fetch(LIVE_STREAMER_URL + path, {
    method,
    headers: { Authorization: "Bearer " + LIVE_CONTROL_TOKEN, "Content-Type": "application/json" },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  const result = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(result.detail || result.error || "LIVE streamer gagal: HTTP " + response.status);
  return result;
}
function publicSession(row: Record<string, unknown>) {
  return {
    id: row.id, source_asset_id: row.source_asset_id, title: row.title, description: row.description,
    scheduled_start_at: row.scheduled_start_at, scheduled_end_at: row.scheduled_end_at,
    privacy_status: row.privacy_status, status: row.status, youtube_broadcast_id: row.youtube_broadcast_id,
    watch_url: row.watch_url, started_at: row.started_at, ended_at: row.ended_at,
    last_error: row.last_error, created_at: row.created_at,
  };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(req) });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, req);
  const authorization = req.headers.get("Authorization") || "";
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });

  if (LIVE_CONTROL_TOKEN && authorization === "Bearer " + LIVE_CONTROL_TOKEN) {
    try {
      const internal = await req.json();
      const action = String(internal.action || "");
      if (action === "claim_due") {
        const now = new Date().toISOString();
        const { data: due, error: dueError } = await admin.from("youtube_live_sessions").select("*")
          .in("status", ["scheduled", "starting", "live"]).lte("scheduled_start_at", now)
          .order("scheduled_start_at", { ascending: true }).limit(1).maybeSingle();
        if (dueError) throw dueError;
        if (!due) return json({ sessions: [] }, req);
        const { data: claimed, error: claimError } = await admin.from("youtube_live_sessions")
          .update({ status: "starting", updated_at: now }).eq("id", due.id)
          .in("status", ["scheduled", "starting", "live"]).select("*").maybeSingle();
        if (claimError) throw claimError;
        if (!claimed) return json({ sessions: [] }, req);
        try {
          const { data: asset, error: assetError } = await admin.from("media_assets").select("storage_path")
            .eq("id", claimed.source_asset_id).eq("user_id", claimed.user_id).maybeSingle();
          if (assetError || !asset?.storage_path) throw new Error("File video sumber tidak ditemukan.");
          const [driveToken, streamKey] = await Promise.all([
            refreshGoogleToken(claimed.user_id, "drive_connections", SCOPES.drive, admin),
            decrypt(claimed.encrypted_stream_key),
          ]);
          return json({ sessions: [{
            session_id: claimed.id,
            video_url: "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(asset.storage_path) + "?alt=media",
            video_headers: { Authorization: "Bearer " + driveToken },
            rtmp_url: claimed.ingestion_address,
            stream_key: streamKey,
          }] }, req);
        } catch (error) {
          await admin.from("youtube_live_sessions").update({
            status: "failed", last_error: error instanceof Error ? error.message.slice(0, 500) : "Sumber LIVE gagal disiapkan.",
            updated_at: new Date().toISOString(),
          }).eq("id", claimed.id);
          return json({ sessions: [] }, req);
        }
      }
      if (action === "mark_live" || action === "mark_failed") {
        const sessionId = String(internal.session_id || "");
        if (!sessionId) return json({ error: "session_id wajib diisi." }, 400, req);
        const patch = action === "mark_live"
          ? { status: "live", started_at: new Date().toISOString(), last_error: null, updated_at: new Date().toISOString() }
          : { status: "failed", last_error: String(internal.error || "Proses streaming berhenti.").slice(0, 500), updated_at: new Date().toISOString() };
        const { error } = await admin.from("youtube_live_sessions").update(patch).eq("id", sessionId);
        if (error) throw error;
        return json({ ok: true }, req);
      }
      return json({ error: "Aksi internal LIVE tidak dikenal." }, 400, req);
    } catch (error) {
      console.error("YouTube LIVE internal action failed", error);
      return json({ error: error instanceof Error ? error.message : "live_internal_failed" }, 500, req);
    }
  }

  if (!authorization.startsWith("Bearer ")) return json({ error: "Login diperlukan." }, 401, req);
  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return json({ error: "Sesi login tidak valid." }, 401, req);
  const userId = authData.user.id;

  try {
    const body = await req.json();
    const action = String(body.action || "");

    if (action === "list") {
      const { data: sessions, error: sessionError } = await admin.from("youtube_live_sessions")
        .select("*").eq("user_id", userId).order("created_at", { ascending: false }).limit(50);
      if (sessionError) throw sessionError;

      // Read the actual video files from the user's dedicated Google Drive/YouTube folder.
      // Mirror their Drive IDs into media_assets so the existing LIVE session FK remains valid.
      let driveNotice: string | null = null;
      let driveFileIds: string[] = [];
      const { data: driveConnection, error: driveConnectionError } = await admin.from("drive_connections")
        .select("youtube_folder_id").eq("user_id", userId).maybeSingle();
      if (driveConnectionError) throw driveConnectionError;

      if (!driveConnection?.youtube_folder_id) {
        driveNotice = "Folder YouTube belum disiapkan. Buka Pengaturan dan siapkan folder YouTube di Google Drive.";
      } else {
        const driveToken = await refreshGoogleToken(userId, "drive_connections", SCOPES.drive, admin);
        const query = new URLSearchParams({
          q: "'" + driveConnection.youtube_folder_id + "' in parents and trashed = false and mimeType contains 'video/'",
          pageSize: "100",
          orderBy: "createdTime desc",
          fields: "files(id,name,mimeType,size,createdTime,webViewLink,properties)",
          spaces: "drive",
        });
        const driveResponse = await fetch("https://www.googleapis.com/drive/v3/files?" + query.toString(), {
          headers: { Authorization: "Bearer " + driveToken },
        });
        const drivePayload = await driveResponse.json().catch(() => ({}));
        if (!driveResponse.ok) throw new Error(drivePayload.error?.message || "Gagal memuat video dari Google Drive.");
        const driveFiles = Array.isArray(drivePayload.files) ? drivePayload.files : [];
        driveFileIds = driveFiles.map((file: Record<string, unknown>) => String(file.id));
        if (driveFiles.length) {
          const existingIds = driveFiles.map((file: Record<string, unknown>) => String(file.id));
          const { data: existingAssets, error: existingError } = await admin.from("media_assets")
            .select("storage_path,metadata").eq("user_id", userId).in("storage_path", existingIds);
          if (existingError) throw existingError;
          const existingMetadata = new Map((existingAssets || []).map((row: Record<string, any>) => [row.storage_path, row.metadata || {}]));
          const rows = driveFiles.map((file: Record<string, unknown>) => {
            const fileId = String(file.id);
            const previous = existingMetadata.get(fileId) || {};
            const driveProperties = file.properties && typeof file.properties === "object"
              ? file.properties as Record<string, string> : {};
            return {
              user_id: userId,
              asset_type: "video",
              name: String(file.name || "Video tanpa judul"),
              storage_path: fileId,
              mime_type: String(file.mimeType || "video/mp4"),
              size_bytes: file.size ? Number(file.size) : null,
              metadata: {
                ...previous,
                source: "google_drive_youtube_folder",
                live_selected: driveProperties.kbmusik_live_selected === "true" || previous.live_selected === true,
                web_view_link: file.webViewLink || null,
                drive_created_time: file.createdTime || null,
              },
            };
          });
          const { error: syncError } = await admin.from("media_assets")
            .upsert(rows, { onConflict: "user_id,storage_path" });
          if (syncError) throw syncError;
        }
      }

      if (!driveFileIds.length) {
        return json({ sessions: (sessions || []).map(publicSession), assets: [], drive_notice: driveNotice }, req);
      }
      const { data: allAssets, error: assetError } = await admin.from("media_assets")
        .select("id,name,asset_type,mime_type,duration_seconds,created_at,metadata")
        .eq("user_id", userId).eq("asset_type", "video").in("storage_path", driveFileIds)
        .order("created_at", { ascending: false }).limit(100);
      if (assetError) throw assetError;
      const availableAssets = allAssets || [];
      const selectedAssets = availableAssets.filter((asset: Record<string, any>) => asset.metadata?.live_selected === true);
      const publicAsset = (asset: Record<string, any>) => ({
        id: asset.id, name: asset.name, asset_type: asset.asset_type,
        mime_type: asset.mime_type, duration_seconds: asset.duration_seconds,
      });
      return json({
        sessions: (sessions || []).map(publicSession),
        assets: selectedAssets.map(publicAsset),
        available_assets: availableAssets.map(publicAsset),
        drive_notice: driveNotice,
      }, req);
    }

    if (action === "remove_asset") {
      const assetId = String(body.asset_id || "");
      if (!assetId) return json({ error: "Video wajib dipilih." }, 400, req);
      const { data: asset, error: assetError } = await admin.from("media_assets")
        .select("id,storage_path,mime_type").eq("id", assetId).eq("user_id", userId).maybeSingle();
      if (assetError || !asset || !asset.mime_type?.startsWith("video/") || !asset.storage_path) {
        return json({ error: "Video tidak ditemukan pada akun ini." }, 404, req);
      }
      const { data: linkedSessions, error: linkedError } = await admin.from("youtube_live_sessions")
        .select("id").eq("source_asset_id", assetId).limit(1);
      if (linkedError) throw linkedError;
      if (linkedSessions?.length) {
        return json({ error: "Video ini sudah memiliki riwayat LIVE. Gunakan tombol Kembalikan ke Video Jadi agar riwayat tetap aman." }, 409, req);
      }
      const { error: deleteError } = await admin.from("media_assets").delete()
        .eq("id", assetId).eq("user_id", userId);
      if (deleteError) throw deleteError;
      return json({ ok: true, drive_file_preserved: true }, req);
    }

    if (action === "select_asset" || action === "unselect_asset") {
      const assetId = String(body.asset_id || "");
      if (!assetId) return json({ error: "Video wajib dipilih." }, 400, req);
      const { data: asset, error: assetError } = await admin.from("media_assets")
        .select("id,metadata,storage_path,mime_type").eq("id", assetId).eq("user_id", userId).maybeSingle();
      if (assetError || !asset || !asset.mime_type?.startsWith("video/") || !asset.storage_path) {
        return json({ error: "Video Google Drive tidak ditemukan pada akun ini." }, 404, req);
      }
      const metadata = { ...(asset.metadata || {}), live_selected: action === "select_asset" };
      const { error: updateError } = await admin.from("media_assets").update({ metadata })
        .eq("id", assetId).eq("user_id", userId);
      if (updateError) throw updateError;
      return json({ ok: true, selected: action === "select_asset" }, req);
    }

    if (action === "prepare") {
      const assetId = String(body.asset_id || "");
      const title = String(body.title || "").trim();
      const description = String(body.description || "").trim().slice(0, 5000);
      const scheduledStart = new Date(String(body.scheduled_start_at || ""));
      const privacy = ["private", "unlisted", "public"].includes(body.privacy_status) ? body.privacy_status : "private";
      if (!assetId || title.length < 3 || title.length > 100 || !Number.isFinite(scheduledStart.getTime()) || scheduledStart.getTime() < Date.now() + 5 * 60 * 1000) {
        return json({ error: "Pilih video, isi judul, dan jadwalkan minimal 5 menit dari sekarang." }, 400, req);
      }
      const { data: asset, error: assetError } = await admin.from("media_assets")
        .select("id,name,storage_path,mime_type").eq("id", assetId).eq("user_id", userId).maybeSingle();
      if (assetError || !asset) return json({ error: "Video sumber tidak ditemukan pada akun ini." }, 404, req);
      if (!asset.mime_type?.startsWith("video/") || !asset.storage_path) return json({ error: "File sumber harus berupa video yang tersimpan di Google Drive." }, 400, req);
      if (asset.metadata?.live_selected !== true) return json({ error: "Pilih video ini ke daftar Video Live terlebih dahulu." }, 400, req);

      const youtubeToken = await refreshGoogleToken(userId, "youtube_connections", SCOPES.youtube, admin);
      const broadcast = await youtubeApi(youtubeToken, "https://youtube.googleapis.com/youtube/v3/liveBroadcasts?part=snippet,status,contentDetails", {
        method: "POST",
        body: JSON.stringify({
          snippet: { title, description, scheduledStartTime: scheduledStart.toISOString() },
          status: { privacyStatus: privacy, selfDeclaredMadeForKids: false },
          contentDetails: { enableAutoStart: true, enableAutoStop: true, enableDvr: true, recordFromStart: true },
        }),
      });
      let stream: Record<string, any> | null = null;
      try {
        stream = await youtubeApi(youtubeToken, "https://youtube.googleapis.com/youtube/v3/liveStreams?part=snippet,cdn,contentDetails", {
          method: "POST",
          body: JSON.stringify({
            snippet: { title: title + " — Stream" },
            cdn: { frameRate: "30fps", ingestionType: "rtmp", resolution: "1080p" },
            contentDetails: { isReusable: false },
          }),
        });
        await youtubeApi(youtubeToken, "https://youtube.googleapis.com/youtube/v3/liveBroadcasts/bind?id=" + encodeURIComponent(broadcast.id) + "&part=id,contentDetails&streamId=" + encodeURIComponent(stream.id), { method: "POST" });
      } catch (error) {
        if (broadcast.id) await youtubeApi(youtubeToken, "https://youtube.googleapis.com/youtube/v3/liveBroadcasts?id=" + encodeURIComponent(broadcast.id), { method: "DELETE" }).catch(() => null);
        if (stream?.id) await youtubeApi(youtubeToken, "https://youtube.googleapis.com/youtube/v3/liveStreams?id=" + encodeURIComponent(stream.id), { method: "DELETE" }).catch(() => null);
        throw error;
      }
      const streamKey = stream?.cdn?.ingestionInfo?.streamName;
      const ingestionAddress = stream?.cdn?.ingestionInfo?.ingestionAddress;
      if (!broadcast.id || !stream?.id || !streamKey || !ingestionAddress) throw new Error("YouTube tidak mengembalikan konfigurasi stream lengkap.");
      const encryptedKey = await encrypt(streamKey);
      const { data: session, error: saveError } = await admin.from("youtube_live_sessions").insert({
        user_id: userId, source_asset_id: asset.id, title, description,
        scheduled_start_at: scheduledStart.toISOString(), privacy_status: privacy, status: "draft",
        youtube_broadcast_id: broadcast.id, youtube_stream_id: stream.id,
        encrypted_stream_key: encryptedKey, ingestion_address: ingestionAddress,
        watch_url: "https://www.youtube.com/watch?v=" + broadcast.id,
      }).select("*").single();
      if (saveError) throw saveError;
      return json({ session: publicSession(session), message: "Broadcast YouTube dan stream berhasil disiapkan. Jadwalkan pengiriman dari menu LIVE." }, req);
    }

    if (action === "schedule") {
      const sessionId = String(body.session_id || "");
      const { data: session, error } = await admin.from("youtube_live_sessions").select("*").eq("id", sessionId).eq("user_id", userId).maybeSingle();
      if (error || !session) return json({ error: "Sesi LIVE tidak ditemukan." }, 404, req);
      if (!["draft", "failed"].includes(session.status)) return json({ error: "Sesi LIVE ini tidak berada dalam status yang dapat dijadwalkan." }, 409, req);
      const startAt = new Date(session.scheduled_start_at);
      if (!Number.isFinite(startAt.getTime()) || startAt.getTime() < Date.now() + 60 * 1000) return json({ error: "Waktu mulai harus minimal 1 menit dari sekarang." }, 400, req);
      if (!LIVE_CONTROL_TOKEN || !LIVE_STREAMER_URL) return json({ error: "Kontrol Railway LIVE belum dikonfigurasi pada Supabase Edge Function Secrets." }, 503, req);
      const { data: updated, error: updateError } = await admin.from("youtube_live_sessions")
        .update({ status: "scheduled", last_error: null, updated_at: new Date().toISOString() })
        .eq("id", session.id).eq("user_id", userId).select("*").single();
      if (updateError) throw updateError;
      return json({ session: publicSession(updated), message: "LIVE dijadwalkan. Railway akan mengambil jadwal dan mulai streaming otomatis pada waktunya." }, req);
    }

    if (action === "stop") {
      const sessionId = String(body.session_id || "");
      const { data: session, error } = await admin.from("youtube_live_sessions").select("id,status").eq("id", sessionId).eq("user_id", userId).maybeSingle();
      if (error || !session) return json({ error: "Sesi LIVE tidak ditemukan." }, 404, req);
      await streamer("/stop");
      const { data: updated, error: updateError } = await admin.from("youtube_live_sessions")
        .update({ status: "cancelled", ended_at: new Date().toISOString(), updated_at: new Date().toISOString() })
        .eq("id", session.id).eq("user_id", userId).select("*").single();
      if (updateError) throw updateError;
      return json({ session: publicSession(updated), message: "Siaran atau jadwal LIVE dihentikan." }, req);
    }

    if (action === "status") {
      const sessionId = String(body.session_id || "");
      const { data: session, error } = await admin.from("youtube_live_sessions").select("*").eq("id", sessionId).eq("user_id", userId).maybeSingle();
      if (error || !session) return json({ error: "Sesi LIVE tidak ditemukan." }, 404, req);
      const status = await streamer("/status", undefined, "GET");
      const running = Boolean(status.process_running);
      const nextStatus = running ? "live" : session.status;
      if (nextStatus !== session.status) await admin.from("youtube_live_sessions").update({ status: nextStatus, started_at: session.started_at || new Date().toISOString(), updated_at: new Date().toISOString() }).eq("id", session.id);
      return json({ session: publicSession({ ...session, status: nextStatus }), streamer: status }, req);
    }

    return json({ error: "Aksi LIVE tidak dikenal." }, 400, req);
  } catch (error) {
    console.error("YouTube LIVE action failed", error);
    return json({ error: error instanceof Error ? error.message : "youtube_live_failed" }, 500, req);
  }
});
