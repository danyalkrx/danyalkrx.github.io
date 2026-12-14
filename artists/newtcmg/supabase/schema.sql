-- =====================================================================
-- Triple Crown Media Group — client portal database
-- Run this once in Supabase: Dashboard → SQL Editor → New query → Run.
-- Safe to re-run: it drops and recreates policies, functions and triggers.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- PROFILES (one row per login; created automatically on sign-up/invite)
-- ---------------------------------------------------------------------
create table if not exists public.profiles (
  id            uuid primary key references auth.users(id) on delete cascade,
  email         text,
  artist_name   text,
  legal_name    text,
  avatar_url    text,
  payout_email  text,
  royalty_rate  numeric(5,4) not null default 0.85 check (royalty_rate between 0 and 1),
  role          text not null default 'artist' check (role in ('artist','admin')),
  created_at    timestamptz not null default now()
);
alter table public.profiles enable row level security;

-- Admin check. SECURITY DEFINER so it can read profiles without recursing into RLS.
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role = 'admin');
$$;

drop policy if exists "profiles: read own or admin" on public.profiles;
create policy "profiles: read own or admin" on public.profiles
  for select to authenticated using (id = auth.uid() or public.is_admin());

drop policy if exists "profiles: update own or admin" on public.profiles;
create policy "profiles: update own or admin" on public.profiles
  for update to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- Artists may only change their own payout email / legal name / avatar.
-- Role, royalty rate, artist name and email are label-controlled.
create or replace function public.protect_profile_fields() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin() then
    new.id           := old.id;
    new.email        := old.email;
    new.role         := old.role;
    new.royalty_rate := old.royalty_rate;
    new.artist_name  := old.artist_name;
    new.created_at   := old.created_at;
  end if;
  return new;
end $$;
drop trigger if exists protect_profile_fields on public.profiles;
create trigger protect_profile_fields before update on public.profiles
  for each row execute function public.protect_profile_fields();

-- Create a profile whenever a user is created (invite or sign-up).
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, artist_name)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data->>'artist_name', ''), split_part(new.email, '@', 1))
  )
  on conflict (id) do nothing;
  return new;
end $$;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- APPLICATIONS (public "Apply for distribution" form)
-- ---------------------------------------------------------------------
create table if not exists public.applications (
  id            uuid primary key default gen_random_uuid(),
  artist_name   text not null check (length(artist_name) between 1 and 200),
  contact_name  text not null check (length(contact_name) between 1 and 200),
  email         text not null check (length(email) between 3 and 320),
  location      text check (length(location) <= 200),
  genre         text check (length(genre) <= 200),
  links         text check (length(links) <= 2000),
  catalog_size  text check (length(catalog_size) <= 100),
  message       text check (length(message) <= 5000),
  status        text not null default 'new' check (status in ('new','contacted','invited','declined')),
  created_at    timestamptz not null default now()
);
alter table public.applications enable row level security;

drop policy if exists "applications: anyone can apply" on public.applications;
create policy "applications: anyone can apply" on public.applications
  for insert to anon, authenticated with check (status = 'new');

drop policy if exists "applications: admin read" on public.applications;
create policy "applications: admin read" on public.applications
  for select to authenticated using (public.is_admin());

drop policy if exists "applications: admin update" on public.applications;
create policy "applications: admin update" on public.applications
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "applications: admin delete" on public.applications;
create policy "applications: admin delete" on public.applications
  for delete to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------
