# Free deployment (Render + Neon)

The public demo runs at no cost: one container on Render's free tier and a free Neon Postgres.
For a production setup (separate API, worker and database), see [DEPLOY.md](DEPLOY.md).

```
Browser ──HTTPS──> Render (one container)
                     Caddy :$PORT ── /api ──> Node all-in-one (API + worker + migrations) ──> Neon Postgres
                       └── React app (static files)                                           └──> Gemini
```

The `render` stage in the Dockerfile packs Caddy and the all-in-one Node process into one image
(`deploy/render-start.sh` supervises both), so the app and the API share one origin: no CORS.

## Steps
1. **Neon** (neon.tech): create a project and a database named `documind`. Copy the **direct** connection
   string (host without `-pooler`): the app relies on `LISTEN/NOTIFY`, which a pooler drops.
2. **Gemini key**: aistudio.google.com → Get API key (free tier).
3. **Render** (render.com): New → Blueprint → this repo. `render.yaml` defines the service; fill in
   `DATABASE_URL`, `GEMINI_API_KEY` and `WEB_ORIGIN` (the service URL, e.g. `https://documind.onrender.com`).
4. Deploy. Migrations run at startup; `/api/health` turns green when the database is reachable.

## Free-tier trade-offs
- The service sleeps after 15 minutes without traffic; the first request then takes ~30–60 s.
- The disk is wiped on every restart. Uploaded PDFs are therefore also copied into Postgres
  (migration 005) and restored to disk on demand, so documents survive restarts.
- Abuse and cost guards are tightened in `render.yaml`.
