-- Avoid colliding between the PL/pgSQL loop record and invoice table aliases.
create or replace function live_reconcile(
 s uuid,
 st uuid,
 actor uuid,
 expected text,
 why text,
 accept_opening boolean default false
) returns jsonb language plpgsql as $$
declare
 preview jsonb;
 invoice_row record;
 bill_id uuid;
 delta numeric;
 payment_row record;
begin
 perform live_lock_student(s,st);
 if exists(select 1 from live_billing_accounts where school_id=s and student_id=st) then
  raise exception 'Account already reconciled';
 end if;
 preview:=live_reconciliation(s,st);
 if preview->>'fingerprint' is distinct from expected then
  raise exception 'Records changed. Refresh reconciliation preview';
 end if;
 if (preview->>'unresolved')::int>0 or (preview->>'pending')::int>0 or (preview->>'currencies')::int>0 then
  raise exception 'Resolve missing periods, pending payments or unsupported currency first';
 end if;
 delta:=(preview->>'opening_adjustment')::numeric;
 if delta<>0 and not accept_opening then
  raise exception 'Opening adjustment requires explicit approval';
 end if;
 if length(trim(why))<3 then
  raise exception 'Reconciliation reason is required';
 end if;
 perform set_config('app.billing_actor',actor::text,true);
 insert into live_billing_accounts(school_id,student_id,reconciled_by,legacy_fingerprint,accepted_legacy_balance)
 values(s,st,actor,expected,(preview->>'legacy_balance')::numeric);
 for invoice_row in
  select source_invoice.*,
   coalesce(f.term_id,c.term_id,snap.target_term_id) as tid,
   coalesce(f.class_id,snap.target_class_id) as cid
  from invoices source_invoice
  left join class_fees f on f.id=source_invoice.class_fee_id and f.school_id=source_invoice.school_id
  left join classes c on c.id=f.class_id and c.school_id=f.school_id
  left join term_bill_snapshots snap on snap.id=source_invoice.term_bill_snapshot_id and snap.school_id=source_invoice.school_id
  where source_invoice.school_id=s and source_invoice.student_id=st
   and source_invoice.status<>'void' and source_invoice.base_amount_due>0
  order by source_invoice.created_at,source_invoice.id
 loop
  insert into live_bills(school_id,student_id,term_id,class_id,due_on)
  values(s,st,invoice_row.tid,invoice_row.cid,invoice_row.due_on)
  on conflict(school_id,student_id,term_id)
  do update set revision=live_bills.revision
  returning id into bill_id;
  insert into live_bill_items(school_id,student_id,bill_id,description,amount,fee_id,legacy_invoice_id,kind)
  values(s,st,bill_id,invoice_row.description,invoice_row.base_amount_due,invoice_row.class_fee_id,invoice_row.id,'fee');
 end loop;
 if delta<>0 then
  select b.id into bill_id
  from live_bills b
  join terms t on t.id=b.term_id
  where b.school_id=s and b.student_id=st
  order by t.starts_on,b.id
  limit 1;
  if bill_id is null then raise exception 'No confirmed bill period for opening debt'; end if;
  insert into live_bill_items(school_id,student_id,bill_id,description,amount,kind,source_key)
  values(s,st,bill_id,'Audited legacy opening adjustment',delta,'opening','opening:'||st);
 end if;
 if exists(
  select 1
  from live_bills b
  left join live_bill_items item on item.bill_id=b.id
  where b.school_id=s and b.student_id=st
  group by b.id
  having sum(item.amount)<0
 ) then
  raise exception 'Opening adjustment would create a negative bill';
 end if;
 for payment_row in
  select payment.*
  from payments payment
  where payment.school_id=s and payment.student_id=st
   and payment.status='verified' and payment.category<>'daily_fee'
  order by payment.paid_at,payment.id
 loop
  select item.bill_id into bill_id
  from live_bill_items item
  where item.school_id=s and item.legacy_invoice_id=payment_row.invoice_id
  limit 1;
  perform live_allocate(s,st,payment_row.id,bill_id,false);
 end loop;
 perform live_audit(s,st,'reconciled',why,preview);
 if (
  select outstanding
  from live_account_totals
  where school_id=s and student_id=st
 ) is distinct from (preview->>'legacy_balance')::numeric then
  raise exception 'Reconciliation does not match the accepted balance';
 end if;
 return preview;
end $$;
