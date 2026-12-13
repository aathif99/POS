# Mint POS for Sri Lanka

A local-first retail application for evaluation. Begin with a training shop. Review [TASKS.md](TASKS.md) before entering live records. The remote dashboard is optional. No card number, PIN or CVV should be entered anywhere, including in notes. Use processor references only.

## On this Windows machine

The workspace already has a Node 24 installation, dependencies, a generated client, built browser assets, an empty migrated database and a local .env. Open [the shop](http://127.0.0.1:3000) if the server is running. If the computer has restarted, double-click **start-local.bat** and wait for **POS ready**. Keep that window open. Stop with Ctrl+C in that window, then use **stop-local.bat**. The first developer server may be running separately from the command window. Do not start two copies.

1. On the main PC at 127.0.0.1, choose a username of at least two characters and a unique password of at least twelve. Leave the setup key empty for native loopback access. Click **Create administrator**. There is no default login.
2. In **Settings**, set the shop name, address, contact details, receipt size and prefixes. Cash, stock quantities, and customer balances start at zero. Money is in LKR. The accounting day uses Colombo time. Tax starts off. A zero credit limit means unlimited. Configure a default before allowing cashier credit sales.
3. Create individual accounts in **Users and Roles**. Set cashier permissions in Settings. Click the avatar to change your password. The local session locks after inactivity. Sign out at the end of the shift.
4. Add categories, products and customers. Record opening balances once. Opening stock and cost are set on creation. Use purchases or reasoned stock adjustments thereafter. The product importer accepts an XLSX worksheet or a simple CSV with headings name, sku, price, barcode, cost, stock, low, category and unit. Supply at least name, sku and price. Format barcodes as text. Import commits one row at a time.
5. Open **Cash Register** with the float before handling cash. Choose **Point of Sale**. Select a product or use a USB scanner configured as a keyboard with Enter suffix. F2 focuses search, F4 focuses customer selection, F6 holds a sale, F8 opens payment, F9 selects credit, F10 opens or confirms payment, and Esc closes a dialog. R/W switches retail and wholesale prices where configured.
6. For split tender, enter actual cash, card and bank amounts. Cash above the balance is change. Select a customer for any unpaid remainder. A manager can approve an over-limit sale under their own account. Review the invoice number after completion. If the server disconnects mid-save, check history first and retry unchanged in the same tab. Do not create a different sale until the result is known.
7. Use **Receive Payments** for old debts. Leave invoices unchecked for oldest first or select the applicable invoices. Cheques stay pending until cleared. Use **Sales Returns** against the original invoice. A return offsets remaining invoice debt before any refund. Mark unsellable goods so they do not re-enter stock. Record damaged goods separately for loss review.
8. Review **Cash Register** and count the drawer before closing. Use **Sales History** to reprint. Install the Windows printer driver, select 58 mm, 80 mm or A4 (210 mm) in Settings and the same paper size in the print dialog. Disable headers and footers, set minimal margins and test at 100%. Choose Save as PDF for a file. Reports use the browser's print dialog, CSV or Excel.
9. Back up before any update. Stop the server, retain the old release and a verified copy of the database, then install dependencies, regenerate the Prisma client, apply migrations, rebuild and restart. Test checkout and compare accounts before reopening.

### Fresh native training environment

Use Node 24.11 or newer in the 24.x line and Windows x64. Open PowerShell in the project folder. Internet is needed for installation. The packaged PostgreSQL 19 beta is for development and tests. For a live deployment use a supported stable PostgreSQL installation, tested backups and a reviewed release.

```powershell
npm.cmd ci
node scripts/portable.mjs
npm.cmd run generate
npm.cmd run migrate
npm.cmd run build
npm.cmd start
```

The portable script creates .data/pg on 127.0.0.1 port 55439, with a random password saved under .data. It creates .env only when absent. Protect .env, .data and backups with Windows file permissions. Never share those folders. For existing PostgreSQL, create an empty dedicated database and user, copy .env.example to .env and set DATABASE_URL instead of running portable.mjs. Set BACKUP_FORMAT=native for portable snapshots. Use a separate test environment for sample data. After registering an owner, run `node --import tsx scripts/seed.ts --sample` once on an empty training database.

## Docker on Windows

Docker uses a **separate database** from the portable installation. Do not switch startup methods and expect the same data. Stop native services first. Download Docker Desktop from [Docker](https://www.docker.com/products/docker-desktop/), enable Linux containers with WSL 2, and start Docker Desktop. Use **setup.bat** in the project folder. It generates .env.docker with random credentials, builds the image and starts PostgreSQL 15 and the application. Setup prints a key for first registration. Use the key at 127.0.0.1 port 3000. Store the key securely. Existing Docker installations use **start-pos.bat** and **stop-pos.bat**. For diagnostics run `docker compose --env-file .env.docker logs --tail 80 pos`. Do not remove the database volume. Re-run setup for a planned rebuild after backing up.

### Another cashier

Keep one server. All terminals connect to it through the shop network. Finish owner setup on the server first. Reserve the PC's private IP in the router. Use a trusted HTTPS reverse proxy on that PC with a certificate trusted by the terminals, forwarding to 127.0.0.1 port 3000. Allow only the private shop subnet in Windows Firewall. Open the proxy's HTTPS address on each cashier computer and log in separately. For isolated LAN testing only you may bind HOST (native) or BIND_IP (.env.docker) to the private IPv4 address and restart or recreate the application. Plain HTTP exposes sessions to anyone able to observe the network. Never forward the POS or PostgreSQL port to the internet. Internet failures leave local billing available. Loss of the local server prevents saving.

## Cloud owner service

1. Provision a dedicated Supabase PostgreSQL database. Run [cloud.sql](backend/cloud.sql) in the SQL editor. Keep shop_private outside public API schemas. Use a dedicated backend database login with usage on that schema and select, insert and update on its two tables. Require TLS and configure certificate verification. Use a direct or session-pooler connection. No Supabase credentials go in the browser or local shop client.
2. Generate a store UUID and random 32-byte hex sync secret once if not using the generated Docker values. Use `node -e "console.log(crypto.randomUUID(),crypto.randomBytes(32).toString('hex'))"` on a private terminal. Set STORE_ID and SYNC_TOKEN identically in the shop environment and .env.cloud. Generate a separate remote password hash and authenticator secret with `node --import tsx scripts/maintenance.ts owner`. Add the base32 secret to a TOTP app with six digits and a 30-second interval. Store the printed OWNER_HASH and OWNER_TOTP in .env.cloud with OWNER_NAME and the cloud DATABASE_URL. Restrict access to these files.
3. On a separate Docker host run `docker compose -f docker-compose.cloud.yml up --build -d`. Place a single HTTPS reverse proxy in front of loopback port 3100. Replace forwarded IP headers at the proxy. Expose only HTTPS. Visit this HTTPS origin and sign in with the owner password and TOTP. Serve only one instance since remote sessions and OTP replay tracking are in memory.
4. On the local server add CLOUD_URL pointing to the HTTPS origin without a trailing slash. Restart native POS or run `docker compose --env-file .env.docker up -d --no-build`. Use **Synchronization** to check the queue. The server sends ordered, versioned business events after local commit and polls every 30 seconds. Temporary errors retry with backoff. A conflict blocks later events. Compare the sequence and local data with the cloud before manual retry. Never delete outbox records. The local read model uses the retained event log.
5. On the owner page check the heartbeat, last event time and pending count. A missing heartbeat, a gap over 90 seconds or a pending backlog flags stale information. Remote data is a read-only projection. User passwords, sessions and account administration logs remain local. The mirror is separate from disaster recovery storage.

## Backup and recovery

Use **Backup and Restore → Backup now** as owner. The automatic job checks every five minutes after registration. BACKUP_HOUR selects a Colombo hour from 0 through 23. KEEP_BACKUPS defaults to 30 files. Keep backups off the main disk. Set USB_DIR to an existing directory on a removable drive. For Docker mount that drive and set the container path. Regularly test recovery on a separate machine.

For optional encrypted uploads set BACKUP_URL to a separate HTTPS storage endpoint accepting authenticated PUT of a filename, BACKUP_TOKEN to its restricted bearer token, and BACKUP_KEY to a random 32-byte hex key. Retain the key separately offline. A .sent marker means the endpoint accepted the upload. Verify objects independently. For encrypted recovery download the .aes file, supply the original BACKUP_KEY, and run `node scripts/decrypt.mjs path-to-file.aes` to verify and decrypt. Do not overwrite existing backup files.

- **Native .shop snapshots** include the local accounts and ledger, excluding sessions. Close all terminals and stop the application. Keep PostgreSQL running. On a replacement machine install the same release and initialize a fresh PostgreSQL instance. Run `node --import tsx scripts/native-restore.ts backups/filename.shop ownername`. Enter the owner password from the backup. It takes a safety snapshot of the current schema when present, creates a new database, verifies the checksum and checks ledger and stock consistency. Preserve the old database. Change only the database name at the end of DATABASE_URL to the printed recovered name. Mark the preloaded migration with `npx prisma migrate resolve --applied 001_shop` on that recovered database only.
- **Docker .dump archives** use pg_dump. Use backup.bat for a manual copy or the owner screen. With the original database available, run restore.bat, provide the filename in backups and authenticate as the current local owner. The script stops POS, takes a safety archive, loads a staging database, checks basic integrity, invalidates sessions, preserves the previous database under a safety name and switches databases. On a replacement server initialize a clean shop and register a temporary owner first. On failure leave POS stopped and inspect the staging and safety databases.
- **Disk failure, corruption or accidental loss**. Preserve the original disk or database when possible. Recover the newest verified off-device copy to a separate machine. Keep CLOUD_URL disabled before starting a recovered server. Check last invoice, balances, stock and drawer against printed records. Reconcile later events with the remote mirror before re-enabling sync. A stale restoration can conflict with an existing cloud sequence. There is no automatic merge. Do not resume billing until reconciled.

## Source map and checks

- frontend/src contains the Vite React client and read-only owner views.
- backend/local contains the PostgreSQL transaction engine, authentication and snapshots.
- backend/server.ts, backend/sync.ts and backend/backup.ts run the local or cloud service, worker and backup jobs.
- packages/business.ts handles scaled integer arithmetic, proportional rounding and projections. Money is stored as NUMERIC minor units. Stock is stored in thousandths. Unit cost keeps four additional decimals of a minor unit. A shared document, item and allocation schema represents sales, purchases, returns and both account ledgers.
- backend/prisma contains the local schema and migration. Prisma Client manages accounts and sessions. Parameterized PostgreSQL transactions handle the ledger. backend/cloud.sql contains the event mirror.
- scripts and tests contain maintenance commands, fixtures, integration and browser tests.

Run `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test`, `npm.cmd run build`, then `npm.cmd run e2e`. The test suite creates and removes randomly named databases using a loopback PostgreSQL admin connection. Set TEST_DATABASE_URL for a separate test cluster. The browser test uses installed Chrome. See TASKS.md for verified behavior and limitations.
