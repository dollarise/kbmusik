import { withSupabase } from "npm:@supabase/server@1";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const handler = withSupabase({ auth: "user" }, async (req, ctx) => {
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const claims = ctx.jwtClaims as Record<string, unknown>;
  const appMetadata = claims.app_metadata as Record<string, unknown> | undefined;
  const email = String(ctx.userClaims?.email ?? "").toLowerCase();
  if (email !== "edi@kbmusik.com" || appMetadata?.role !== "super_admin") {
    return new Response(JSON.stringify({ error: "Akses hanya untuk Super Admin." }), {
      status: 403, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  let body: { email?: string; password?: string; display_name?: string };
  try { body = await req.json(); }
  catch {
    return new Response(JSON.stringify({ error: "Format permintaan tidak valid." }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const newEmail = String(body.email ?? "").trim().toLowerCase();
  const password = String(body.password ?? "");
  const displayName = String(body.display_name ?? "").trim().slice(0, 80);

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(newEmail)) {
    return new Response(JSON.stringify({ error: "Alamat email tidak valid." }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (password.length < 12) {
    return new Response(JSON.stringify({ error: "Password minimal 12 karakter." }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
  if (newEmail === "edi@kbmusik.com") {
    return new Response(JSON.stringify({ error: "Email Super Admin tidak dapat dibuat ulang." }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const { data, error } = await ctx.supabaseAdmin.auth.admin.createUser({
    email: newEmail,
    password,
    email_confirm: true,
    user_metadata: { display_name: displayName || newEmail.split("@")[0] },
    app_metadata: { role: "workspace_user" },
  });

  if (error) {
    return new Response(JSON.stringify({ error: error.message }), {
      status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  return new Response(JSON.stringify({
    success: true,
    user: { id: data.user.id, email: data.user.email, role: "workspace_user" },
  }), {
    status: 201, headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
});

export default {
  fetch(req: Request) {
    if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
    return handler(req);
  },
};
