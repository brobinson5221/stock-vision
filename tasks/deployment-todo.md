# Render and Vercel rollout checklist

> Historical. The public demos have been off since December 21, 2026
> ([record](deployment-history.md)).

This checklist preserves the original rollout plan. The Render rewrite
shipped in [PR #26](https://github.com/brobinson5221/stock-vision/pull/26),
and [PR #37](https://github.com/brobinson5221/stock-vision/pull/37) switched
the Vercel proxy to Hostless. The historical checkboxes below describe the
old rollout. Use the [current hosted preview runbook](../README.md#review-a-hosted-preview)
and the [production deployment history](deployment-history.md) for active verification.

## 1. Bring up the Render demo

**Dependency and scope** — The existing Docker image is on `main`. This step
uses the Render dashboard and the existing local Docker smoke command.

- [ ] Build and start the existing image using the [Docker runbook](../README.md#run-with-docker).
  Run `uv run --locked python scripts/smoke_container.py` against the local container.
- [ ] In Render, connect the GitHub repo to a Free web service. Use `main`,
  Docker runtime, and the root `Dockerfile`. Set `PORT=8000` to match the
  container and use `/api/health` as the HTTP health check. Leave auto-deploy
  off until the first hosted smoke passes, then use **After CI Checks Pass**.
  [Web service settings](https://render.com/docs/web-services) ·
  [Health checks](https://render.com/docs/health-checks) ·
  [Deploy settings](https://render.com/docs/deploys)
- [ ] Record the Render URL and commit. Over HTTPS, verify `/` loads the
  screener, `/api/health` returns `{"status":"ok"}`, and `/api/stocks?limit=1`
  returns one row and `synthetic-sample` provenance.

## 2. Connect Vercel PR previews

**Dependency and scope** — Use the verified Render URL from step 1. The first
implementation PR adds `frontend/vercel.json` and carries the verification in
step 3. Give the rewrite and the runbook their own commits.

- [ ] Import the GitHub repo into Vercel Hobby. Set Root Directory to
  `frontend`, Framework Preset to Vite, Node.js to `24.x`, Install Command to
  `npm ci`, Build Command to `npm run build`, and Output Directory to `dist`.
  Use a PR preview URL for review. Render remains the public demo URL.
  [Vite on Vercel](https://vercel.com/docs/frameworks/frontend/vite) ·
  [GitHub previews](https://vercel.com/docs/git/vercel-for-github)
- [ ] Add an external rewrite in `frontend/vercel.json` from `/api/:path*` to
  `https://<render-service>.onrender.com/api/:path*`. Preserve the `/api`
  prefix and verify that query parameters reach FastAPI. Keep provider
  credentials out of frontend configuration. [Vercel rewrites](https://vercel.com/docs/routing/rewrites)
- [ ] Run `npm --prefix frontend run lint` and `npm --prefix frontend run build`.
  Confirm the Vercel Preview commit matches the PR head and the Preview's
  `/api/health` returns FastAPI JSON.

## 3. Verify and document the hosted flow

**Dependency and scope** — Use both URLs from steps 1 and 2. Add the verified
setup and recovery instructions to `README.md` in the implementation PR.

- [ ] Compare direct Render and proxied Vercel responses for `/api/stocks?limit=1`
  and `/api/stocks?limit=0`. Expect the same sample row and provenance for the
  valid request and a JSON 422 for the invalid limit.
- [ ] In Chromium on the Vercel preview, confirm the stock table populates.
  Exercise search, sector filters, sorting, and pagination. Repeat first load
  after Render has been idle for at least 15 minutes. Record cold and warm
  results and verify the existing Retry control if the cold request fails.
- [ ] Record hosted smoke evidence and current-head GitHub checks in the PR.
  Publish the dashboard settings, verification steps, and recovery path in the
  README. If a check fails, capture the failed URL, response, and relevant logs
  and resolve the cause before marking the rollout ready to merge.
