// Supabase Edge Function: invite-artist
// Lets a label admin send a portal invite email from the Admin page.
// Deploy:  supabase functions deploy invite-artist
// (SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY are provided automatically.)

import { createClient } from "jsr:@supabase/supabase-js@2";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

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
