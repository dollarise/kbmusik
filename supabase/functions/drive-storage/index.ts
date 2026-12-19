import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GOOGLE_CLIENT_ID = Deno.env.get("DRIVE_CLIENT_ID")!;
const GOOGLE_CLIENT_SECRET = Deno.env.get("DRIVE_CLIENT_SECRET")!;
const TOKEN_ENCRYPTION_KEY = Deno.env.get("TOKEN_ENCRYPTION_KEY") || "";
const DRIVE_FOLDER_ID = Deno.env.get("GOOGLE_DRIVE_FOLDER_ID") || "";
const APP_BASE_URL = Deno.env.get("APP_BASE_URL") || "";

const corsHeaders = {
  "Access-Control-Allow-Origin": APP_BASE_URL,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-drive-action, x-upload-url, content-range",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}
function fromBase64(value: string) {
  const binary = atob(value);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}
async function decryptToken(value: string) {
  if (!/^[0-9a-fA-F]{64}$/.test(TOKEN_ENCRYPTION_KEY)) throw new Error("TOKEN_ENCRYPTION_KEY belum dikonfigurasi.");
  const [version, ivEncoded, cipherEncoded] = value.split(".");
  if (version !== "v1" || !ivEncoded || !cipherEncoded) throw new Error("Format token Google tersimpan tidak valid.");
  const keyBytes = new Uint8Array(TOKEN_ENCRYPTION_KEY.match(/.{2}/g)!.map((part) => parseInt(part, 16)));
  const key = await crypto.subtle.importKey("raw", keyBytes, "AES-GCM", false, ["decrypt"]);
  const plain = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromBase64(ivEncoded) }, key, fromBase64(cipherEncoded));
  return new TextDecoder().decode(plain);
}
async function accessToken(userId: string, admin: ReturnType<typeof createClient>) {
  const { data: connection, error } = await admin.from("drive_connections")
    .select("encrypted_refresh_token,scopes").eq("user_id", userId).maybeSingle();
  if (error || !connection?.encrypted_refresh_token) throw new Error("Hubungkan Google Drive terlebih dahulu dari menu Pengaturan.");
  const scopes = Array.isArray(connection.scopes) ? connection.scopes : [];
  if (!scopes.includes("https://www.googleapis.com/auth/drive.file")) {
    throw new Error("Izin Google Drive belum aktif. Hubungkan Google Drive dari menu Pengaturan.");
  }
  const refreshToken = await decryptToken(connection.encrypted_refresh_token);
  const response = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET, refresh_token: refreshToken, grant_type: "refresh_token" }),
  });
  const tokens = await response.json();
  if (!response.ok || !tokens.access_token) throw new Error("Token Google Drive gagal diperbarui. Hubungkan ulang Google Drive dari menu Pengaturan.");
  return tokens.access_token as string;
}
async function getYoutubeFolderId(userId: string, admin: ReturnType<typeof createClient>) {
  const { data, error } = await admin.from("drive_connections").select("youtube_folder_id").eq("user_id", userId).maybeSingle();
  if (error) throw new Error("Gagal membaca folder YouTube: " + error.message);
  if (!data?.youtube_folder_id) throw new Error("Folder YouTube belum disiapkan. Buka Pengaturan lalu klik Siapkan folder YouTube di Drive.");
  return data.youtube_folder_id as string;
}

