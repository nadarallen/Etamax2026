# Hardening review 2026-12-21

- Branch `fix/security-hardening`, commits `278f65c..7b9eda8` (6 commits), diff `git diff 98c7ec5..HEAD`
- Reviews the fixes for findings F2, F3, F4, F5, F8 and the `scripts/seed-mongo.js` passwords from
  `2026-12-21-seed-routes-review.md` (on branch `fix/remove-unprotected-seed-routes`).
- Out of scope (scheduled): F1 JWT fallback, F6 middleware junk cookie, F7 `/api/admin/seed`.
- Method: static review, plus a logic test of the cron helper and gitleaks on the commit range. No app run, no DB, no network.
  Secret values are not shown. Where it matters, they were compared programmatically.

## Verdict: CHANGES REQUIRED (small)

F2, F3, F5, F8 and the seed passwords are closed. **F4 is not closed**: `src/app/profile/page.jsx:73-75`
still reads `NEXT_PUBLIC_PAYMENT_BYPASS_CODE` and has a hard-coded fallback literal. The new
`checkBypassCodeAction` is an unauthenticated guessing oracle (confirmed). Both fixes are small.

## Per-finding check

| Finding | Status | Evidence |
|---|---|---|
| F8 cron/cleanup | Closed | `src/lib/cron-auth.ts:4-15` fails closed when `CRON_SECRET` is unset. It accepts only `Authorization: Bearer <secret>` with a constant-time compare, and the `?key=` query fallback is gone (`src/app/api/cron/cleanup/route.ts:11-14`). Logic test on a copy of the helper (the `next/server` type import was stubbed): unset secret with no header, `Bearer ` or `Bearer undefined` → false; correct → true; wrong, missing, lowercase `bearer`, or multibyte → false. This matches the header Vercel Cron sends when `CRON_SECRET` is set in the project env. |
| F2 fix-orphans | Closed | `src/app/api/cron/cleanup/fix-orphans/route.ts:9-12`: allowed if `isAuthorizedCronRequest(req)` **or** `getSession()` role is SUPER_ADMIN. `getSession` verifies the JWT, so a junk cookie gets 401. Lines 19-21 refuse with 409 when there are 0 events, which removes the "delete all registrations" case. Residual: a forged SUPER_ADMIN token under F1 still passes (tracked as F1). |
| F3 mock payment | Closed | `src/server-actions/payment.ts:138-150`: refuses unless mock mode (`RAZORPAY_KEY_ID` unset or placeholder, lines 12-14), the order id starts with `mock_order_`, the top-level `Payment.userId` equals the session user, and the status is `INITIATED`. In production `RAZORPAY_KEY_ID` is set, so the action always refuses, and real Razorpay order IDs never match the `mock_order_` prefix. Mock payments are created with top-level `userId: session.user.id` and status `INITIATED` (`payment.ts` ~line 105-110), so ownership checks the right field. Nit: a non-string `orderId` throws (500), which is harmless. |
| F4 bypass code | **Open** | See H1 and H2 below. `src/app/payment/confirm/page.jsx` now validates on the server (lines 34-50) and its literal fallback is removed. `initiatePaymentAction` (`payment.ts:43`) uses the constant-time compare, but it has **no callers** in `src/` and is dead code. |
| F5 registerAction | Closed | `src/server-actions/auth.ts:50`: `const role = Role.STUDENT`. Registering with a privileged email now creates a STUDENT, and roll number, branch and semester are required. Existing admin accounts are not affected. |
| Seed passwords | Closed (functional nit) | `scripts/seed-mongo.js:36-42` reads `SEED_SUPERADMIN_PASSWORD` / `SEED_CLUBADMIN_PASSWORD` (12+ chars) from `process.env` and exits before `mongoose.connect` when they are missing. Nit: the script reads `MONGODB_URI` by parsing `.env.local` itself (lines 10-21), but it does **not** read the SEED_* values from that file. `.env.example` (section 9) suggests putting them there, where they are ignored. The script fails closed. To use it, export them in the shell, or parse them from `envVars` too. Fail-closed behaviour checked statically; a test run was blocked by the sandbox. |

## New / remaining issues

| # | Sev | Location | Issue | Fix |
|---|---|---|---|---|
| H1 | Medium | `src/app/profile/page.jsx:73-75` | Still `process.env.NEXT_PUBLIC_PAYMENT_BYPASS_CODE \|\| '[REDACTED-LITERAL]'`. If the NEXT_PUBLIC var is still set at build time, the code is inlined into the profile bundle, so F4 is still exploitable. If it is removed, the profile page accepts the hard-coded literal. That literal does not match the server code in history (compared), so `/payment/confirm` then rejects it: an inconsistent UX. | Use `checkBypassCodeAction` here too (same pattern as confirm page) and delete the literal. |
| H2 | Low-Medium | `src/server-actions/payment.ts:26-28` | `checkBypassCodeAction` has no session check and no rate limit. Server actions can be POSTed with a `Next-Action` header to any path, including public `/`, so it is a fully **unauthenticated** guessing oracle. Coordinator's assessment confirmed. Impact is bounded: the code only unlocks the client-side eligibility gate, and it never skips payment (see H3). | Require `getSession()`, rate-limit (Upstash limiter already exists) and return false on non-string input. |
| H3 | Medium (pre-existing) | `src/app/api/payments/razorpay/create-order/route.ts` | The eligibility rule (technical + cultural + seminar + all 3 days, team rule) is enforced **only in the client** (`confirm/page.jsx:136-142`, `profile/page.jsx`). `create-order` ignores both `bypassCode` and eligibility, so any user can pay for any subset by calling the API directly. The bypass code therefore protects nothing on the server. | Enforce eligibility in `create-order` and apply the bypass there (a product decision). |
| H4 | Low | `src/server-actions/payment.ts:31` | `initiatePaymentAction` is unused. Its mock path still creates `mock_order_` payments when Razorpay keys are missing, and it remains an exported action. | Delete it, or keep it dev-only. |