-- RELEASES + TRACKS
-- ---------------------------------------------------------------------
create table if not exists public.releases (
  id                uuid primary key default gen_random_uuid(),
  artist_id         uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  slug              text unique,
  title             text not null check (length(title) between 1 and 200),
  primary_artist    text not null check (length(primary_artist) between 1 and 200),
  featured_artists  text,
  release_type      text not null default 'Single' check (release_type in ('Single','EP','Album')),
  genre             text,
  language          text,
  release_date      date,
  explicit          boolean not null default false,
  upc               text,
  copyright_line    text,
  phonographic_line text,
  songwriters       text,
  producers         text,
  lyrics            text,
  notes             text,
  cover_path        text,
  rights_confirmed  boolean not null default false,
  status            text not null default 'submitted'
                    check (status in ('submitted','in_review','approved','live','rejected','takedown')),
  admin_note        text,
  links             jsonb not null default '{}'::jsonb,   -- {"spotify": "https://...", "apple": "...", ...}
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
alter table public.releases enable row level security;

-- Artists can submit, but status / smart-link URLs / notes are label-controlled.
create or replace function public.prepare_release() returns trigger
language plpgsql security definer set search_path = public as $$
declare base text;
begin
  if auth.uid() is not null and not public.is_admin() and tg_op = 'INSERT' then
    new.artist_id  := auth.uid();
    new.status     := 'submitted';
    new.admin_note := null;
    new.links      := '{}'::jsonb;
    new.slug       := null;
    if not new.rights_confirmed then
      raise exception 'You must confirm you own or control the rights to this release.';
    end if;
  end if;
  if new.slug is null or new.slug = '' then
    base := trim(both '-' from lower(regexp_replace(coalesce(new.primary_artist,'') || '-' || new.title, '[^a-zA-Z0-9]+', '-', 'g')));
    new.slug := coalesce(nullif(base, ''), 'release') || '-' || substr(md5(gen_random_uuid()::text), 1, 6);
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists prepare_release on public.releases;
create trigger prepare_release before insert or update on public.releases
  for each row execute function public.prepare_release();

drop policy if exists "releases: read own or admin" on public.releases;
create policy "releases: read own or admin" on public.releases
  for select to authenticated using (artist_id = auth.uid() or public.is_admin());

drop policy if exists "releases: artists submit" on public.releases;
create policy "releases: artists submit" on public.releases
  for insert to authenticated with check (artist_id = auth.uid() or public.is_admin());

drop policy if exists "releases: admin update" on public.releases;
create policy "releases: admin update" on public.releases
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "releases: admin delete" on public.releases;
create policy "releases: admin delete" on public.releases
  for delete to authenticated using (public.is_admin());

create table if not exists public.tracks (
  id               uuid primary key default gen_random_uuid(),
  release_id       uuid not null references public.releases(id) on delete cascade,
  position         int  not null check (position > 0),
  title            text not null check (length(title) between 1 and 200),
  featured_artists text,
  isrc             text,
  explicit         boolean not null default false,
  audio_path       text,
  created_at       timestamptz not null default now(),
  unique (release_id, position)
);
alter table public.tracks enable row level security;

drop policy if exists "tracks: read own or admin" on public.tracks;
create policy "tracks: read own or admin" on public.tracks
  for select to authenticated using (
    public.is_admin() or exists (select 1 from public.releases r where r.id = release_id and r.artist_id = auth.uid())
  );

drop policy if exists "tracks: artists add to own submitted release" on public.tracks;
create policy "tracks: artists add to own submitted release" on public.tracks
  for insert to authenticated with check (
    public.is_admin() or exists (
      select 1 from public.releases r
      where r.id = release_id and r.artist_id = auth.uid() and r.status = 'submitted'
    )
  );

drop policy if exists "tracks: admin update" on public.tracks;
create policy "tracks: admin update" on public.tracks
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "tracks: admin delete" on public.tracks;
create policy "tracks: admin delete" on public.tracks
  for delete to authenticated using (public.is_admin());

-- Public, read-only view used by smart-link pages (live releases only, safe columns only).
create or replace view public.public_releases as
  select id, slug, title, primary_artist, featured_artists, release_type, release_date, cover_path, links
  from public.releases
  where status = 'live';
grant select on public.public_releases to anon, authenticated;

-- ---------------------------------------------------------------------
-- STATS (imported by the label from DSP reports)
--   gross_revenue = what the DSP paid; revenue = artist's share (gross × royalty_rate)
-- ---------------------------------------------------------------------
create table if not exists public.stats (
  id             bigint generated always as identity primary key,
  artist_id      uuid not null references public.profiles(id) on delete cascade,
  release_id     uuid references public.releases(id) on delete set null,
  date           date not null,
  platform       text not null default 'All',
  streams        bigint not null default 0,
  gross_revenue  numeric(14,6) not null default 0,
  revenue        numeric(14,6) not null default 0,
  created_at     timestamptz not null default now()
);
create index if not exists stats_artist_date on public.stats (artist_id, date);
alter table public.stats enable row level security;

drop policy if exists "stats: read own or admin" on public.stats;
create policy "stats: read own or admin" on public.stats
  for select to authenticated using (artist_id = auth.uid() or public.is_admin());

drop policy if exists "stats: admin write" on public.stats;
create policy "stats: admin write" on public.stats
  for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------------
-- PAYOUTS
-- ---------------------------------------------------------------------
create table if not exists public.payouts (
  id            uuid primary key default gen_random_uuid(),
  artist_id     uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  amount        numeric(12,2) not null check (amount > 0),
  status        text not null default 'requested' check (status in ('requested','paid','cancelled')),
  method        text,
  reference     text,
  requested_at  timestamptz not null default now(),
  paid_at       timestamptz
);
alter table public.payouts enable row level security;

-- Available balance for the signed-in artist (earned − paid − already requested).
create or replace function public.my_balance() returns numeric
language sql stable security invoker set search_path = public as $$
  select round(
      coalesce((select sum(revenue) from public.stats   where artist_id = auth.uid()), 0)
    - coalesce((select sum(amount)  from public.payouts where artist_id = auth.uid() and status in ('paid','requested')), 0)
  , 2);
$$;

drop policy if exists "payouts: read own or admin" on public.payouts;
create policy "payouts: read own or admin" on public.payouts
  for select to authenticated using (artist_id = auth.uid() or public.is_admin());

drop policy if exists "payouts: artists request up to balance" on public.payouts;
create policy "payouts: artists request up to balance" on public.payouts
  for insert to authenticated with check (
    public.is_admin() or (
      artist_id = auth.uid() and status = 'requested' and paid_at is null and reference is null
      and amount <= public.my_balance()
    )
  );

drop policy if exists "payouts: admin update" on public.payouts;
create policy "payouts: admin update" on public.payouts
  for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists "payouts: admin delete" on public.payouts;
create policy "payouts: admin delete" on public.payouts
  for delete to authenticated using (public.is_admin());

-- ---------------------------------------------------------------------
-- SMART LINK CLICK TRACKING
-- ---------------------------------------------------------------------
create table if not exists public.link_clicks (
  id          bigint generated always as identity primary key,
  release_id  uuid not null references public.releases(id) on delete cascade,
  platform    text not null check (length(platform) <= 40),
  referrer    text check (length(referrer) <= 500),
  created_at  timestamptz not null default now()
);
alter table public.link_clicks enable row level security;

drop policy if exists "clicks: log on live releases" on public.link_clicks;
create policy "clicks: log on live releases" on public.link_clicks
  for insert to anon, authenticated with check (
    exists (select 1 from public.public_releases p where p.id = release_id)
  );

drop policy if exists "clicks: owners and admin read" on public.link_clicks;
create policy "clicks: owners and admin read" on public.link_clicks
  for select to authenticated using (
    public.is_admin() or exists (select 1 from public.releases r where r.id = release_id and r.artist_id = auth.uid())
  );

-- ---------------------------------------------------------------------
-- RPCs used by the portal
-- ---------------------------------------------------------------------
create or replace function public.release_click_counts()
returns table (release_id uuid, clicks bigint)
language sql stable security invoker set search_path = public as $$
  select c.release_id, count(*)::bigint
  from public.link_clicks c
  join public.releases r on r.id = c.release_id
  where r.artist_id = auth.uid()
  group by c.release_id;
$$;

-- Dashboard numbers. Anchored to the latest reported date (DSP reports lag behind "today").
create or replace function public.dashboard_summary(p_days int default 30) returns jsonb
language plpgsql stable security invoker set search_path = public as $$
declare
  uid    uuid := auth.uid();
  anchor date;
  totals jsonb;
begin
  select max(s.date) into anchor from public.stats s where s.artist_id = uid;
  if anchor is null then
    return jsonb_build_object('has_data', false, 'balance', public.my_balance());
  end if;

  select jsonb_build_object(
    'has_data',         true,
    'anchor',           anchor,
    'from',             anchor - (p_days - 1),
    'streams',          coalesce(sum(s.streams) filter (where s.date > anchor - p_days), 0),
    'revenue',          coalesce(sum(s.revenue) filter (where s.date > anchor - p_days), 0),
    'prev_streams',     coalesce(sum(s.streams) filter (where s.date <= anchor - p_days and s.date > anchor - 2 * p_days), 0),
    'prev_revenue',     coalesce(sum(s.revenue) filter (where s.date <= anchor - p_days and s.date > anchor - 2 * p_days), 0),
    'lifetime_streams', coalesce(sum(s.streams), 0),
    'lifetime_revenue', coalesce(sum(s.revenue), 0)
  ) into totals
  from public.stats s where s.artist_id = uid;

  return totals
    || jsonb_build_object('balance', public.my_balance())
    || jsonb_build_object('daily', coalesce((
         select jsonb_agg(d order by d.date) from (
           select s.date, sum(s.streams) as streams, sum(s.revenue) as revenue
           from public.stats s where s.artist_id = uid and s.date > anchor - p_days
           group by s.date) d), '[]'::jsonb))
    || jsonb_build_object('platforms', coalesce((
         select jsonb_agg(p order by p.revenue desc, p.streams desc) from (
           select s.platform, sum(s.streams) as streams, sum(s.revenue) as revenue
           from public.stats s where s.artist_id = uid and s.date > anchor - p_days
           group by s.platform) p), '[]'::jsonb))
    || jsonb_build_object('releases', coalesce((
         select jsonb_agg(r order by r.streams desc) from (
           select s.release_id, sum(s.streams) as streams, sum(s.revenue) as revenue
           from public.stats s where s.artist_id = uid
           group by s.release_id) r), '[]'::jsonb));
end $$;

create or replace function public.earnings_summary() returns jsonb
language sql stable security invoker set search_path = public as $$
  select jsonb_build_object(
    'lifetime',  coalesce((select sum(revenue) from public.stats   where artist_id = auth.uid()), 0),
    'paid',      coalesce((select sum(amount)  from public.payouts where artist_id = auth.uid() and status = 'paid'), 0),
    'pending',   coalesce((select sum(amount)  from public.payouts where artist_id = auth.uid() and status = 'requested'), 0),
    'available', public.my_balance(),
    'monthly',   coalesce((
      select jsonb_agg(m order by m.month desc) from (
        select to_char(date_trunc('month', date), 'YYYY-MM') as month,
               sum(streams) as streams, sum(revenue) as revenue
        from public.stats where artist_id = auth.uid()
        group by 1) m), '[]'::jsonb)
  );
$$;

-- ---------------------------------------------------------------------
-- STORAGE: cover art (public bucket) and audio masters (private bucket)
-- Files live under <user-id>/<release-id>/...
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public)
values ('covers', 'covers', true), ('audio', 'audio', false)
on conflict (id) do nothing;

drop policy if exists "covers: artists upload to own folder" on storage.objects;
create policy "covers: artists upload to own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'covers' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "audio: artists upload to own folder" on storage.objects;
create policy "audio: artists upload to own folder" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'audio' and (storage.foldername(name))[1] = auth.uid()::text);

drop policy if exists "audio: read own or admin" on storage.objects;
create policy "audio: read own or admin" on storage.objects
  for select to authenticated
  using (bucket_id = 'audio' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

drop policy if exists "files: admin manage" on storage.objects;
create policy "files: admin manage" on storage.objects
  for all to authenticated
  using (bucket_id in ('covers','audio') and public.is_admin())
  with check (bucket_id in ('covers','audio') and public.is_admin());

-- ---------------------------------------------------------------------
-- After your own account exists, make yourself the label admin:
--   update public.profiles set role = 'admin' where email = 'you@yourlabel.com';
-- ---------------------------------------------------------------------
