# Tasks

## Handoff

- Goal: stop storing and exporting plain-text passwords; plan the `.env` history purge.
- Last verified state (branch `fix/no-plaintext-passwords`, not pushed): `tsc --noEmit` exit 0; `npm test` 2/2;
  eslint 241 errors / 147 warnings, same totals as `master` at `47a268c`; migration checked on a throwaway local
  mongod only. The app was not run and `next build` was not run.
- Next action: review and merge; run the migration against the real database; rotate credentials and then run
  `docs/security/env-history-purge-plan.md` (Allen).
- Blockers: none for the code. Migration and purge need Allen.

## Board

- [x] Stop persisting `generatedPassword`; remove it from the admin export
- [x] Migration to unset existing values
- [x] Write the `.env` history purge plan
- [ ] Run the migration on the real database
- [ ] Rotate leaked credentials
- [ ] Run the history purge (Allen only)
- [ ] H3: enforce eligibility on the server (product decision)
- [ ] H4: remove unused `initiatePaymentAction`
- [ ] `scripts/seed-admin.js` falls back to a built-in default admin password
