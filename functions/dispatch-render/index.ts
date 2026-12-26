import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const GITHUB_TOKEN = Deno.env.get("GITHUB_TOKEN")!;
const APP_BASE_URL = Deno.env.get("APP_BASE_URL") || "https://kbmusik.web.id";

function corsHeadersFor(origin: string) {
  const isPreviewOrigin = origin.startsWith("https://") && origin.endsWith(".kbgiling.pages.dev") && origin !== "https://kbgiling.pages.dev";
  const allowedOrigin = origin === APP_BASE_URL || isPreviewOrigin ? origin : APP_BASE_URL;
  return {
    "Access-Control-Allow-Origin": allowedOrigin,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    "Vary": "Origin",
  };
}

function json(data: unknown, status = 200, origin = APP_BASE_URL) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { ...corsHeadersFor(origin), "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  const origin = req.headers.get("Origin") || APP_BASE_URL;
  const isPreviewOrigin = origin.startsWith("https://") && origin.endsWith(".kbgiling.pages.dev") && origin !== "https://kbgiling.pages.dev";
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeadersFor(origin) });
  if (req.method !== "POST") return json({ error: "Method not allowed." }, 405, origin);

  try {
    if (!GITHUB_TOKEN) return json({ error: "GITHUB_TOKEN belum dikonfigurasi di Supabase." }, 500, origin);

    const authorization = req.headers.get("Authorization") || "";
    if (!authorization.startsWith("Bearer ")) return json({ error: "Login diperlukan." }, 401, origin);

    const userClient = createClient(SUPABASE_URL, ANON_KEY, {
      global: { headers: { Authorization: authorization } },
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: authData, error: authError } = await userClient.auth.getUser();
    if (authError || !authData.user) return json({ error: "Sesi login tidak valid." }, 401, origin);

    const body = await req.json().catch(() => ({}));
    const jobId = String(body.job_id || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(jobId)) {
      return json({ error: "ID produksi tidak valid." }, 400, origin);
    }

    const { data: job, error: jobError } = await userClient
      .from("production_jobs")
      .select("id,status")
      .eq("id", jobId)
      .eq("user_id", authData.user.id)
      .maybeSingle();

    if (jobError) return json({ error: "Gagal memeriksa antrean produksi: " + jobError.message }, 500, origin);
    if (!job) return json({ error: "Produksi tidak ditemukan pada akun ini." }, 404, origin);
    if (job.status !== "queued") return json({ error: "Produksi tidak lagi berstatus antrean." }, 409, origin);

    const dispatch = await fetch(
      "https://api.github.com/repos/dollarise/kbmusik/actions/workflows/render-worker.yml/dispatches",
      {
        method: "POST",
        headers: {
          Authorization: "Bearer " + GITHUB_TOKEN,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ ref: isPreviewOrigin ? "preview/multi-audio-layers" : "main" }),
      },
    );

    if (!dispatch.ok) {
      const detail = (await dispatch.text()).slice(0, 500);
      console.error("GitHub workflow dispatch failed:", dispatch.status, detail);
      return json({ error: "GitHub Actions gagal dijalankan (HTTP " + dispatch.status + "). Periksa izin Actions token GitHub." }, 502, origin);
    }

    return json({ success: true, message: "Render Worker berhasil dipicu." }, 202, origin);
  } catch (error) {
    console.error("Render dispatch failed:", error);
    return json({ error: error instanceof Error ? error.message : "Gagal memicu Render Worker." }, 500, origin);
  }
});
