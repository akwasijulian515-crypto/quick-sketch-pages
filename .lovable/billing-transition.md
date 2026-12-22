# Safe billing transition

## Retired in this first phase

- Removed legacy term/admission preview and generation calculations from the shared API.
- Removed the unused automatic frozen-arrears carry-forward helper.
- Kept all four old generation/preview URLs registered behind existing school-admin/finance authorization; they return 410 LEGACY_BILLING_RETIRED without executing billing SQL.
- Replaced the term billing controls with a historical archive. Its GET endpoint uses the existing tenant transaction and returns at most 100 snapshots, clearly labelled historical rather than current debt.
- Parent and class terminal-report responses no longer attach frozen snapshot bills. Academic report content and fee-clearance checks remain unchanged.
- No migration, database reset, financial-row deletion, payment edit, or change to daily-fee collection was performed.

## Preserved dependencies

Keep database/migrations/0001–0030 unchanged. invoices, payments, invoice_arrears, term_bill_snapshots and their foreign keys remain necessary for historical financial records. Existing receipt downloads, payment verification, daily registers, fee structures, and financial statements keep their existing behavior.

Read-only pre-change counts on the connected database: 30 term snapshots, 68 invoices, 97 payments, 1 invoice-arrears link. These are counts only, not a financial reconciliation or backup.

## Retirement verification completed

- Re-ran `bun test src/lib/billing-retirement.test.ts`: 22 tests passed, including role verification, cross-tenant denial, read-only archive access, and all four retired aliases refusing billing execution.
- Ran `oj typecheck -b --noEmit`: passed. No platform build-log entry was available during this verification turn.
- Checked `/term-billing` in Chromium at 390, 768, and 1280px widths using intercepted API/auth responses and explicitly fictional records. Historical amount presentation, absence of generation controls, refresh, empty state, error state, recovery, and no horizontal overflow all passed; no page errors were recorded.
- Re-read the connected Neon database counts using SELECT only: 30 term snapshots, 68 invoices, 97 payments, and 1 invoice-arrears link, matching the pre-change counts. Counts do not verify individual balances or replace a financial reconciliation.
- The browser checks exercised the running UI with fixtures, not a real signed-in school account. Live account sign-in and payment recording were not exercised. No database writes or migrations were made during verification.
- The replacement live billing system remains a separate implementation phase; retirement completion does not enable new bill generation.

## Replacement design and cutover gate

Implement live billing in a subsequent phase using existing students, classes, academic periods, fee rules, payment verification, and tenant authorization. Do not build a second unrelated payment system.

1. Use one bill header per student and target term, with copied fee line items and reasoned adjustments. Reuse or adapt existing fee rules and payments rather than duplicating them blindly.
2. Add tenant-and-student-safe payment allocations, audited revisions/reversals, and live calculation views/functions. Monetary calculations use integer pesewas or exact decimal arithmetic.
3. Calculate arrears from earlier bills' own remaining charges, never their totals including previously carried arrears; otherwise the same debt is counted repeatedly. Show one combined payable total to parents and cashiers and an explicit allocation split on receipts.
4. Use credit once: convert available excess into a credit allocation against the next bill when it is created. Do not subtract the same credit from every future bill. Preserve enough allocation history to explain corrections.
5. Reversals undo the reversed payment's allocations, not silently reallocate other valid payments unless an audited reallocation is requested. The Ama example expects reversing the 180 payment to reopen that old bill even after the later 1,000 payment. Define and test how remaining later credit is treated before cutover.
6. Issue upcoming bills in advance; Term 3 to next-year Term 1 uses the promoted class. Block generation when the promotion/target period is unresolved rather than silently using the current class.
7. Preserve admin-selected daily-arrears handling and fee-rule eligibility/bill-inclusion choices for new and returning learners. A consolidated daily charge must have a unique source link so it cannot be charged twice.
8. Audit actual legacy invoices and the existing arrears link before importing charges. Identify base charges versus already-carried debt, preserve payment and receipt references, and compare every student's before/after balance. Do not sum old invoice totals blindly.
9. Show generation/recalculation previews and reasons for per-student edits. Reuse the payment page's focused four-tab layout. Reconnect parent/report bill delivery only after the live calculation path is verified.
10. Run the complete Ama example, credit-consumption, duplicate generation, audited override/reversal, promotion rollover, daily-fee handling, concurrent payment, and cross-school isolation tests before enabling the replacement. Preserve all financial-history records until the reconciliation is accepted.

## Handover rule

If an agent approaches its context or usage limit, stop and provide a complete handover: changed files and commit, database/migration state, checks actually run, any failures, unfinished work, and the exact next safe step. Never claim a migration, reconciliation, or live payment flow was verified without exercising it.