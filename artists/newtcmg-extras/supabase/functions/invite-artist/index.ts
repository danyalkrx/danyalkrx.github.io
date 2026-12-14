// Supabase Edge Function: invite-artist
// Lets a label admin send a portal invite email from the Admin page.
// Deploy:  supabase functions deploy invite-artist
// Supabase provides SUPABASE_URL and the project's keys to the function automatically.
// Works with the new publishable/secret keys, and falls back to legacy anon/service_role keys.

import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

// New-style keys arrive as a JSON object of named keys, e.g. {"default":"sb_secret_..."}
function pickKey(envName: string): string | undefined {
  const raw = Deno.env.get(envName);
  if (!raw) return undefined;
  try {
    const keys = JSON.parse(raw) as Record<string, string>;
    return keys["default"] ?? Object.values(keys)[0];
  } catch {
    return undefined;
  }
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = pickKey("SUPABASE_PUBLISHABLE_KEYS") ?? Deno.env.get("SUPABASE_ANON_KEY");
    const serviceKey = pickKey("SUPABASE_SECRET_KEYS") ?? Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!anonKey || !serviceKey) return json({ error: "Function is missing Supabase keys" }, 500);

    // 1. Confirm the caller is a signed-in admin.
    const caller = createClient(url, anonKey, {
      global: { headers: { Authorization: req.headers.get("Authorization") ?? "" } },
    });
    const { data: { user } } = await caller.auth.getUser();
    if (!user) return json({ error: "Not signed in" }, 401);
    const { data: isAdmin, error: adminErr } = await caller.rpc("is_admin");
    if (adminErr || !isAdmin) return json({ error: "Admins only" }, 403);

    // 2. Send the invite.
    const { email, artist_name, redirect_to } = await req.json();
    if (!email || typeof email !== "string") return json({ error: "Email is required" }, 400);

    const admin = createClient(url, serviceKey);
    const { data, error } = await admin.auth.admin.inviteUserByEmail(email.trim().toLowerCase(), {
      data: { artist_name: artist_name ?? "" },
      redirectTo: redirect_to,
    });
    if (error) return json({ error: error.message }, 400);

    return json({ user_id: data.user?.id });
  } catch (e) {
    return json({ error: String(e) }, 500);
  }
});
