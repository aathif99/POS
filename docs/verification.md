# Verification on 13 December 2026

Environment used Windows, Node 24.14.1, Prisma 7.10.1, portable loopback PostgreSQL from embedded-postgres 19.0.0-beta.20 and installed Google Chrome. Tests create isolated temporary databases and do not seed the main database.

| Check | Observed result |
| --- | --- |
| Prisma generate and migrate deploy | Client generated and 001_shop applied |
| npm run typecheck | Passed |
| npm run lint | Passed |
| npm test | 9 tests in 5 files passed |
| npm run build | Passed with two large JavaScript chunks |
| npm run e2e | 1 Chrome journey passed |
| Local HTTP status after restart | Server responding, first registration available |

## Accounting

The [ledger test](../tests/ledger.test.ts) created four units of inventory, sold two on full credit for Rs. 10,000 and one for Rs. 5,000 with Rs. 2,000 paid. Receivables reached Rs. 13,000. A collection of Rs. 8,000 left Rs. 5,000. Outstanding invoice amounts were Rs. 2,000 and Rs. 3,000, both partial. Sales stayed Rs. 15,000. Total cash received was Rs. 10,000. One unit remained. Reusing the collection key caused no additional entry. Of two simultaneous sales for that last unit, only one succeeded.

The suite also exercised supplier opening balances, weighted inventory cost, partial purchases, purchase returns, supplier payments, split tender, sales returns, cheque clearing and reversal, expense and shift reconciliation, and a separate profit example.

## Connectivity

The [restart test](../tests/restart.test.ts) sent an online cash sale, stopped the loopback receiver, posted ten cash sales, five credit sales, three collections, a purchase and an expense. It recreated the Express application and PostgreSQL client, read twenty pending changes, restarted the receiver and explicitly invoked the worker. Local and cloud records matched. The [interruption test](../tests/ledger.test.ts) returned an HTTP 503 part-way through a backlog, simulated an acknowledgement lost after storage, and retried without duplicate cloud records.

The tests do not reboot Windows, restart the physical database server, sever the real internet connection, wait through every automatic retry interval, or access Supabase. Authentication checks used Supertest, including owner TOTP, rejection of code replay, no cloud write route for owners, and cashier data redaction. Native backup testing exercised the snapshot and restore functions, not the interactive recovery scripts.

## Browser

The [Chrome test](../tests/shop.spec.ts) registered an owner, created a product, opened the drawer, entered a keyboard barcode and completed a cash sale. It created a customer, made a credit sale, recorded a collection and verified the balance. It checked owner navigation and browser errors. This is not full page, hardware, mobile, printing or cross-browser coverage.
