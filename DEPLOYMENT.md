# Deploying EduAssess for FREE

Buong stack ay libre: **Vercel** (frontend) · **Render** (backend) · **Neon** (database) ·
**Supabase Storage** (files) · **Brevo** (email).

| App | Free service | Build / start |
|---|---|---|
| `frontend/` (React + Vite) | Vercel Hobby | `npm run build` → `dist` |
| `backend/` (Django + DRF) | Render free web service | `pip install -r requirements.txt && python manage.py migrate` → `gunicorn config.wsgi:application` |
| Database | Neon free Postgres | `DATABASE_URL` |
| Uploaded files | Supabase Storage (S3) | `S3_*` env vars |
| Verification emails | Brevo free | `BREVO_*` env vars |

Ang mga kailangang variable ay nasa **`.env.production.example`**, at ang handa nang
config ay **`render.yaml`** + **`frontend/vercel.json`**.

---

## Step 0 — Push to GitHub

Isang repo lang, kasama ang `backend/` at `frontend/` (nasa `.gitignore` ang `node_modules/`,
`venv/`, at `*.env` — huwag mong i-force-add ang `.env`).

---

## Step 1 — Database (Neon, ~2 min)

1. [neon.tech](https://neon.tech) → sign in with GitHub → **New project**.
2. Copy ang connection string, hal.:
   `postgresql://neondb_owner:abc@ep-xyz.aws.neon.tech/neondb?sslmode=require`
3. Ito ang magiging `DATABASE_URL` sa Render. **Huwag kalimutan ang `?sslmode=require`.**

> Alternatibo: Supabase Postgres, Aiven, o ang dating Render Postgres (kung available pa
> sa account mo). Kahit ano basta PostgreSQL.

---

## Step 2 — Backend (Render)

**Pinakamadali (Blueprint):**
1. Render → **New → Blueprint** → piliin ang repo.
2. Babasahin nito ang `rootDir: backend`, build/start command, at `SECRET_KEY` (auto-generated).
3. Ipapakita ang dalawang form field: **`DATABASE_URL`** (Step 1) at
   **`CORS_ALLOWED_ORIGINS`** → ilagay muna ang pansamantalang
   `https://PLACEHOLDER.vercel.app` (aayusin natin sa Step 4).
4. **Apply** → antaying mag-deploy.

**Manually naman (kung walang Blueprint):** New → Web Service → piliin ang repo →

| Field | Value |
|---|---|
| Root Directory | `backend` |
| Runtime | Python |
| Build Command | `pip install -r requirements.txt && python manage.py migrate` |
| Start Command | `gunicorn config.wsgi:application` |

Env (Settings → Environment): tingnan ang **`.env.production.example`** → bagong Render.
Minimum: `DEBUG=False`, `SECRET_KEY`, `DATABASE_URL`, `CORS_ALLOWED_ORIGINS`.

> `ALLOWED_HOSTS` at `RENDER_EXTERNAL_HOSTNAME` ay awtomatikong dinadagdag ng `settings.py`.

---

## Step 3 — Frontend (Vercel)

1. [vercel.com](https://vercel.com) → **Add New → Project** → piliin ang repo.
2. **Root Directory** = `frontend` (mahalaga — nandoon ang `package.json` at `vercel.json`).
3. Framework preset: **Vite** (auto-detect), Build: `npm run build`, Output: `dist`.
4. **Environment Variables** (bago mag-deploy!):
   ```
   VITE_API_URL = https://<render-service>.onrender.com/api
   ```
5. **Deploy**.

Ang `frontend/vercel.json` ay may SPA rewrite, kaya gumagana ang pag-refresh sa
`/dashboard/exam` at iba pang deep link.

---

## Step 4 — Iugnay ang dalawa (CORS)

1. Kunin ang final Vercel URL, hal. `https://eduassess.vercel.app`.
2. Render → service → **Environment** → palitan ang `CORS_ALLOWED_ORIGINS`:
   ```
   https://eduassess.vercel.app
   ```
   (walang trailing slash, at kung may ibang domain, paghiwalayin gamit ang `,`)
3. **Save** → magre-redeploy (CORS binabasa sa boot).

---

## Step 5 — Files at email (pwedeng i-postpone, pero kailangan sa production)

**Files (Supabase Storage)** — README §4. Kapag walang `S3_*`, nasa Render disk ang mga
upload → **mawawala sa bawat redeploy** (at `MEDIA` ay hindi sinuserve kapag `DEBUG=False`).

**Email (Brevo)** — README §5. Kapag walang `BREVO_*`, nasa Render **Logs** lang ang
6-digit code → hindi makakapag-verify ang bagong student sa production.

---

## Post-deploy checklist

- [ ] Landing page nagbubukas sa Vercel; may laman ang `VITE_API_URL` (DevTools → Network).
- [ ] Makakapag-login ang admin/instructor/student.
- [ ] Bagong registration → may darating na verification code (Brevo).
- [ ] **Login limit:** 5 maling password → *1st Warning* dialog, 10 → *2nd Warning*,
      15 → *Banned for 1 day* (nasa `LoginAttempt` table sa Neon — patunayan sa
      `python manage.py shell` o sa Render Logs ang `auth.login_warning`).
- [ ] Lahat ng alert ay SweetAlert2, at tama ang layout sa telepono (DevTools → responsive mode).
- [ ] Pag-refresh sa `/admin/users` ay hindi 404.

---

## Free-tier caveats

- **Render free sleeps** ~15 min walang request → unang tawag ay ~50 s (cold start).
- **Render disk = ephemeral** → walang database at walang upload doon; Neon + Supabase.
- **Bawat env change = redeploy/restart** (`VITE_API_URL` sa Vercel = bagong *build*, hindi lang save).
- Mga free tier ay may quota (Render: 750 h/bulan; Vercel/Hobby: personal projects lang;
  Neon: 0.5 GB). Sapat para sa demo at classroom use.

## Troubleshooting

| Sintoma | Dahilan / ayos |
|---|---|
| `CORS policy: No 'Access-Control-Allow-Origin'` | Mali ang `CORS_ALLOWED_ORIGINS` o hindi pa na-restart ang Render. |
| Blank page sa Vercel | `VITE_API_URL` walang laman o hindi na-set bago mag-build → palitan at **Redeploy**. |
| 404 kapag nag-refresh sa malalim na link | Hindi naka-set ang Root Directory sa `frontend`, o nawala ang `vercel.json`. |
| `DisallowedHost` | Kulang ang `ALLOWED_HOSTS` (dapat kasama ang Render hostname). |
| `relation "accounts_loginattempt" does not exist` | Hindi nag-run ang migrate → punan ang Build Command ng `… && python manage.py migrate`, o **Manual Deploy → Deploy latest commit**. |
| 500 lalo na sa unang login | Tingnan ang Render **Logs**; kadalasan `DATABASE_URL` na walang `sslmode=require`. |
| Upload nawawala pagkatapos ng deploy | Walang `S3_*` → kailangan ang Supabase Storage (Step 5). |
