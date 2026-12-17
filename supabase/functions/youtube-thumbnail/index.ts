import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GOOGLE_CLIENT_ID = Deno.env.get("YOUTUBE_CLIENT_ID")!;
const GOOGLE_CLIENT_SECRET = Deno.env.get("YOUTUBE_CLIENT_SECRET")!;
const TOKEN_ENCRYPTION_KEY = Deno.env.get("TOKEN_ENCRYPTION_KEY") || "";
const APP_BASE_URL = Deno.env.get("APP_BASE_URL") || "";

const corsHeaders = {
  "Access-Control-Allow-Origin": APP_BASE_URL,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

function fromBase64(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

async function decryptToken(value: string) {
  if (!/^[0-9a-fA-F]{64}$/.test(TOKEN_ENCRYPTION_KEY)) {
    throw new Error("TOKEN_ENCRYPTION_KEY belum dikonfigurasi dengan benar.");
  }
  const [version, ivEncoded, cipherEncoded] = value.split(".");
  if (version !== "v1" || !ivEncoded || !cipherEncoded) throw new Error("Format token tersimpan tidak dikenali.");
  const keyBytes = new Uint8Array(TOKEN_ENCRYPTION_KEY.match(/.{2}/g)!.map((part) => parseInt(part, 16)));
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: fromBase64(ivEncoded) },
    key,
    fromBase64(cipherEncoded),
  );
  return new TextDecoder().decode(plain);
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authorization = req.headers.get("Authorization") || "";
  if (!authorization.startsWith("Bearer ")) return json({ error: "Login diperlukan." }, 401);

  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authorization } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return json({ error: "Sesi login tidak valid." }, 401);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  try {
    const body = await req.json();
    const jobId = typeof body.production_job_id === "string" ? body.production_job_id : "";
    if (!jobId) return json({ error: "production_job_id wajib diisi." }, 400);

    const [{ data: job, error: jobError }, { data: connection, error: connectionError }] = await Promise.all([
      admin.from("production_jobs")
        .select("id,user_id,title,status,thumbnail_path")
        .eq("id", jobId)
        .eq("user_id", authData.user.id)
        .maybeSingle(),
      admin.from("youtube_connections")
        .select("encrypted_refresh_token,channel_id,scopes")
        .eq("user_id", authData.user.id)
        .maybeSingle(),
    ]);
    if (jobError || !job || job.status !== "completed") return json({ error: "Video selesai tidak ditemukan." }, 404);
    if (!connection || connectionError) return json({ error: "Hubungkan channel YouTube terlebih dahulu." }, 409);
    if (!job.thumbnail_path || !job.thumbnail_path.startsWith(authData.user.id + "/")) {
      return json({ error: "Thumbnail belum disimpan untuk video ini." }, 409);
    }

    const { data: publication, error: publicationError } = await admin.from("youtube_publications")
      .select("id,youtube_video_id,status")
      .eq("user_id", authData.user.id)
      .eq("production_job_id", job.id)
      .not("youtube_video_id", "is", null)
      .order("published_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (publicationError || !publication?.youtube_video_id || publication.status !== "published") {
      return json({ error: "Video ini belum terkonfirmasi tayang di YouTube. Upload videonya terlebih dahulu." }, 409);
    }
    const scopes = Array.isArray(connection.scopes) ? connection.scopes : [];
    if (!scopes.includes("https://www.googleapis.com/auth/youtube.force-ssl")) {
      return json({ error: "Izin thumbnail belum tersedia. Hubungkan ulang YouTube dan setujui izin pengelolaan channel." }, 403);
    }
    if (!/^[A-Za-z0-9_-]{11}$/.test(publication.youtube_video_id)) {
      return json({ error: "ID video YouTube tidak valid." }, 409);
    }

    const { data: image, error: imageError } = await admin.storage.from("kbmusik-thumbnails").download(job.thumbnail_path);
    if (imageError || !image) return json({ error: "File thumbnail tidak dapat dibaca dari Storage." }, 404);
    if (image.size > 2 * 1024 * 1024) return json({ error: "Ukuran thumbnail YouTube maksimal 2 MB. Kompres gambar lalu simpan ulang." }, 413);
    if (!["image/jpeg", "image/png"].includes(image.type)) {
      return json({ error: "YouTube hanya menerima thumbnail JPEG atau PNG pada alur ini." }, 415);
    }

    const refreshToken = await decryptToken(connection.encrypted_refresh_token);
    const refreshResponse = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: GOOGLE_CLIENT_ID,
        client_secret: GOOGLE_CLIENT_SECRET,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }),
    });
    const refreshed = await refreshResponse.json();
    if (!refreshResponse.ok || !refreshed.access_token) {
      console.error("Google access-token refresh failed", refreshed);
      return json({ error: "Token Google gagal diperbarui. Hubungkan ulang channel YouTube." }, 401);
    }

    const bytes = new Uint8Array(await image.arrayBuffer());
    const uploadResponse = await fetch(
      "https://www.googleapis.com/upload/youtube/v3/thumbnails/set?videoId=" + encodeURIComponent(publication.youtube_video_id),
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + refreshed.access_token,
          "Content-Type": image.type,
        },
        body: bytes,
      },
    );
    const result = await uploadResponse.json();
    if (!uploadResponse.ok) {
      console.error("YouTube thumbnails.set failed", result);
      return json({ error: result.error?.message || "YouTube menolak thumbnail." }, uploadResponse.status);
    }

    await admin.from("activity_logs").insert({
      user_id: authData.user.id,
      event_type: "youtube_thumbnail_updated",
      message: "Thumbnail YouTube diperbarui untuk " + job.title,
      metadata: { production_job_id: job.id, youtube_video_id: publication.youtube_video_id },
    });

    return json({
      success: true,
      youtube_video_id: publication.youtube_video_id,
      thumbnail: result.items?.[0]?.default || null,
    });
  } catch (error) {
    console.error("YouTube thumbnail upload failed", error);
    return json({ error: error instanceof Error ? error.message : "thumbnail_upload_failed" }, 500);
  }
});