async function startUpload(token: string, name: string, mimeType: string, size: number, folderId: string) {
  const metadata: Record<string, unknown> = { name, parents: [folderId] };
  const response = await fetch("https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable&fields=id,name,mimeType,webViewLink", {
    method: "POST",
    headers: {
      Authorization: "Bearer " + token, "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": mimeType || "application/octet-stream", "X-Upload-Content-Length": String(size),
    },
    body: JSON.stringify(metadata),
  });
  if (!response.ok) throw new Error("Google Drive gagal membuat sesi upload: " + (await response.text()).slice(0, 500));
  const uploadUrl = response.headers.get("Location");
  if (!uploadUrl) throw new Error("Google Drive tidak mengembalikan URL sesi upload.");
  return uploadUrl;
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const authorization = req.headers.get("Authorization") || "";
  const isWorker = authorization === "Bearer " + SERVICE_ROLE_KEY;
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  let userId = "";
  if (isWorker) {
    // Worker actions are limited to files belonging to the supplied job owner.
  } else {
    if (!authorization.startsWith("Bearer ")) return json({ error: "Login diperlukan." }, 401);
    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authorization } }, auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data, error } = await userClient.auth.getUser();
    if (error || !data.user) return json({ error: "Sesi login tidak valid." }, 401);
    userId = data.user.id;
  }

  if (req.headers.get("x-drive-action") === "upload_chunk") {
    if (isWorker || !userId) return json({ error: "Aksi tidak diizinkan." }, 403);
    try {
      const uploadUrl = req.headers.get("x-upload-url") || "";
      const range = req.headers.get("Content-Range") || "";
      const target = new URL(uploadUrl);
      if (target.protocol !== "https:" || target.hostname !== "www.googleapis.com" || !target.pathname.startsWith("/upload/drive/v3/files")) {
        return json({ error: "URL sesi upload Google Drive tidak valid." }, 400);
      }
      const rangeParts = range.startsWith("bytes ") ? range.slice(6).split("/") : [];
      const spanParts = rangeParts[0]?.split("-") || [];
      if (rangeParts.length !== 2 || spanParts.length !== 2 || !spanParts.every((part) => /^[0-9]+$/.test(part)) || !/^[0-9]+$/.test(rangeParts[1]) || !req.body) {
        return json({ error: "Potongan file atau rentang upload tidak valid." }, 400);
      }
      const upstream = await fetch(target.toString(), {
        method: "PUT",
        headers: { "Content-Range": range, "Content-Type": "application/octet-stream" },
        body: req.body,
      });
      if (upstream.status === 308) return json({ upload_status: 308, range: upstream.headers.get("Range") || null });
      const payload = await upstream.text();
      if (!upstream.ok) return json({ error: "Google Drive menolak upload: " + payload.slice(0, 500) }, upstream.status);
      let uploaded: unknown = {};
      try { uploaded = JSON.parse(payload); } catch { /* empty response */ }
      return json({ upload_status: 200, file: uploaded });
    } catch (error) {
      console.error("Drive chunk proxy failed", error);
      return json({ error: error instanceof Error ? error.message : "drive_chunk_upload_failed" }, 502);
    }
  }

  try {
    const body = await req.json();
    const action = String(body.action || "");
    if (action === "file_info" && !isWorker) {
      const fileId = String(body.file_id || "");
      if (!fileId) return json({ error: "file_id wajib diisi." }, 400);
      const [{ data: asset }, { data: job }] = await Promise.all([
        admin.from("media_assets").select("id").eq("user_id", userId).eq("storage_path", fileId).maybeSingle(),
        admin.from("production_jobs").select("id").eq("user_id", userId).eq("output_path", fileId).maybeSingle(),
      ]);
      if (!asset && !job) return json({ error: "File tidak ditemukan pada workspace ini." }, 404);
      const token = await accessToken(userId, admin);
      const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?fields=id,name,mimeType,webViewLink,size", {
        headers: { Authorization: "Bearer " + token },
      });
      const result = await response.json();
      return response.ok ? json(result) : json({ error: result.error?.message || "File Drive tidak ditemukan." }, response.status);
    }

    if (action === "mark_live" && !isWorker) {
      const jobId = String(body.job_id || "");
      if (!jobId) return json({ error: "job_id wajib diisi." }, 400);
      const { data: job, error: jobError } = await admin.from("production_jobs")
        .select("id,output_path,status").eq("id", jobId).eq("user_id", userId).maybeSingle();
      if (jobError || !job?.output_path || job.status !== "completed") {
        return json({ error: "Video hasil render selesai tidak ditemukan pada akun ini." }, 404);
      }
      const folderId = await getYoutubeFolderId(userId, admin);
      const token = await accessToken(userId, admin);
      const fileId = String(job.output_path);
      const fileUrl = "https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?fields=id,name,mimeType,parents,trashed,properties";
      const fileResponse = await fetch(fileUrl, { headers: { Authorization: "Bearer " + token } });
      const file = await fileResponse.json();
      if (!fileResponse.ok || file.trashed || !String(file.mimeType || "").startsWith("video/") ||
          !Array.isArray(file.parents) || !file.parents.includes(folderId)) {
        return json({ error: "Video tidak ditemukan di folder YouTube Google Drive milik akun ini." }, 404);
      }
      const properties = { ...(file.properties || {}), kbmusik_live_selected: "true" };
      const updateResponse = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?fields=id,name,properties", {
        method: "PATCH",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ properties }),
      });
      const updated = await updateResponse.json();
      if (!updateResponse.ok) return json({ error: updated.error?.message || "Penanda Video Live gagal disimpan di Google Drive." }, updateResponse.status);
      const { error: markError } = await admin.from("production_jobs")
        .update({ live_selected_at: new Date().toISOString() })
        .eq("id", jobId).eq("user_id", userId);
      if (markError) throw new Error("Video sudah ditandai untuk LIVE, tetapi daftar Video Jadi gagal diperbarui: " + markError.message);
      return json({ success: true, file_id: fileId, name: updated.name || file.name });
    }
    if (action === "delete_short_output" && !isWorker) {
      const jobId = String(body.job_id || "");
      if (!jobId) return json({ error: "job_id wajib diisi." }, 400);
      const { data: job, error: jobError } = await admin.from("shorts_jobs")
        .select("id,output_drive_id,status").eq("id", jobId).eq("user_id", userId).maybeSingle();
      if (jobError || !job) return json({ error: "Short tidak ditemukan pada akun ini." }, 404);
      if (job.status === "processing" || job.status === "queued") {
        return json({ error: "Short yang masih dalam antrean atau sedang dirender tidak dapat dihapus." }, 409);
      }
      if (job.output_drive_id) {
        const folderId = await getYoutubeFolderId(userId, admin);
        const token = await accessToken(userId, admin);
        const fileId = String(job.output_drive_id);
        const metadataResponse = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?fields=id,mimeType,parents,trashed", {
          headers: { Authorization: "Bearer " + token },
        });
        const metadata = await metadataResponse.json();
        if (!metadataResponse.ok || metadata.trashed || !String(metadata.mimeType || "").startsWith("video/") ||
            !Array.isArray(metadata.parents) || !metadata.parents.includes(folderId)) {
          return json({ error: "File Short tidak ditemukan di folder YouTube milik akun ini." }, 404);
        }
        const trashResponse = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId), {
          method: "PATCH",
          headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
          body: JSON.stringify({ trashed: true }),
        });
        if (!trashResponse.ok) {
          const failure = await trashResponse.json();
          throw new Error(failure.error?.message || "Google Drive gagal memindahkan Short ke Sampah.");
        }
      }
      const { error: removeError } = await admin.from("shorts_jobs").delete().eq("id", jobId).eq("user_id", userId);
      if (removeError) throw new Error("File sudah dipindahkan ke Sampah, tetapi catatan Short gagal dihapus: " + removeError.message);
      return json({ success: true, trashed: Boolean(job.output_drive_id) });
    }
    if (action === "delete_published_output" && !isWorker) {
      const jobId = String(body.job_id || "");
      if (!jobId) return json({ error: "job_id wajib diisi." }, 400);
      const { data: job, error: jobError } = await admin.from("production_jobs")
        .select("id,output_path,status").eq("id", jobId).eq("user_id", userId).maybeSingle();
      if (jobError || !job?.output_path || job.status !== "completed") {
        return json({ error: "Hasil render selesai tidak ditemukan pada akun ini." }, 404);
      }
      const { data: published, error: publicationError } = await admin.from("youtube_publications")
        .select("id").eq("user_id", userId).eq("production_job_id", jobId)
        .eq("status", "published").not("youtube_video_id", "is", null).limit(1).maybeSingle();
      if (publicationError) throw new Error("Gagal memverifikasi status YouTube: " + publicationError.message);
      if (!published) return json({ error: "File hanya dapat dihapus setelah video terkonfirmasi tayang di YouTube." }, 403);
      const folderId = await getYoutubeFolderId(userId, admin);
      const token = await accessToken(userId, admin);
      const fileId = String(job.output_path);
      const metadataResponse = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?fields=id,name,mimeType,parents,trashed", {
        headers: { Authorization: "Bearer " + token },
      });
      const metadata = await metadataResponse.json();
      if (!metadataResponse.ok || metadata.trashed || metadata.mimeType !== "video/mp4" ||
          !Array.isArray(metadata.parents) || !metadata.parents.includes(folderId)) {
        return json({ error: "File MP4 tidak ditemukan di folder YouTube milik akun ini." }, 404);
      }
      const trashResponse = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId), {
        method: "PATCH",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ trashed: true }),
      });
      if (!trashResponse.ok) {
        const failure = await trashResponse.json();
        throw new Error(failure.error?.message || "Google Drive gagal memindahkan file ke Sampah.");
      }
      const { error: updateError } = await admin.from("production_jobs").update({ output_path: null })
        .eq("id", jobId).eq("user_id", userId).eq("output_path", fileId);
      if (updateError) throw new Error("File sudah dipindahkan ke Sampah, tetapi catatan hasil render belum diperbarui: " + updateError.message);
      return json({ success: true, trashed: true });
    }
    if (action === "ensure_youtube_folder") {
      if (isWorker) return json({ error: "Action tidak diizinkan." }, 403);
      const token = await accessToken(userId, admin);
      const q = new URLSearchParams({
        q: "name = 'YouTube' and mimeType = 'application/vnd.google-apps.folder' and trashed = false",
        fields: "files(id,name,mimeType,webViewLink)",
        pageSize: "10",
      });
      const lookup = await fetch("https://www.googleapis.com/drive/v3/files?" + q.toString(), {
        headers: { Authorization: "Bearer " + token },
      });
      const found = await lookup.json();
      if (!lookup.ok) throw new Error(found.error?.message || "Gagal memeriksa folder Google Drive.");
      if (found.files?.length) {
        const existingFolder = found.files[0];
        const { error: saveError } = await admin.from("drive_connections").update({ youtube_folder_id: existingFolder.id }).eq("user_id", userId);
        if (saveError) throw new Error("Folder ditemukan, tetapi ID folder gagal disimpan: " + saveError.message);
        return json({ created: false, folder: existingFolder });
      }
      const created = await fetch("https://www.googleapis.com/drive/v3/files?fields=id,name,mimeType,webViewLink", {
        method: "POST",
        headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
        body: JSON.stringify({ name: "YouTube", mimeType: "application/vnd.google-apps.folder" }),
      });
      const folder = await created.json();
      if (!created.ok) throw new Error(folder.error?.message || "Gagal membuat folder YouTube.");
      const { error: saveError } = await admin.from("drive_connections").update({ youtube_folder_id: folder.id }).eq("user_id", userId);
      if (saveError) throw new Error("Folder dibuat, tetapi ID folder gagal disimpan: " + saveError.message);
      return json({ created: true, folder });
    }
    if (action === "create_upload") {
      if (isWorker) return json({ error: "Action tidak diizinkan." }, 403);
      const name = String(body.name || "").slice(0, 240);
      const mimeType = String(body.mime_type || "application/octet-stream");
      const size = Number(body.size);
      if (!name || !Number.isSafeInteger(size) || size < 1 || size > 50 * 1024 * 1024 * 1024) return json({ error: "Nama atau ukuran file tidak valid (maksimum 50 GB)." }, 400);
      const token = await accessToken(userId, admin);
      const folderId = await getYoutubeFolderId(userId, admin);
      const uploadUrl = await startUpload(token, name, mimeType, size, folderId);
      return json({ upload_url: uploadUrl });
    }
    if (!isWorker) return json({ error: "Aksi ini hanya untuk worker." }, 403);
    userId = String(body.user_id || "");
    if (!userId) return json({ error: "user_id wajib diisi." }, 400);
    const token = await accessToken(userId, admin);
    if (action === "create_output_upload") {
      const name = String(body.name || "kbmusik-render.mp4").slice(0, 240);
      const size = Number(body.size);
      if (!Number.isSafeInteger(size) || size < 1) return json({ error: "Ukuran output tidak valid." }, 400);
      const folderId = await getYoutubeFolderId(userId, admin);
      const uploadUrl = await startUpload(token, name, "video/mp4", size, folderId);
      return json({ upload_url: uploadUrl });
    }
    if (action === "download") {
      const fileId = String(body.file_id || "");
      if (!fileId) return json({ error: "file_id wajib diisi." }, 400);
      const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?alt=media", {
        headers: { Authorization: "Bearer " + token },
      });
      if (!response.ok || !response.body) return json({ error: "Google Drive gagal mengunduh file: " + (await response.text()).slice(0, 400) }, response.status || 502);
      return new Response(response.body, { headers: { "Content-Type": "application/octet-stream", "Cache-Control": "no-store" } });
    }
    if (action === "file_info") {
      const fileId = String(body.file_id || "");
      const response = await fetch("https://www.googleapis.com/drive/v3/files/" + encodeURIComponent(fileId) + "?fields=id,name,mimeType,webViewLink,size", {
        headers: { Authorization: "Bearer " + token },
      });
      const result = await response.json();
      return response.ok ? json(result) : json({ error: result.error?.message || "File Drive tidak ditemukan." }, response.status);
    }
    return json({ error: "Aksi tidak dikenal." }, 400);
  } catch (error) {
    console.error("Drive storage action failed", error);
    return json({ error: error instanceof Error ? error.message : "drive_storage_failed" }, 500);
  }
});
