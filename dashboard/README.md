# NumDeal dashboard

The website for the VC tracker: a public part (companies and approved funding rounds) and a private admin part (review queue, approve / reject, company editor). Built from the design handoff (`design_handoff_numdeal`) and [docs/frontend-prompt.md](../docs/frontend-prompt.md).

It is a static site: there is no server of its own. Pages run in the visitor's browser and talk to Supabase directly. **What each person may see or change is decided by the database's rules** (`supabase/schema.sql`, section 6), not by this code.

## How it fits together

| Part | Role |
|---|---|
| `src/lib/api.ts` | **Every** call to Supabase. Public pages read only the views `public_companies`, `funding_rounds` and `public_sources`. Approve, reject and the approval suggestions call the database functions `approve_detection`, `reject_detection` and `approval_suggestions`. None of that logic is copied here. |
| `src/lib/format.ts` | Display rules for figures (`~$60M`, `$8–15B`, `$850M+`, "Not disclosed"…). Display only, never changes data. `npm test` checks them. |
| `src/lib/strings.ts` | All interface text, English (default) and French. |
| `src/lib/auth.tsx` | Sign-in with email + password. The admin is the account whose `app_metadata.role` is `admin` (see `supabase/README.md`). |
| `src/pages/public/` | Home, Companies, Company page, Latest rounds. |
| `src/pages/admin/` | Login gate, Review queue, Approve (4 steps), Rejected, Companies, Company editor (also "Add company"). |
| `src/styles.css` | The design tokens (colours, fonts, spacing) and components. |

Routes: `/`, `/companies`, `/companies/:id`, `/rounds`, and `/admin` (→ `/admin/queue`, `/admin/approve/:id`, `/admin/rejected`, `/admin/companies`, `/admin/companies/:id`, `/admin/companies/new`).

## Run it on your computer

Requires Node.js 20 or newer.

1. Copy `.env.example` to `.env` (in this `dashboard` folder) and fill in:
   - `VITE_SUPABASE_URL`: the project address, `https://xxxx.supabase.co`;
   - `VITE_SUPABASE_PUBLISHABLE_KEY`: the **publishable** key (`sb_publishable_…`), or the legacy `anon` key.

   **Never the secret / service_role key**: everything in this app is sent to every visitor's browser. The app refuses to start if it detects a secret key.
2. `npm install`
3. `npm run dev`, then open http://localhost:5173 (admin area: http://localhost:5173/admin).

Other commands: `npm run build` (type-check + production build into `dist/`), `npm test` (figure display rules).

## Put it online (Vercel, free)

1. Push this repository to GitHub (already done for the scraper).
2. On https://vercel.com, sign in with GitHub → **Add New… → Project** → pick the `VC-tracker` repository.
3. Set **Root Directory** to `dashboard`. Vercel detects Vite (build `npm run build`, output `dist`).
4. Under **Environment Variables**, add `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (same values as your `.env`).
5. **Deploy.** Every later push to `main` updates the site automatically.

`vercel.json` (and `public/_redirects` for Netlify) sends every address to the app, so links like `/companies/…` work when opened directly.

In Supabase → **Authentication → URL Configuration**, set **Site URL** to the Vercel address once it exists.

## Differences from the design prototype

- No "Demo view: Visitor / Admin" toggle and no demo login hint (prototype only). The admin area is at `/admin` and needs your login.
- **Public company search** covers name and sector only. Aliases are not in the public view (they are admin data), so visitors can't search by them. Admin searches do use aliases.
- **Approval suggestions** come from the database in its own raw format ("892400000 EUR (Oct 2026)"). They are reformatted for display ("€892M · Oct 2026"). The reasons under each suggestion are the database's own English text.
- **Add company** (not designed): reuses the company editor, empty. Button on the admin Companies page.
- Queue pages load 25 detections at a time (prototype: 6), rejected 50.
- **Loading states** (not designed): plain pulsing blocks in the surface colour.
- The valuation chart on Companies is hidden while no approved round has a stated valuation.
- **Reduced motion** (accessibility setting): the carousel stops and the wave shows a still frame.
