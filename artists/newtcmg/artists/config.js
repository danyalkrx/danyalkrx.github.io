/* =========================================================
   Triple Crown — site configuration
   Fill in the two Supabase values from:
   Supabase Dashboard → Project Settings → API
   (The anon key is meant to be public; security comes from the
   row-level security rules in supabase/schema.sql.)
========================================================= */
window.TC_CONFIG = {
  SUPABASE_URL: "https://pjgwugrhyghmyntzrfzb.supabase.co/rest/v1/",
  SUPABASE_ANON_KEY: "sb_publishable_3E9o-wjhz1UF_Yolgp4d5Q_i-ZSUJgu",

  CURRENCY: "USD",            // currency earnings are reported in
  MIN_PAYOUT: 50,             // minimum balance before an artist can request a payout
  MIN_LEAD_DAYS: 14,          // earliest release date = today + this many days
  MAX_AUDIO_MB: 50,           // match your Supabase plan's upload limit (Free = 50 MB)
  DEFAULT_ROYALTY_RATE: 0.85  // artist share used when importing stats (can be set per artist)
};
