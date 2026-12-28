-- Retire legacy invoice creation now that live term bills are authoritative.
drop trigger if exists live_invoice_cutover_guard on invoices;
drop function if exists live_invoice_guard();

-- Legacy financial tables remain in place for read-only history and audit.
revoke insert, update, delete, truncate on invoices, invoice_arrears, term_bill_snapshots from klasora_runtime;
