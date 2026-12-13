# Mint POS implementation plan and handoff

Status on 13 December 2026. This is a working evaluation build. Checkmarks identify implemented scopes with some automated verification. They do not certify entire phases. See [test details](docs/verification.md) and [setup and recovery](README.md).

## Implemented work

- [x] 1. Node/React/TypeScript workspace, local PostgreSQL migration, Prisma sessions, first owner, roles and cashier restrictions.
- [x] 2. Responsive navigation, dashboard, locally bundled Inter, theme switcher and real data. Desktop Chrome verified.
- [x] 3. Products, categories, stock, adjustments, weighted costs, internal barcodes, scanner input, labels, CSV/XLSX import and export.
- [x] 4. Cash, card, bank, split and credit billing, held sales, cash change, invoice history, receipt preview and print CSS.
- [x] 5. Customers, limits, due dates, opening debt, allocations, collections, cheques, reversal, balances, aging and statements.
- [x] 6. Suppliers, purchases, supplier settlements, linked sales and purchase returns.
- [x] 7. Expenses, drawer opening and closing, sales and cost calculations, reports and chart views.
- [x] 8. Local transactional outbox, retry, ordered event mirror, idempotency, interrupted queue and local receiver integration tests.
- [x] 9. Shared client with separate read-only cloud server mode, owner MFA, stale data and heartbeat indicators.
- [x] 10. Shop settings, selected role controls, audit history, manual and daily backups, portable snapshot restoration functions.
- [x] 11. Migration, type check, lint, 9 automated tests, one Chrome journey, visual inspection of three desktop screens, production build.
- [x] 12. Native training server launched, Windows scripts, compose templates, environment example, optional seed, installation and recovery guide written.

## Continue here before a shop pilot

1. Use a fresh test copy and stable PostgreSQL. Install Docker Desktop on a supported test machine, run setup.bat, register with the generated key, then exercise backup.bat, restore.bat and cold offline startup. Do not point Docker at the native data directory. Verify full recovery in a clean VM, corruption handling, USB, encrypted PUT storage, retention and safety copies. The interactive scripts and automatic schedule have not been tested end to end.
2. Provision a staging Supabase database using backend/cloud.sql and a TLS host using docker-compose.cloud.yml. Set the secrets in README. Test the original offline scenario again with a real network outage, process and database restarts, and automatic recovery. Validate owner mobile layouts and freshness over HTTPS. Add durable per-device identity, explicit conflict review and audited resolution, full business reconciliation and a verified cloud-to-local recovery procedure. The receiver currently compares event sequence and payload, with no independent balance reconciliation service. Sync polling runs in the Node service.
3. In backend/local/ledger.ts and backend/server.ts replace full-history projections for state and non-sale operations with indexed, paginated queries. Maintain atomic transaction ordering. Never prune the existing outbox until independent read models are migrated and verified. Load-test multi-terminal billing and large histories. Review integer range limits, timeouts, stale prices, credit and return corner cases, nonresellable stock losses, and drawer controls. Obtain independent accounting and security review before live use.
4. Complete field and screen coverage in frontend/src. Add product photos, shop logo upload, expense attachments, batches and physical count workflow, price history view, outstanding account summaries, more complete customer and supplier profiles, separate damaged and slow stock reports, grouped period exports with totals, and a dedicated full sale reversal workflow. Existing corrections use linked returns. Expand receipt options, permission matrix, settings tabs, backup status and scheduling UI. The application uses custom Tailwind and Radix components, not the entire requested shadcn/ui stack.
5. Extend tests/shop.spec.ts to cover every modal, keyboard shortcut, failed request and export. Verify mobile and tablet widths, physical scanner, actual 58/80 mm thermal printers, A4 printing and LAN HTTPS. Check the dashboard against a trusted manual ledger. Split large frontend bundles. Re-run npm.cmd run generate, npm.cmd run migrate, npm.cmd run typecheck, npm.cmd run lint, npm.cmd test, npm.cmd run build and npm.cmd run e2e.

No live shop, remote credentials, customer data, printer, Docker installation or real cloud storage was supplied. The local setup page is waiting for its first owner. Keep .env, .data and backups private.
