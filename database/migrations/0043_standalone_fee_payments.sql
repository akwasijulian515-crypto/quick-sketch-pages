alter table payments
  add column fee_id uuid references class_fees(id) on delete set null;

create index payments_school_fee_status_idx
  on payments(school_id, fee_id, status)
  where fee_id is not null;

update payments payment
set fee_id = item.fee_id
from live_bill_items item
where payment.school_id = item.school_id
  and payment.invoice_id = item.id
  and payment.fee_id is null
  and item.fee_id is not null;

grant select, insert, update on payments to klasora_runtime;
