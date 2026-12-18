import { createBrowserClient } from "@supabase/ssr";

// These are public client-side values (never use the service-role key here).
// Environment variables take precedence; the project public values keep static
// Cloudflare Pages builds working when Preview variables are not injected.
const SUPABASE_URL =
  process.env.NEXT_PUBLIC_SUPABASE_URL ||
  "https://psftreqcfqbswjxlpvzw.supabase.co";
const SUPABASE_PUBLISHABLE_KEY =
  process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
  "sb_publishable_SwKAtHl8SVuFHgrBKujxzg_2BxXHyFV";

export function createClient() {
  return createBrowserClient(SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY);
}
