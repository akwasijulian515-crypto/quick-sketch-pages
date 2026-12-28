-- Remove Term 1 live billing records for the dummy-school environment.
-- Verified payments and later-term live bills are preserved.

delete from live_payment_allocations allocation
using live_bills bill
join terms term on term.school_id=bill.school_id and term.id=bill.term_id
where allocation.school_id=bill.school_id
  and allocation.bill_id=bill.id
  and lower(term.name) ~ '(^|[^0-9])1([^0-9]|$)';

delete from live_bill_items item
using live_bills bill
join terms term on term.school_id=bill.school_id and term.id=bill.term_id
where item.school_id=bill.school_id
  and item.bill_id=bill.id
  and lower(term.name) ~ '(^|[^0-9])1([^0-9]|$)';

delete from live_bills bill
using terms term
where term.school_id=bill.school_id
  and term.id=bill.term_id
  and lower(term.name) ~ '(^|[^0-9])1([^0-9]|$)';
