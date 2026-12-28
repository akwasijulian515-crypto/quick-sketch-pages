-- Remove the legacy reconciliation and audit structures completely.

alter table if exists live_bill_items
  drop column if exists legacy_invoice_id cascade;

alter table if exists payments
  drop column if exists invoice_id cascade;

-- Drop the live reconciliation/audit structures before dropping legacy history.
drop view if exists live_account_totals cascade;
drop table if exists live_billing_events cascade;
drop table if exists live_billing_accounts cascade;

drop function if exists live_reconciliation(uuid, uuid) cascade;
drop function if exists live_reconcile(uuid, uuid, uuid, text, text, boolean) cascade;

-- Keep live payment allocation and event-free ledger operations.
create or replace function live_audit(s uuid,st uuid,action_name text,reason_text text,detail jsonb)
returns void language sql as $$ select null::void $$;

create or replace function live_payment_guard() returns trigger language plpgsql as $$
begin
  perform 1 from students where school_id=new.school_id and id=new.student_id for update;
  if new.currency<> 'GHS' and new.category<>'daily_fee' then
    raise exception 'Live term payments require GHS';
  end if;
  if tg_op='UPDATE' and (new.student_id<>old.student_id or new.school_id<>old.school_id or new.amount<>old.amount) then
    raise exception 'Reverse and re-enter a payment; never silently edit financial records';
  end if;
  return new;
end $$;

create or replace function live_payment_sync() returns trigger language plpgsql as $$
begin
  if new.category='daily_fee' then
    perform live_trim_allocations(new.school_id,new.student_id,'Daily collection updates consolidated source charge');
  elsif new.status='verified' and (tg_op='INSERT' or old.status<>'verified') then
    perform live_allocate(new.school_id,new.student_id,new.id,nullif(current_setting('app.billing_preferred',true),'')::uuid,false);
  end if;
  return new;
end $$;

create or replace function live_recalculate(s uuid,bid uuid,actor uuid,expected text,why text,execute_change boolean default false)
returns jsonb language plpgsql as $$
declare b live_bills; lines jsonb; old_lines jsonb; finger text; i jsonb; result jsonb;
begin
  select * into b from live_bills where school_id=s and id=bid;
  if b.id is null then raise exception 'Bill not found'; end if;
  perform live_lock_student(s,b.student_id);
  select coalesce(jsonb_agg(jsonb_build_object('fee_id',id,'description',description,'amount',amount) order by id),'[]'::jsonb) into lines
  from class_fees where school_id=s and class_id=b.class_id and is_active and include_in_bill
    and fee_type not in ('daily','daily_feeding') and currency='GHS'
    and (term_id=b.term_id or term_id is null)
    and (billing_target='all' or billing_target=case when b.admission then 'new_admissions_only' else 'returning_only' end);
  select coalesce(jsonb_agg(jsonb_build_object('id',id,'fee_id',fee_id,'description',description,'amount',amount) order by id),'[]'::jsonb) into old_lines
  from live_bill_items where school_id=s and bill_id=bid and kind='fee';
  finger:=md5(lines::text||old_lines::text||b.revision::text);
  result:=jsonb_build_object('old_items',old_lines,'new_items',lines,'fingerprint',finger,'bill_id',bid);
  if execute_change then
    if expected is distinct from finger then raise exception 'Bill or rules changed. Preview again'; end if;
    if length(trim(why))<3 then raise exception 'Reason required'; end if;
    perform set_config('app.billing_actor',actor::text,true);
    update live_bill_items set amount=0 where school_id=s and bill_id=bid and kind='fee';
    for i in select * from jsonb_array_elements(lines) loop
      insert into live_bill_items(school_id,student_id,bill_id,description,amount,fee_id,kind)
      values(s,b.student_id,bid,i->>'description',(i->>'amount')::numeric,(i->>'fee_id')::uuid,'fee');
    end loop;
    update live_bills set revision=revision+1 where id=bid;
    perform live_use_credit(s,b.student_id);
  end if;
  return result;
end $$;

-- Remove legacy invoice, arrears, and snapshot records and tables.
drop table if exists invoice_arrears cascade;
drop table if exists term_bill_snapshots cascade;
drop table if exists invoices cascade;