## Regression check (static)

- Real Razorpay payments: `create-order`, `verify` and the webhook are unchanged. No regression.
- Bulk payment with bypass (`src/hooks/useRazorpay.js:57-67`): still sends `bypassCode` to `create-order`, which ignores it, as before. No regression. The confirm page needs `PAYMENT_BYPASS_CODE` set in the **server** env for the bypass UI to work.
- Registration: normal students are unchanged. Self-registration can no longer create admins (intended).
- Cron (15 min, `vercel.json`): now returns **401** unless `CRON_SECRET` is set in the runtime env. Before, it ran open when the var was unset. The in-repo Docker setup (`docker-compose.yml`, `nginx/nginx.conf`, `scripts/deploy.sh`) has **no** cron trigger, so on the Docker deployment cleanup only runs if an external crontab calls it. Any such caller using `?key=` will now get 401 and must send `Authorization: Bearer ...`. Not verifiable from the repo.
- Gitleaks on `98c7ec5..HEAD`: no leaks. `git log -p` grep for home paths, emails, live keys and URIs with credentials: 0 hits.

## Production env changes required

1. **Remove `NEXT_PUBLIC_PAYMENT_BYPASS_CODE`** from every env (Docker `.env*`, Vercel) and **rebuild**: NEXT_PUBLIC values are inlined at build time. Rotate `PAYMENT_BYPASS_CODE` (it was public) and keep it server-only.
2. **Set `CRON_SECRET`** (strong random value, no trailing whitespace) in the runtime env. On Vercel this makes the cron send the matching header. On Docker, add a host or sidecar cron that calls `/api/cron/cleanup` with `Authorization: Bearer $CRON_SECRET`, or pending registrations will never be released.
3. For seeding, export `SEED_SUPERADMIN_PASSWORD` / `SEED_CLUBADMIN_PASSWORD` in the shell (see nit above). Never commit them.
4. Ensure `RAZORPAY_KEY_ID` is a real (rotated) key in production, otherwise mock mode turns on.

## Coordinator follow-up 2026-12-21

- H1 fixed in `115d9b4` (profile page validates the code via `checkBypassCodeAction`; `NEXT_PUBLIC_PAYMENT_BYPASS_CODE` and the hard-coded fallback are gone from `src/` and `scripts/`), with a 600 ms debounce in `4cfe074` so typing does not exhaust the rate limit.
- H2 fixed in `bde72e9`: `checkBypassCodeAction` requires a session, a string of 1–64 chars, and passes `bypassCheckLimiter` (Upstash sliding window 5/min per user; allows when Upstash is not configured, like the middleware).
- Seed nit fixed in `944d469` (`SEED_*_PASSWORD` from the environment or `.env.local`).
- Checks at `4cfe074`: `tsc --noEmit` exit 0; eslint 179 errors (unchanged from master), 141 warnings; `next build` compiles (page-data collection needs production env vars, as on master); gitleaks on `2723606..HEAD` clean.
- Still open: H3 (eligibility and bypass enforced only in the browser; product decision), H4 (unused `initiatePaymentAction`), and tomorrow's F1/F6/F7.

## Follow-up 2026-12-21 (evening): F1, F6, F7

- F1 fixed in `b6dfbd8`: no hard-coded JWT secret. `src/lib/auth.ts` throws when `JWT_SECRET` is unset; the middleware treats every token as invalid without it.
- F6 fixed in `dc8e785`: the middleware accepts a session only when the JWT verifies and `role` is a known `Role`. Otherwise API paths get 401 and pages redirect to `/login`, and an invalid `session` cookie is deleted. The STUDENT fallback is gone.
- F7 fixed in `e0254fb`: unused `GET /api/admin/seed` deleted; `scripts/seed-admin.js` covers seeding.
- Checks at `e0254fb`: `tsc --noEmit` exit 0; `src/middleware.ts` now lint-clean; eslint total down by one error from the branch base; gitleaks on `98c7ec5..HEAD` clean.
- Still open: H3 (eligibility enforced only in the browser; product decision), H4 (unused `initiatePaymentAction`).
- Status: the project is a development copy, not in production. Credentials that leaked in earlier history must be revoked at each provider; code changes do not remove them from history.

## Follow-up 2026-12-22: plain-text passwords

- `user.generatedPassword` is gone from the `IUser` type and nothing writes it (registration, admin reset and
  `scripts/seed-admin.js`). Passwords are still emailed; only the bcrypt hash is stored.
- The admin export and `/admin/passwords` page (now "Student Accounts") list all students with no password.
- The schema keeps a hidden placeholder (`select: false`, setter discards writes) so queries never load legacy
  values before the migration runs. `getUsersAction` also uses a field allow-list.
- CSV cells on `/admin/passwords` are escaped and formula prefixes neutralised. Other CSV exports are unchanged.
- **Pending:** existing values remain in the database until the migration is run with `MONGODB_URI` set:
  `npm run migrate:unset-generated-password` (dry run), then the same with `-- --apply`. Deploy this code first
  (old code writes the field again), then migrate, then remove the schema placeholder.
- History purge of `.env` files: plan in `env-history-purge-plan.md`; not run.
