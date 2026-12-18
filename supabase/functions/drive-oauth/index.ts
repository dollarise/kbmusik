import { createClient } from "npm:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const ANON_KEY = Deno.env.get("SUPABASE_ANON_KEY")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const GOOGLE_CLIENT_ID = Deno.env.get("DRIVE_CLIENT_ID")!;
const GOOGLE_CLIENT_SECRET = Deno.env.get("DRIVE_CLIENT_SECRET")!;
const REDIRECT_URI = Deno.env.get("DRIVE_REDIRECT_URI") || Deno.env.get("YOUTUBE_REDIRECT_URI")!.replace("youtube-oauth", "drive-oauth");
const APP_BASE_URL = Deno.env.get("APP_BASE_URL") || "https://kbmusik.web.id";
const TOKEN_ENCRYPTION_KEY = Deno.env.get("TOKEN_ENCRYPTION_KEY") || "";
const SCOPES = ["https://www.googleapis.com/auth/drive.file"];
const ALLOWED_ORIGINS = new Set([
  APP_BASE_URL,
  "https://feature-youtube-live-workspa.kbgiling.pages.dev",
]);
function corsHeadersFor(req: Request) {
  const origin = req.headers.get("Origin") || "";
  return {
    "Access-Control-Allow-Origin": ALLOWED_ORIGINS.has(origin) ? origin : APP_BASE_URL,
    "Access-Control-Allow-Headers": "authorization, apikey, content-type, x-client-info, x-supabase-api-version",
    "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
    "Vary": "Origin",
  };
}
function json(data: unknown, status = 200, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify(data), { status, headers: { ...headers, "Content-Type": "application/json" } });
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
  return hex(new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(state))));
}
async function encryptToken(token: string) {
  if (!/^[0-9a-fA-F]{64}$/.test(TOKEN_ENCRYPTION_KEY)) throw new Error("TOKEN_ENCRYPTION_KEY belum dikonfigurasi.");
  const raw = new Uint8Array(TOKEN_ENCRYPTION_KEY.match(/.{2}/g)!.map((v) => parseInt(v, 16)));
  const key = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["encrypt"]);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, new TextEncoder().encode(token));
  return "v1." + base64(iv) + "." + base64(new Uint8Array(cipher));
}
function redirect(status: string, reason?: string) {
  const target = new URL("/pengaturan", APP_BASE_URL);
  target.searchParams.set("drive", status);
  if (reason) target.searchParams.set("reason", reason.slice(0, 160));
  return Response.redirect(target.toString(), 302);
}
Deno.serve(async (req: Request) => {
  const corsHeaders = corsHeadersFor(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  const admin = createClient(SUPABASE_URL, SERVICE_ROLE_KEY, { auth: { autoRefreshToken: false, persistSession: false } });
  const url = new URL(req.url);
  if (req.method === "GET" && (url.searchParams.has("code") || url.searchParams.has("error"))) {
    if (url.searchParams.has("error")) return redirect("error", url.searchParams.get("error") || "google_denied");
    const code = url.searchParams.get("code");
    const state = url.searchParams.get("state");
    if (!code || !state) return redirect("error", "missing_code_or_state");
    try {
      const stateHash = await hashState(state);
      const { data: row } = await admin.from("drive_oauth_states").select("user_id,expires_at").eq("state_hash", stateHash).maybeSingle();
      await admin.from("drive_oauth_states").delete().eq("state_hash", stateHash);
      if (!row || new Date(row.expires_at).getTime() < Date.now()) return redirect("error", "state_invalid_or_expired");
      const tokenResponse = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({ code, client_id: GOOGLE_CLIENT_ID, client_secret: GOOGLE_CLIENT_SECRET, redirect_uri: REDIRECT_URI, grant_type: "authorization_code" }),
      });
      const tokens = await tokenResponse.json();
      if (!tokenResponse.ok || !tokens.refresh_token) return redirect("error", "google_token_exchange_failed_or_refresh_missing");
      const encrypted = await encryptToken(tokens.refresh_token);
      const now = new Date().toISOString();
      const { error } = await admin.from("drive_connections").upsert({
        user_id: row.user_id, encrypted_refresh_token: encrypted, token_key_version: "v1",
        scopes: SCOPES, connected_at: now, updated_at: now,
      }, { onConflict: "user_id" });
      if (error) throw error;
      return redirect("connected");
    } catch (error) {
      console.error("Drive OAuth callback failed", error);
      return redirect("error", error instanceof Error ? error.message : "callback_failed");
    }
  }
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405, corsHeaders);
  const auth = req.headers.get("Authorization") || "";
  if (!auth.startsWith("Bearer ")) return json({ error: "Login diperlukan." }, 401, corsHeaders);
  const userClient = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } }, auth: { autoRefreshToken: false, persistSession: false } });
  const { data, error } = await userClient.auth.getUser();
  if (error || !data.user) return json({ error: "Sesi login tidak valid." }, 401, corsHeaders);
  try {
    const requestBody = await req.clone().json().catch(() => ({}));
    if (requestBody.action === "status") {
      const { data: connection, error } = await admin.from("drive_connections")
        .select("connected_at").eq("user_id", data.user.id).maybeSingle();
      if (error) throw error;
      return json({ connected: Boolean(connection), connected_at: connection?.connected_at ?? null }, 200, corsHeaders);
    }
    const state = base64(crypto.getRandomValues(new Uint8Array(48))).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
    const stateHash = await hashState(state);
    const { error: insertError } = await admin.from("drive_oauth_states").insert({ state_hash: stateHash, user_id: data.user.id, expires_at: new Date(Date.now() + 10 * 60 * 1000).toISOString() });
    if (insertError) throw insertError;
    const authorizationUrl = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    authorizationUrl.search = new URLSearchParams({
      client_id: GOOGLE_CLIENT_ID, redirect_uri: REDIRECT_URI, response_type: "code",
      access_type: "offline", prompt: "consent", scope: SCOPES.join(" "), state,
    }).toString();
    return json({ authorization_url: authorizationUrl.toString() }, 200, corsHeaders);
  } catch (error) {
    return json({ error: error instanceof Error ? error.message : "drive_oauth_start_failed" }, 500, corsHeaders);
  }
});
