# 2FLY SUPPORT V2 — Netlify edition

Netlify hosts public/ and the same-origin API bridge. Cloudflare Worker is API-only and accepts calls authenticated by a server-side shared secret; D1 stores tickets and staff. No database secrets go in frontend files or GitHub. Use a new support database.

## 1. Upload and deploy frontend

Replace matching files in the existing GitHub repository with this archive. Connect repository to Netlify (production branch main or your actual branch). Base directory blank; build command blank; publish directory public; functions directory netlify/functions. netlify.toml configures these. Set the desired Netlify project name. Until the backend is configured, the site renders but API requests return an error. Do not announce the site yet.

## 2. Create Cloudflare D1 and backend

Install Node.js 22+ LTS. Open a terminal in the extracted project folder.

```powershell
npm install
npx wrangler login
npx wrangler d1 create 2fly-support-db
```

Copy the database ID into wrangler.toml (replace REPLACE_WITH_D1_DATABASE_ID). Apply migration and deploy Worker:

```powershell
npx wrangler d1 migrations apply 2fly-support-db --remote
npx wrangler deploy
```

Generate a 64-character random hex secret privately using `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`. Set it with `npx wrangler secret put SUPPORT_PROXY_SECRET` (paste at prompt). Save the same secret privately for Netlify. The Worker fails closed without the secret. Do not commit it or paste it into chat.

## 3. Connect Netlify and create staff

In Netlify project environment variables, add SUPPORT_WORKER_URL (the HTTPS workers.dev origin printed by Wrangler, without a path) and SUPPORT_PROXY_SECRET (same random secret). Make these available to Functions at runtime; production only where scopes are available. Redeploy. Use the Netlify site URL for both customer and admin pages; the backend URL is not a customer URL. Test `/`, `/admin`, `/track.html` and all API workflows. Do not expose secrets in logs.

Create staff accounts privately:

```powershell
npm run staff -- owner@example.com "Owner" owner All
npm run staff -- finance@example.com "Finance staff" staff Finance
```

Departments: Finance, Admin, Shipment, Packing, Customer service. Owner sees all; staff see only their department. Copy the generated SQL (not the private login key) into the new D1 database Console and execute it. Give each person their own key privately. Rotate or revoke credentials if necessary. Never commit keys. Keep backups private.

## 4. Test before rollout
Use fictitious orders. Submit once, save private link, submit identical concern again (duplicate rejected). Submit malformed order (flagged). Sign into admin, claim ticket, change status, add customer-facing update, save and refresh tracking. Test owner and separate departments in different browser profiles. Verify anonymous /api/admin/tickets access denied. Try concurrent submissions and edits, confirm one duplicate record and stale edit rejection. Test mobile and shared Wi-Fi rate limits. Verify real D1 behavior and notifications. Only announce after successful deployment tests.

## 5. Daily operations
Assign department owners. New tickets route by concern. Flagged submissions appear in Needs verification; owners clear flag or quarantine spam. Claim tickets, add internal notes and a separate customer-facing update. Never put private information in public updates. To resolve, add resolution note and new public update. Open tickets with 24h inactivity are overdue. Enable Sound in each browser tab; polling runs every 30s while page visible and drawer closed. No background push notifications. Owner analytics span all records; staff analytics cover their department. Search and filters apply to the loaded page (500 records); overdue and total counts cover all accessible records.

Tracking uses a 256-bit random secret in a URL fragment; only its hash is stored. Customer must save link; no automatic recovery or OTP. Duplicate response never reveals an existing tracking secret. If lost, ask customer to contact official page, verify identity manually, and communicate status privately. Do not post tracking links publicly. Ticket ID alone cannot retrieve updates.

## Anti-abuse defaults and limits
No customer login or CAPTCHA required. Backend enforces honeypot, request size limit, same-origin writes, approximate form validation (malformed forms flagged, not rejected), exact normalized duplicate check backed by D1 unique index, and time-window limits: 12 submit attempts/IP/hour, 5 per parsed customer identifier/hour, 60 tracking requests/IP/minute, 12 login attempts/IP/15min. Fixed windows are not a guarantee against deliberate abuse; shared IPs can be limited and modified order text may bypass duplicate checks. No automatic payment verification or 2FLY NUMBERS integration. Manually verify paid orders including those not yet recorded. Turnstile can be added if needed. Do not collect PINs, OTPs or passwords from customers. Review privacy notice and retention/deletion schedule before launch. D1 stores full order text containing personal data; restrict Cloudflare account access and export backups only to authorized private storage.

## Local validation
`npm test` uses Node 22+ SQLite and a mocked upstream to exercise Worker logic, schema and the Netlify API bridge without Cloudflare credentials. Tests cover public submission, duplicates, access restrictions, tracking privacy, updates, history, stale edits, logout, malformed submissions, rate limits, origin checks. This does not replace real D1/deployment testing.

## Seven-day pilot
Record daily repeated follow-ups, public complaints, resolution time, overlooked payments, and open tickets at closing. Compare against week before launch. Do not force customers to resubmit existing concerns already being handled. Public comment template: “hi po sir! kindly submit your concern through our official support website para ma-track at ma-assist po namin kayo properly. [support link] pasensya na po sa abala and thank you for your patience!”
