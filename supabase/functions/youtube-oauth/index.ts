import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GOOGLE_CLIENT_ID = Deno.env.get("YOUTUBE_CLIENT_ID")!;
const GOOGLE_CLIENT_SECRET = Deno.env.get("YOUTUBE_CLIENT_SECRET")!;
const REDIRECT_URI = Deno.env.get("YOUTUBE_REDIRECT_URI")!;
const APP_BASE_URL = Deno.env.get("APP_BASE_URL") || "http://localhost:3000";
const TOKEN_ENCRYPTION_KEY = Deno.env.get("TOKEN_ENCRYPTION_KEY") || "";

const SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/youtube.force-ssl",
];

const corsHeaders = {
  // The endpoint enforces Supabase user JWT or the worker service-role bearer token.
  // Wildcard CORS is required because Cloudflare Preview URLs change on each deployment.
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
  "Vary": "Origin",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function base64(bytes: Uint8Array) {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function hex(bytes: Uint8Array) {
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function hashState(state: string) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(state));
  return hex(new Uint8Array(digest));
}

function fromBase64(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function decryptToken(value: string) {
  if (!/^[0-9a-fA-F]{64}$/.test(TOKEN_ENCRYPTION_KEY)) throw new Error("TOKEN_ENCRYPTION_KEY belum dikonfigurasi.");
  const [version, ivEncoded, cipherEncoded] = value.split(".");
  if (version !== "v1" || !ivEncoded || !cipherEncoded) throw new Error("Format token YouTube tersimpan tidak valid.");
  const keyBytes = new Uint8Array(TOKEN_ENCRYPTION_KEY.match(/.{2}/g)!.map((part) => parseInt(part, 16)));
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(ivEncoded) }, key, fromBase64(cipherEncoded));
  return new TextDecoder().decode(plain);
}

async function encryptToken(token: string) {
  if (!/^[0-9a-fA-F]{64}$/.test(TOKEN_ENCRYPTION_KEY)) {
    throw new Error("TOKEN_ENCRYPTION_KEY harus 64 karakter hex (32 byte).");
  }
  const keyBytes = new Uint8Array(TOKEN_ENCRYPTION_KEY.match(/.{2}/g)!.map((part) => parseInt(part, 16)));
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(token));
  return "v1." + base64(iv) + "." + base64(new Uint8Array(cipher));
}

