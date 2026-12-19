import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GITHUB_TOKEN = Deno.env.get("GITHUB_TOKEN") || "";
const APP_BASE_URL = Deno.env.get("APP_BASE_URL") || "https://kbmusik.web.id";

const corsHeaders = {
  "Access-Control-Allow-Origin": APP_BASE_URL,
  "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Vary": "Origin",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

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
  const userId = authData.user.id;

  try {
    const body = await req.json();
    const seriesId = body?.series_id === "transform" ? "transform" : "choose";
    const scenes = body?.scene_drive_ids;
    if (!scenes || typeof scenes !== "object" || !["A", "B", "C"].every((key) => typeof scenes[key] === "string" && scenes[key].length > 5)) {
      return json({ error: seriesId === "transform" ? "Video BEFORE, TRANSFORMATION, dan AFTER wajib tersedia." : "Tiga video Flow pilihan A, B, dan C wajib tersedia." }, 400);
    }
    if (new Set([scenes.A, scenes.B, scenes.C]).size !== 3) {
      return json({ error: "Setiap pilihan harus menggunakan file video yang berbeda." }, 400);
    }
    const musicDriveId = body?.music_drive_id;
    const musicStartSeconds = Number(body?.music_start_seconds ?? 0);
    if (!Number.isFinite(musicStartSeconds) || musicStartSeconds < 0 || musicStartSeconds > 3600) {
      return json({ error: "Titik awal potongan musik tidak valid." }, 400);
    }
    if (typeof musicDriveId !== "string" || musicDriveId.length < 5) {
      return json({ error: "Musik latar wajib dipilih agar Shorts memiliki audio." }, 400);
    }

    const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: assets, error: assetError } = await admin
      .from("media_assets")
      .select("id,storage_path,asset_type,metadata")
      .eq("user_id", userId)
      .in("storage_path", [scenes.A, scenes.B, scenes.C, musicDriveId]);
    if (assetError) throw assetError;
    const byId = new Map((assets || []).map((asset) => [asset.storage_path, asset]));
    for (const key of ["A", "B", "C"]) {
      const asset = byId.get(scenes[key]);
      const metadata = asset?.metadata && typeof asset.metadata === "object" ? asset.metadata as Record<string, unknown> : {};
      if (!asset || asset.asset_type !== "video" || metadata.provider !== "google_drive" ||
          metadata.workflow !== "youtube_shorts" || metadata.series !== seriesId || metadata.scene !== key) {
        return json({ error: `File pilihan ${key} tidak ditemukan atau bukan aset Shorts milik akun ini.` }, 403);
      }
    }

    const musicAsset = byId.get(musicDriveId);
    const musicMetadata = musicAsset?.metadata && typeof musicAsset.metadata === "object" ? musicAsset.metadata as Record<string, unknown> : {};
    if (!musicAsset || musicAsset.asset_type !== "audio" || musicMetadata.provider !== "google_drive") {
      return json({ error: "Musik latar tidak ditemukan atau bukan file audio Google Drive milik akun ini." }, 403);
    }
    const { data: job, error: insertError } = await admin.from("shorts_jobs").insert({
      user_id: userId,
      title: seriesId === "transform" ? "Satisfying Transformations" : "Choose Your Escape",
      series_id: seriesId,
      scene_drive_ids: { A: scenes.A, B: scenes.B, C: scenes.C },
      music_drive_id: musicDriveId,
      music_start_seconds: musicStartSeconds,
      status: "queued",
      progress: 0,
    }).select("id,title,status,progress,created_at").single();
    if (insertError) throw insertError;

    if (!GITHUB_TOKEN) {
      console.error("GITHUB_TOKEN belum dikonfigurasi; Shorts job tetap berada di antrean:", job.id);
      return json({ success: true, dispatch: false, message: "Shorts masuk antrean, tetapi pemicu otomatis belum dikonfigurasi.", job }, 202);
    }

    const dispatch = await fetch(
      "https://api.github.com/repos/dollarise/kbmusik/actions/workflows/shorts-worker.yml/dispatches",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + GITHUB_TOKEN,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref: "main" }),
      },
    );
    if (!dispatch.ok) {
      const detail = (await dispatch.text()).slice(0, 500);
      console.error("GitHub Shorts workflow dispatch failed:", dispatch.status, detail);
      return json({ success: true, dispatch: false, message: "Shorts masuk antrean, tetapi GitHub Actions gagal dipicu.", job }, 202);
    }

    return json({ success: true, dispatch: true, message: "Shorts berhasil masuk antrean dan worker langsung dipicu.", job }, 202);
  } catch (error) {
    console.error("shorts-enqueue failed", error);
    return json({ error: error instanceof Error ? error.message : "Gagal membuat antrean Shorts." }, 500);
  }
});