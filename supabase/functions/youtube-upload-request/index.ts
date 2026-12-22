import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const authHeader = req.headers.get("Authorization") || "";
  if (!authHeader.startsWith("Bearer ")) return json({ error: "Login diperlukan." }, 401);

  const userClient = createClient(SUPABASE_URL, ANON_KEY, {
    global: { headers: { Authorization: authHeader } },
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const { data: authData, error: authError } = await userClient.auth.getUser();
  if (authError || !authData.user) return json({ error: "Sesi login tidak valid." }, 401);

  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
  const userId = authData.user.id;

  try {
    const body = await req.json();
    if (body.action !== "request_scheduled_upload") return json({ error: "Aksi tidak dikenal." }, 400);
    const jobId = String(body.job_id || "");
    const title = String(body.title || "").trim().replace(/\s+/g, " ").slice(0, 100);
    if (!jobId || !title) return json({ error: "Video dan judul wajib tersedia." }, 400);
    const scheduledAt = new Date(String(body.scheduled_at || ""));
    if (!body.scheduled_at || !Number.isFinite(scheduledAt.getTime()) || scheduledAt.getTime() <= Date.now() + 10 * 60 * 1000) {
      return json({ error: "Tanggal tayang harus lebih dari 10 menit dari sekarang." }, 400);
    }

    const { data: connection, error: connectionError } = await admin.from("youtube_connections")
      .select("id").eq("user_id", userId).maybeSingle();
    if (connectionError || !connection) return json({ error: "Hubungkan akun YouTube terlebih dahulu di Pengaturan." }, 409);

    const { data: job, error: jobError } = await admin.from("production_jobs")
      .select("id,title,output_path,status").eq("id", jobId).eq("user_id", userId).maybeSingle();
    if (jobError || !job || job.status !== "completed" || !job.output_path) {
      return json({ error: "Hasil render tidak ditemukan atau belum selesai." }, 404);
    }

    const { data: existingRows, error: existingError } = await admin.from("youtube_publications")
      .select("id,title,status,scheduled_at,youtube_video_id")
      .eq("user_id", userId).eq("production_job_id", jobId)
      .order("created_at", { ascending: false });
    if (existingError) return json({ error: "Riwayat publikasi gagal diperiksa: " + existingError.message }, 500);

    const alreadyUploaded = existingRows?.find((row) =>
      Boolean(row.youtube_video_id) || ["uploaded_scheduled", "uploaded_private", "published"].includes(row.status || "")
    );
    if (alreadyUploaded) return json({ error: "Video ini sudah pernah diunggah ke YouTube." }, 409);
    const existing = existingRows?.find((row) => row.status !== "cancelled");
    if (["upload_requested", "uploading"].includes(existing?.status || "")) {
      return json({ error: "Video ini sedang dalam antrean atau proses upload." }, 409);
    }
    if (existing && !["scheduled", "failed"].includes(existing.status)) {
      return json({ error: "Status publikasi video ini belum mengizinkan upload ulang." }, 409);
    }

    const normalizedTitle = title.toLocaleLowerCase();
    const { data: titleRows, error: titleError } = await admin.from("youtube_publications")
      .select("id,title,production_job_id").eq("user_id", userId);
    if (titleError) return json({ error: "Riwayat judul gagal diperiksa: " + titleError.message }, 500);
    const duplicate = (titleRows || []).find((row) =>
      row.production_job_id !== jobId &&
      String(row.title || "").trim().replace(/\s+/g, " ").toLocaleLowerCase() === normalizedTitle
    );
    if (duplicate) return json({ error: "Judul ini sudah dipakai video lain. Gunakan judul yang benar-benar baru." }, 409);

    const description = String(body.description || "").slice(0, 5000);
    const tags = Array.isArray(body.tags)
      ? body.tags.map((tag: unknown) => String(tag).trim()).filter(Boolean).slice(0, 30)
      : [];
    const playlistId = body.playlist_id ? String(body.playlist_id) : null;
    const privacyStatus = String(body.privacy_status || "public");
    if (!["public", "private", "unlisted"].includes(privacyStatus)) return json({ error: "Pilihan privasi tidak valid." }, 400);
    if (existing) {
      const { data: updated, error: updateError } = await admin.from("youtube_publications")
        .update({
          title, description, tags, playlist_id: playlistId, privacy_status: privacyStatus,
          scheduled_at: scheduledAt.toISOString(),
          status: "upload_requested", last_error: null, updated_at: new Date().toISOString(),
        })
        .eq("id", existing.id).eq("user_id", userId).is("youtube_video_id", null)
        .select("id,status,scheduled_at").maybeSingle();
      if (updateError || !updated) return json({ error: updateError?.message || "Permintaan upload tidak dapat dibuat." }, 409);
      return json({ success: true, publication: updated, privacy_status: privacyStatus, scheduled_at: scheduledAt.toISOString() });
    }

    const { data: inserted, error: insertError } = await admin.from("youtube_publications").insert({
      user_id: userId,
      production_job_id: jobId,
      title,
      description,
      tags,
      playlist_id: playlistId,
      privacy_status: privacyStatus,
      scheduled_at: scheduledAt.toISOString(),
      status: "upload_requested",
      idempotency_key: crypto.randomUUID(),
    }).select("id,status,scheduled_at").single();
    if (insertError || !inserted) {
      if (insertError?.code === "23505") return json({ error: "Judul ini sudah pernah digunakan. Periksa riwayat YouTube." }, 409);
      return json({ error: insertError?.message || "Permintaan upload gagal dibuat." }, 500);
    }
    return json({ success: true, publication: inserted, privacy_status: privacyStatus, scheduled_at: scheduledAt.toISOString() });
  } catch (error) {
    console.error("Scheduled YouTube upload request failed:", error);
    return json({ error: error instanceof Error ? error.message : "Permintaan upload gagal." }, 500);
  }
});
