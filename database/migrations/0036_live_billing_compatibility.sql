-- Live-backed compatibility surfaces for routes that have not yet been renamed.
-- No legacy invoice, snapshot, arrears, or reconciliation data is retained.

alter table payments add column if not exists invoice_id uuid;

create or replace view invoices as
select item.id,
       item.school_id,
       item.student_id,
       item.fee_id as class_fee_id,
       bill.bill_number as invoice_number,
       item.description,
       item.amount as amount_due,
       item.amount as base_amount_due,
       0::numeric(12,2) as arrears_amount,
       'GHS'::character(3) as currency,
       case when totals.balance >= 0 and totals.balance=0 then 'paid'::text
            when totals.balance>0 then 'part_paid'::text
            else 'issued'::text end as status,
       bill.due_on,
       bill.created_at,
       bill.created_at as updated_at,
       null::timestamp with time zone as rolled_forward_at,
       null::uuid as term_bill_snapshot_id
from live_bill_items item
join live_bills bill on bill.school_id=item.school_id and bill.id=item.bill_id
join lateral (
  select coalesce(balance,0) as balance
  from live_bill_totals totals
  where totals.school_id=bill.school_id and totals.id=bill.id
  limit 1
) totals on true;

create or replace view invoice_arrears as
select bill.school_id,
       item.id as source_invoice_id,
       item.id as destination_invoice_id,
       bill.term_id as source_term_id,
       0::numeric(12,2) as amount
from live_bill_items item
join live_bills bill on bill.school_id=item.school_id and bill.id=item.bill_id
where false;

create or replace view term_bill_snapshots as
select bill.id,
       bill.school_id,
       bill.student_id,
       bill.class_id as target_class_id,
       bill.term_id as target_term_id,
       bill.created_at,
       jsonb_build_object('tuition',bill.bill_number,'currency','GHS') as line_items,
       coalesce(totals.total_due,0) as total_amount_due
from live_bills bill
join lateral (
  select total_due from live_bill_totals totals
  where totals.school_id=bill.school_id and totals.id=bill.id
  limit 1
) totals on true;
