# Triple Crown Media Group: Client Portal

This turns the static mock-up into a working distribution portal:

- **Public site:** home, services, a new **Apply** page, login and password reset.
- **Artist portal:** each artist sees only their own data. They can use the dashboard, see their releases with status, submit a **new release** (cover art, WAV/FLAC tracks and metadata), use **smart links** with click tracking, and see their **earnings** and request payouts.
- **Label admin:** review applications and invite artists, work through the release queue (download audio, set status, assign UPC/ISRC, add store links), **import DSP stats from CSV**, set each artist's royalty rate, and process payouts.

The backend is [Supabase](https://supabase.com) (Postgres, auth and file storage, with a free tier). The site stays static HTML, so it runs on any host you already use (Netlify, Vercel, GitHub Pages, cPanel…).

------------------------------------------------------------------------

## Files

| File | What it is |
|----|----|
| `testtcmg.html`, `servicestcmg.html`, `header.html` | Public pages (now with Apply calls to action) |
| `applytcmg.html` | **New.** Public application form |
| `logintcmg.html` | Real email and password login, plus "forgot password" |
| `setpassword.html` | **New.** Landing page for invite and reset emails |
| `dashboardtcmg.html` | Live stats from the database |
| `releasestcmg.html` | The artist's catalog, with status and smart links |
| `newrelease.html` | Real submission: uploads, tracklist and validation |
| `earningstcmg.html` | **New.** Balance, monthly statement and payout requests |
| `admintcmg.html` | **New.** Label admin (admins only) |
| `smartlinktcmg.html` | One page for every release: `smartlinktcmg.html?r=<slug>` |
| `sidebar.html` | Portal navigation |
| `artists/config.js` | **Edit this.** Supabase keys and settings |
| `artists/app.js`, `artists/portal.css` | Shared code and styles (they replace `dashboard.js`) |
| `supabase/schema.sql` | Database tables, security rules and storage |
| `supabase/functions/invite-artist/` | Optional "Invite" button for the admin page |
| `streams-template.csv` | Example stats file for the importer |

Put the HTML files where they are now, and the `artists/` files into your existing `/artists/` folder next to your logos. You can delete the old `/artists/dashboard.js`.

------------------------------------------------------------------------

## Setup (about 15 minutes)

1.  **Create a Supabase project** at supabase.com.

2.  **Run the schema.** In Supabase, go to SQL Editor, paste all of `supabase/schema.sql`, and run it.

3.  **Connect the site.** Go to Project Settings → API, then copy the Project URL and the `anon` public key into `artists/config.js`.

4.  **Auth settings** (Authentication → Providers / URL Configuration):

    - Set **Site URL** to your domain (e.g. `https://triplecrownmg.com`).
    - Add `https://YOURDOMAIN/setpassword.html` to **Redirect URLs**.
    - Turn **off** "Allow new users to sign up". Artists get in only by invite.

5.  **Create your own admin account.** Go to Authentication → Users → *Invite user*, enter your email, and set your password from the email link. Then in the SQL Editor run:

    ``` sql
    update public.profiles set role = 'admin' where email = 'you@yourlabel.com';
    ```

6.  **(Optional) Turn on the Invite button** on the admin page:

    ``` bash
    npm i -g supabase
    supabase login
    supabase link --project-ref YOUR_PROJECT_REF
    supabase functions deploy invite-artist
    ```

    Without it, you can still invite artists from Supabase → Authentication → Invite user.

7.  **Email:** Supabase's built-in email sender is rate-limited. Before you onboard real clients, add your own SMTP under Authentication → SMTP Settings (Resend, Postmark, SendGrid, or Google Workspace). You can also edit the Invite and Reset templates there.

------------------------------------------------------------------------

## How the business flow works

1.  An artist **applies** on `applytcmg.html`. The application appears under Admin → Applications.
2.  You approve them and click **Invite**. They get an email, set a password, and land on their dashboard.
3.  In Admin → Artists, set their **royalty rate** (the artist's share, e.g. 85%).
4.  The artist **submits a release**. It shows up in Admin → Releases as *Submitted*.
5.  You download the audio and cover art, deliver them to your DSP aggregator or distributor, and assign a UPC/ISRC. Move the release through *In Review → Approved*, or *Needs Changes* with a note the artist can see.
6.  Once it's out, paste the Spotify, Apple and other store URLs and set the status to **Live**. The smart link goes public, and clicks are counted.
7.  Each month, download the reports from your aggregator and **import them** in Admin → Import Stats:
    - The importer needs the columns `date, streams`.
    - Optional columns are `platform, revenue, upc, isrc`. A UPC or ISRC matches the row to the right release.
    - `revenue` is gross. The importer multiplies it by the artist's share.
    - Leave "Replace" ticked when you re-import a period, so it isn't counted twice.
8.  Artists see their streams and earnings update. When their balance reaches `MIN_PAYOUT`, they can **request a payout**. You send the money (e-Transfer or PayPal), then mark it **Paid** with the reference.

## Security notes

- Every table has row-level security. Artists can only read their own releases, stats and payouts, and can't change status, royalty rates, store links or roles, even with direct API calls.
- Audio masters sit in a **private** bucket that only the owning artist and admins can read. Cover art is in a public bucket under unguessable paths, because smart link pages need to show it.
- The `anon` key in `config.js` is safe to publish. **Never** put the `service_role` key in the site.

## Limits to know

- **Upload size:** Supabase Free allows 50 MB per file. Many WAV albums are bigger, so on the Pro plan raise the limit (Storage → Settings) and update `MAX_AUDIO_MB`.
- **Smart link link-previews:** social apps read `og:` tags without running JavaScript. Previews will show your logo, not each release's cover, unless you later add server-side rendering (e.g. a Netlify or Vercel function).
- **Spam on the Apply form:** there's a hidden honeypot field. If bots get through, add Cloudflare Turnstile.
- Before you sign real clients, have a lawyer draft your **distribution agreement** (term, royalty split, rights and takedowns). The portal tracks the numbers, but it isn't the contract.
