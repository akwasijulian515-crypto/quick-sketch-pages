# Roadmap

- [ ] Implement live term bills, copied fee items, stable payment allocations, audited corrections, and reconciliation gates without deleting financial history.
- [x] Connect a role-protected, read-only live-balance view, clearly separated from preserved historical snapshots (requires migration 0031 to be applied).
- [ ] Connect generation/recalculation previews, payment desk, live statements, and parent bills.
- [x] Hide historical bill snapshots from the term-billing workspace and add individual/bulk live-term PDF printing.
- [x] Generate the full closed-term cohort in one atomic next-term batch without duplicating existing bills.
- [x] Add a school-admin-only, read-only ZIP archive of tenant data with a manifest and row counts.
- [x] Add a Super Admin all-school reconciliation preview and single atomic approval, leaving blocked accounts unchanged.
- [ ] Apply migrations 0032 and 0033, then reconcile eligible accounts through the reviewed Super Admin flow and verify balances, reversals, concurrency, tenant isolation, and mobile/desktop screens.

- [x] Safely retire legacy term/admission bill generation, preserve historical records, and remove frozen bill attachments from reports.
- [x] Verify retirement guards (27 passing tests), historical archive presentation (390/768/1280px fixture checks), and unchanged financial-record counts.

- [ ] Reorganise Payments into Record, Validation, Receipts, and Fee Rules; verify mobile and desktop flows without changing payment behaviour.

- [ ] Build three tenant-branded terminal-report layouts, admin design picker, live report previews, and matching PDFs (frontend only).
- [ ] Verify all layouts on phone, tablet, desktop, and dark mode; provide Codex persistence handover.

- [x] Add a glossy fictional terminal report to the homepage; checked mobile, tablet, desktop, dark mode, and no horizontal overflow.

- [x] Enrich the public homepage with school imagery, community and branding sections, and common questions; verified images, FAQ, registration link, and no horizontal overflow at phone, tablet, desktop widths.

- [x] Refine admin, teaching team, teaching assignments, and school accounts for mobile (UI only; sample-data layout checks at phone, tablet, desktop)

- [x] Build the shared school workspace and navigation
- [x] Build the polished dashboard homepage
- [x] Add lightweight shells for Students, Payments, Attendance, Grades, Teachers, Subjects, Classes, and Coupons
- [x] Verify desktop and mobile layouts
- [x] Add /login sign-in page with role picker (front-end only)
- [x] Teacher role: portal at /teacher (own header, sign-out, register/grades/coupons tabs)
- [ ] Student role login + portal
- [ ] Parent role login + portal
- [ ] Finance role login + portal
- [ ] Admin role login + portal
- [x] Glossy UI + phone tables shown as cards (no sideways scroll)
