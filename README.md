# 2FLY SUPPORT V2

Standalone Cloudflare Workers + D1 support portal, adapted from the V1 design. The existing Google Form and 2FLY systems are untouched. The Worker serves website and API on the same origin. Do not publish public/ alone to Netlify: the backend is required.

## 1. Deployment (Windows PowerShell)
Install Node.js 22+ LTS. Extract ZIP and open a terminal in the folder containing wrangler.toml.

```powershell
npm install
npx wrangler login
npx wrangler d1 create 2fly-support-db
```
Copy the new database ID into wrangler.toml, replacing REPLACE_WITH_D1_DATABASE_ID. Use a NEW database, not your existing 2FLY database.

```powershell
npx wrangler d1 migrations apply 2fly-support-db --remote
```

## 2. Create owner and staff accounts
Generate a unique private high-entropy login key for each person. Replace example emails and names:

```powershell
npm run staff -- owner@example.com "Owner" owner All
npm run staff -- finance@example.com "Finance staff" staff Finance
```
Departments: Finance, Admin, Shipment, Packing, Customer service (quote names with spaces). Owner sees all; staff see only their department. Refunds go to Finance. Copy the generated SQL (NOT the private login key) into Cloudflare Dashboard > Workers & Pages > D1 > 2fly-support-db > Console and execute. Keep keys private, never commit them. Running the generator again for the same email rotates its key and invalidates existing sessions after the SQL is executed. Revoke staff with `UPDATE staff SET active=0 WHERE email='staff@example.com'; DELETE FROM sessions WHERE email='staff@example.com';` (use actual email).

## 3. Deploy

```powershell
npx wrangler deploy
```
Open the workers.dev URL printed by Wrangler. Customer portal: `/`; staff dashboard: `/admin`; tracking: `/track`. Optional: connect support.2flygalleria.com as a Worker custom domain after testing. No separate Netlify or Pages project needed. Use one canonical hostname for customer tracking links.

## 4. Test before rollout
Use fictitious orders. Submit once, save private link, submit identical concern again (duplicate rejected). Submit malformed order (flagged). Sign into admin, claim ticket, change status, add customer-facing update, save and refresh tracking. Test owner and separate departments in different browser profiles. Verify anonymous /api/admin/tickets access denied. Try concurrent submissions and edits, confirm one duplicate record and stale edit rejection. Test mobile and shared Wi-Fi rate limits. Verify real D1 behavior and notifications. Only announce after successful deployment tests.

## 5. Daily operations
Assign department owners. New tickets route by concern. Flagged submissions appear in Needs verification; owners clear flag or quarantine spam. Claim tickets, add internal notes and a separate customer-facing update. Never put private information in public updates. To resolve, add resolution note and new public update. Open tickets with 24h inactivity are overdue. Enable Sound in each browser tab; polling runs every 30s while page visible and drawer closed. No background push notifications. Owner analytics span all records; staff analytics cover their department. Search and filters apply to the loaded page (500 records); overdue and total counts cover all accessible records.

Tracking uses a 256-bit random secret in a URL fragment; only its hash is stored. Customer must save link; no automatic recovery or OTP. Duplicate response never reveals an existing tracking secret. If lost, ask customer to contact official page, verify identity manually, and communicate status privately. Do not post tracking links publicly. Ticket ID alone cannot retrieve updates.

## Anti-abuse defaults and limits
No customer login or CAPTCHA required. Backend enforces honeypot, request size limit, same-origin writes, approximate form validation (malformed forms flagged, not rejected), exact normalized duplicate check backed by D1 unique index, and time-window limits: 12 submit attempts/IP/hour, 5 per parsed customer identifier/hour, 60 tracking requests/IP/minute, 12 login attempts/IP/15min. Fixed windows are not a guarantee against deliberate abuse; shared IPs can be limited and modified order text may bypass duplicate checks. No automatic payment verification or 2FLY NUMBERS integration. Manually verify paid orders including those not yet recorded. Turnstile can be added if needed. Do not collect PINs, OTPs or passwords from customers. Review privacy notice and retention/deletion schedule before launch. D1 stores full order text containing personal data; restrict Cloudflare account access and export backups only to authorized private storage.

## Local validation
`npm test` uses Node 22+ SQLite to exercise Worker logic and schema without Cloudflare credentials. Tests cover public submission, duplicates, access restrictions, tracking privacy, updates, history, stale edits, logout, malformed submissions, rate limits, origin checks. This does not replace real D1/deployment testing.

## Seven-day pilot
Record daily repeated follow-ups, public complaints, resolution time, overlooked payments, and open tickets at closing. Compare against week before launch. Do not force customers to resubmit existing concerns already being handled. Public comment template: “hi po sir! kindly submit your concern through our official support website para ma-track at ma-assist po namin kayo properly. [support link] pasensya na po sa abala and thank you for your patience!”