function redirectToApp(status: string, reason?: string) {
  const target = new URL("/pengaturan", APP_BASE_URL);
  target.searchParams.set("youtube", status);
  if (reason) target.searchParams.set("reason", reason.slice(0, 180));
  return Response.redirect(target.toString(), 302);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  const url = new URL(req.url);

  // Google OAuth callback: validates a one-time state, exchanges the code, and stores only an encrypted refresh token.
  if (req.method === "GET" && (url.searchParams.has("code") || url.searchParams.has("error"))) {
    if (url.searchParams.has("error")) return redirectToApp("error", url.searchParams.get("error") || "google_denied");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code || !state) return redirectToApp("error", "missing_code_or_state");

    try {
      const stateHash = await hashState(state);
      const { data: stateRow, error: stateError } = await admin
        .from("youtube_oauth_states")
        .select("user_id,expires_at")
        .eq("state_hash", stateHash)
        .maybeSingle();
      if (stateError || !stateRow || new Date(stateRow.expires_at).getTime() < Date.now()) {
        if (stateRow) await admin.from("youtube_oauth_states").delete().eq("state_hash", stateHash);
        return redirectToApp("error", "state_invalid_or_expired");
      }
      await admin.from("youtube_oauth_states").delete().eq("state_hash", stateHash);

      const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: GOOGLE_CLIENT_ID,
          client_secret: GOOGLE_CLIENT_SECRET,
          redirect_uri: REDIRECT_URI,
          grant_type: "authorization_code",
        }),
      });
      const tokens = await tokenResponse.json();
      if (!tokenResponse.ok) {
        console.error("Google token exchange failed", tokens);
        return redirectToApp("error", "google_token_exchange_failed");
      }
      if (!tokens.refresh_token) return redirectToApp("error", "refresh_token_missing_revoke_old_consent_and_retry");

      const channelResponse = await fetch(
        "https://www.googleapis.com/youtube/v3/channels?part=snippet&mine=true",
        { headers: { Authorization: "Bearer " + tokens.access_token } },
      );
      const channelData = await channelResponse.json();
      const channel = channelData.items?.[0];
      if (!channel?.id) {
        console.error("YouTube channel lookup failed", channelData);
        return redirectToApp("error", "youtube_channel_not_found");
      }

      const encrypted = await encryptToken(tokens.refresh_token);
      const now = new Date().toISOString();
      const { error: saveError } = await admin.from("youtube_connections").upsert({
        user_id: stateRow.user_id,
        channel_id: channel.id,
        channel_title: channel.snippet?.title ?? null,
        channel_handle: channel.snippet?.customUrl ?? null,
        encrypted_refresh_token: encrypted,
        token_key_version: "v1",
        scopes: SCOPES,
        connected_at: now,
        updated_at: now,
      }, { onConflict: "user_id" });
      if (saveError) {
        console.error("Saving YouTube connection failed", saveError);
        return redirectToApp("error", "connection_save_failed");
      }
      return redirectToApp("connected");
    } catch (error) {
      console.error("YouTube OAuth callback failed", error);
      return redirectToApp("error", error instanceof Error ? error.message : "callback_failed");
    }
  }

  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  if (authHeader === "Bearer " + SERVICE_ROLE_KEY) {
    try {
      const body = await req.json();
      if (body.action !== "worker_access_token" || !body.user_id) return json({ error: "Aksi worker tidak dikenal." }, 400);
      const { data: connection, error: connectionError } = await admin.from("youtube_connections")
        .select("encrypted_refresh_token,scopes").eq("user_id", String(body.user_id)).maybeSingle();
      if (connectionError || !connection?.encrypted_refresh_token) return json({ error: "Akun YouTube belum terhubung." }, 404);
      if (!Array.isArray(connection.scopes) || !connection.scopes.includes("https://www.googleapis.com/auth/youtube.upload")) {
        return json({ error: "Izin upload YouTube belum diberikan. Hubungkan ulang YouTube di Pengaturan." }, 403);
      }
      if (body.include_playlist && !connection.scopes.includes("https://www.googleapis.com/auth/youtube.force-ssl")) {
        return json({ error: "Izin pengelolaan playlist belum diberikan. Hubungkan ulang YouTube di Pengaturan." }, 403);
      }
      const refreshToken = await decryptToken(connection.encrypted_refresh_token);
      const refreshed = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET, refresh_token: refreshToken, grant_type: "refresh_token" }),
      });
      const tokens = await refreshed.json();
      if (!refreshed.ok || !tokens.access_token) return json({ error: "Token YouTube gagal diperbarui." }, 502);
      return json({ access_token: tokens.access_token });
    } catch (error) {
      console.error("YouTube worker token error", error);
      return json({ error: error instanceof Error ? error.message : "youtube_worker_token_failed" }, 500);
    }
  }
  if (!authHeader.startsWith("Bearer ")) return json({ error: "Login diperlukan." }, 401);
  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return json({ error: "Sesi login tidak valid." }, 401);

  try {
    const requestBody = await req.clone().json().catch(() => ({}));
    if (requestBody.action === "update_video_privacy") {
      const publicationId = String(requestBody.publication_id || "");
      const privacyStatus = String(requestBody.privacy_status || "");
      if (!publicationId || !["public", "private", "unlisted"].includes(privacyStatus)) {
        return json({ error: "ID publikasi atau pilihan privasi tidak valid." }, 400);
      }
      const { data: publication, error: publicationError } = await admin.from("youtube_publications")
        .select("id,youtube_video_id,status").eq("id", publicationId).eq("user_id", authData.user.id).maybeSingle();
      if (publicationError || !publication?.youtube_video_id) return json({ error: "Video YouTube belum tersedia atau tidak ditemukan." }, 404);
      if (!["published", "uploaded_private", "uploaded_scheduled"].includes(publication.status)) {
        return json({ error: "Privasi hanya dapat diubah setelah video selesai diunggah." }, 409);
      }
      const { data: connection, error: connectionError } = await admin.from("youtube_connections")
        .select("encrypted_refresh_token,scopes").eq("user_id", authData.user.id).maybeSingle();
      if (connectionError || !connection?.encrypted_refresh_token) return json({ error: "Akun YouTube belum terhubung." }, 404);
      if (!Array.isArray(connection.scopes) || !connection.scopes.includes("https://www.googleapis.com/auth/youtube.force-ssl")) {
        return json({ error: "Izin mengubah privasi YouTube belum tersedia. Hubungkan ulang YouTube di Pengaturan." }, 403);
      }
      const refreshToken = await decryptToken(connection.encrypted_refresh_token);
      const refreshed = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET, refresh_token: refreshToken, grant_type: "refresh_token" }),
      });
      const tokens = await refreshed.json();
      if (!refreshed.ok || !tokens.access_token) return json({ error: "Token YouTube gagal diperbarui." }, 502);
      const youtubeResponse = await fetch("https://www.googleapis.com/youtube/v3/videos?part=status", {
        method: "PUT",
        headers: { Authorization: "Bearer " + tokens.access_token, "Content-Type": "application/json" },
        body: JSON.stringify({ id: publication.youtube_video_id, status: { privacyStatus } }),
      });
      const youtubeResult = await youtubeResponse.json();
      if (!youtubeResponse.ok) return json({ error: youtubeResult.error?.message || "YouTube menolak perubahan privasi." }, 502);
      const nextStatus = privacyStatus === "private" ? "uploaded_private" : "published";
      const { error: saveError } = await admin.from("youtube_publications").update({
        privacy_status: privacyStatus, status: nextStatus, updated_at: new Date().toISOString(), last_error: null,
      }).eq("id", publicationId).eq("user_id", authData.user.id);
      if (saveError) return json({ error: "Privasi di YouTube berubah, tetapi riwayat KBMusik gagal diperbarui: " + saveError.message }, 500);
      return json({ success: true, privacy_status: privacyStatus, status: nextStatus });
    }
    if (requestBody.action === "list_playlists") {
      const { data: connection, error: connectionError } = await admin.from("youtube_connections")
        .select("encrypted_refresh_token,scopes").eq("user_id", authData.user.id).maybeSingle();
      if (connectionError || !connection?.encrypted_refresh_token) return json({ error: "Akun YouTube belum terhubung." }, 404);
      if (!Array.isArray(connection.scopes) || !connection.scopes.includes("https://www.googleapis.com/auth/youtube.readonly")) {
        return json({ error: "Izin baca playlist belum tersedia. Hubungkan ulang YouTube di Pengaturan." }, 403);
      }
      const refreshToken = await decryptToken(connection.encrypted_refresh_token);
      const refreshed = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET, refresh_token: refreshToken, grant_type: "refresh_token" }),
      });
      const tokens = await refreshed.json();
      if (!refreshed.ok || !tokens.access_token) return json({ error: "Token YouTube gagal diperbarui." }, 502);
      const response = await fetch("https://www.googleapis.com/youtube/v3/playlists?part=snippet,status&mine=true&maxResults=50", {
        headers: { Authorization: "Bearer " + tokens.access_token },
      });
      const result = await response.json();
      if (!response.ok) return json({ error: result.error?.message || "Gagal mengambil playlist YouTube." }, 502);
      return json({ playlists: (result.items || []).map((item: any) => ({
        id: item.id, title: item.snippet?.title || "Playlist tanpa judul",
        privacyStatus: item.status?.privacyStatus || "private",
      })) });
    }
    if (requestBody.action === "list_uploaded_video_titles") {
      const { data: connection, error: connectionError } = await admin.from("youtube_connections")
        .select("encrypted_refresh_token,scopes").eq("user_id", authData.user.id).maybeSingle();
      if (connectionError || !connection?.encrypted_refresh_token) return json({ error: "Akun YouTube belum terhubung." }, 404);
      if (!Array.isArray(connection.scopes) || !connection.scopes.includes("https://www.googleapis.com/auth/youtube.readonly")) {
        return json({ error: "Izin baca riwayat YouTube belum tersedia. Hubungkan ulang YouTube di Pengaturan." }, 403);
      }
      const refreshToken = await decryptToken(connection.encrypted_refresh_token);
      const refreshed = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET, refresh_token: refreshToken, grant_type: "refresh_token" }),
      });
      const tokens = await refreshed.json();
      if (!refreshed.ok || !tokens.access_token) return json({ error: "Token YouTube gagal diperbarui." }, 502);
      const headers = { Authorization: "Bearer " + tokens.access_token };
      const channelResponse = await fetch("https://www.googleapis.com/youtube/v3/channels?part=contentDetails&mine=true", { headers });
      const channelData = await channelResponse.json();
      if (!channelResponse.ok) return json({ error: channelData.error?.message || "Gagal membaca channel YouTube." }, 502);
      const uploadsPlaylistId = channelData.items?.[0]?.contentDetails?.relatedPlaylists?.uploads;
      if (!uploadsPlaylistId) return json({ error: "Playlist video unggahan channel tidak ditemukan." }, 404);
      const titles: string[] = [];
      let pageToken = "";
      let pages = 0;
      do {
        const params = new URLSearchParams({ part: "snippet", playlistId: uploadsPlaylistId, maxResults: "50" });
        if (pageToken) params.set("pageToken", pageToken);
        const response = await fetch("https://www.googleapis.com/youtube/v3/playlistItems?" + params.toString(), { headers });
        const result = await response.json();
        if (!response.ok) return json({ error: result.error?.message || "Gagal membaca riwayat video YouTube." }, 502);
        for (const item of result.items || []) {
          const title = String(item.snippet?.title || "").trim();
          if (title) titles.push(title);
        }
        pageToken = result.nextPageToken || "";
        pages += 1;
      } while (pageToken && pages < 100);
      return json({ titles, scanned: titles.length, truncated: Boolean(pageToken) });
    }
    const random = crypto.getRandomValues(new Uint8Array(48));
    const state = base64(random).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    const stateHash = await hashState(state);
    const { error: insertError } = await admin.from("youtube_oauth_states").insert({
      state_hash: stateHash,
      user_id: authData.user.id,
      expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
    });
    if (insertError) throw insertError;

    const authorizationUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authorizationUrl.search = new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID,
      redirect_uri: REDIRECT_URI,
      response_type: "code",
      access_type: "offline",
      prompt: "consent",
      include_granted_scopes: "true",
      scope: SCOPES.join(" "),
      state,
    }).toString();
    return json({ authorization_url: authorizationUrl.toString() });
  } catch (error) {
    console.error("Starting YouTube OAuth failed", error);
    return json({ error: error instanceof Error ? error.message : "oauth_start_failed" }, 500);
  }
});
