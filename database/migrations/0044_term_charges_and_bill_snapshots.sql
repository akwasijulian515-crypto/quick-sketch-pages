-- UNAPPLIED: immutable actual charges and separate replaceable advance-bill snapshots.
-- No historical rows are rewritten/backfilled. Apply only after test review/approval.
alter table live_bill_items add column charge_term_id uuid;
alter table live_bill_items add constraint charge_term_school_fk
  foreign key(school_id,charge_term_id) references terms(school_id,id);
create unique index term_charge_once on live_bill_items(school_id,student_id,fee_id,charge_term_id)
  where kind='fee';

create function term_charge_immutable() returns trigger language plpgsql as $$
declare t uuid; begin
 if tg_op='DELETE' then raise exception 'Recorded charges cannot be deleted'; end if;
 if tg_op='UPDATE' then
   if (new.school_id,new.student_id,new.bill_id,new.fee_id,new.amount,new.description,new.kind,new.daily_date,new.charge_term_id)
     is distinct from (old.school_id,old.student_id,old.bill_id,old.fee_id,old.amount,old.description,old.kind,old.daily_date,old.charge_term_id) then
     raise exception 'Recorded charges are immutable; use a separate audited adjustment';
   end if;
   return new;
 end if;
 select term_id into t from live_bills where school_id=new.school_id and id=new.bill_id and student_id=new.student_id;
 if t is null then raise exception 'Charge student does not match its term account'; end if;
 new.charge_term_id:=t;
 perform live_lock_student(new.school_id,new.student_id);
 if new.kind='fee' and new.fee_id is not null and exists(
   select 1 from live_bill_items i join live_bills b on b.school_id=i.school_id and b.id=i.bill_id
   where i.school_id=new.school_id and i.student_id=new.student_id and i.fee_id=new.fee_id and b.term_id=t
 ) then return null; end if;
 return new;
end $$;
create trigger term_charge_immutable before insert or update or delete on live_bill_items
 for each row execute function term_charge_immutable();
create function term_account_immutable() returns trigger language plpgsql as $$ begin
 if (new.school_id,new.student_id,new.term_id,new.class_id) is distinct from
    (old.school_id,old.student_id,old.term_id,old.class_id) then
   raise exception 'Recorded term account identity cannot change'; end if;
 return new;
end $$;
create trigger term_account_immutable before update on live_bills for each row execute function term_account_immutable();

-- Applicability is used for NEW charges/completeness only, NEVER for past balances.
create function term_applicable_fees(s uuid,t uuid,only_student uuid default null)
returns table(student_id uuid,student_name text,class_id uuid,fee_id uuid,description text,amount numeric,currency text)
language sql stable as $$
 select st.id,st.first_name||' '||st.last_name,c.id,f.id,f.description,f.amount,f.currency::text
 from students st join terms tr on tr.school_id=st.school_id and tr.id=t
 join lateral (
   select e.class_id from class_enrollments e join classes ec on ec.school_id=e.school_id and ec.id=e.class_id
   where e.school_id=st.school_id and e.student_id=st.id and ec.academic_year_id=tr.academic_year_id
     and e.starts_on<=least(current_date,tr.ends_on) and (e.ends_on is null or e.ends_on>=tr.starts_on)
   order by e.starts_on desc,e.id limit 1
 ) en on true
 join classes c on c.school_id=st.school_id and c.id=en.class_id
 join class_fees f on f.school_id=c.school_id and f.class_id=c.id and f.academic_year_id=tr.academic_year_id
 where st.school_id=s and s=current_school_id() and st.active and tr.starts_on<=current_date
   and (only_student is null or st.id=only_student) and f.is_active
   and f.fee_type not in ('daily','daily_feeding') and (f.term_id is null or f.term_id=t)
   and (f.billing_target='all' or f.billing_target=case when st.joined_on between tr.starts_on and tr.ends_on
     then 'new_admissions_only' else 'returning_only' end)
$$;
create function term_missing_charges(s uuid,t uuid,only_student uuid default null)
returns table(student_id uuid,student_name text,fee_id uuid,description text,class_id uuid)
language sql stable as $$
 select f.student_id,f.student_name,f.fee_id,f.description,f.class_id from term_applicable_fees(s,t,only_student) f
 where not exists(select 1 from live_bill_items i join live_bills b on b.school_id=i.school_id and b.id=i.bill_id
   where i.school_id=s and i.student_id=f.student_id and i.fee_id=f.fee_id and b.term_id=t)
$$;
create function term_ensure_charge(s uuid,st uuid,t uuid,fid uuid) returns uuid language plpgsql as $$
declare existing uuid; f record; bid uuid; begin
 perform live_lock_student(s,st);
 select i.id into existing from live_bill_items i join live_bills b on b.school_id=i.school_id and b.id=i.bill_id
 where i.school_id=s and i.student_id=st and i.fee_id=fid and b.term_id=t order by i.id limit 1;
 if existing is not null then return existing; end if;
 select * into f from term_applicable_fees(s,t,st) where fee_id=fid;
 if f.fee_id is null then raise exception 'No applicable started-term fee for learner'; end if;
 if f.currency<>'GHS' then raise exception 'Term charges require GHS'; end if;
 insert into live_bills(school_id,student_id,term_id,class_id) values(s,st,t,f.class_id)
 on conflict(school_id,student_id,term_id) do nothing;
 select id into bid from live_bills where school_id=s and student_id=st and term_id=t;
 insert into live_bill_items(school_id,student_id,bill_id,description,amount,fee_id,kind,source_key)
 values(s,st,bid,f.description,f.amount,fid,'fee',st||':'||t||':'||fid) returning id into existing;
 return existing;
end $$;
create function term_start_charges(s uuid,t uuid,only_student uuid default null) returns integer language plpgsql as $$
declare f record; n integer:=0; begin
 if s is distinct from current_school_id() then raise exception 'School access denied'; end if;
 if not exists(select 1 from terms where school_id=s and id=t and starts_on<=current_date) then
   raise exception 'Term has not started or does not belong to school'; end if;
 for f in select * from term_missing_charges(s,t,only_student) order by student_id,fee_id loop
   perform term_ensure_charge(s,f.student_id,t,f.fee_id); n:=n+1;
 end loop;
 return n;
end $$;

-- All actual term debt: no joins to current fee amounts, active flags or enrollment.
-- Daily money is a separate stream; net recorded daily charges only if school consolidates it.
create view student_live_balances with (security_invoker=true) as
 select st.school_id,st.id as student_id,'GHS'::text as currency,
   coalesce(c.charges,0)::numeric(12,2) as recorded_charges,
   coalesce(p.paid,0)::numeric(12,2) as verified_paid,
   coalesce(p.pending,0)::numeric(12,2) as pending_amount,
   coalesce(d.daily_balance,0)::numeric(12,2) as daily_arrears,
   (coalesce(c.charges,0)-coalesce(p.paid,0)+case when w.daily_fee_arrears_mode='consolidated'
     then coalesce(d.daily_balance,0) else 0 end)::numeric(12,2) as balance
 from students st
 left join school_workflow_settings w on w.school_id=st.school_id
 left join lateral(select sum(i.amount) as charges from live_bill_items i
   where i.school_id=st.school_id and i.student_id=st.id and i.kind<>'daily') c on true
 left join lateral(select sum(amount) filter(where status='verified') as paid,
   sum(amount) filter(where status in ('pending','initiated')) as pending from payments
   where school_id=st.school_id and student_id=st.id and category<>'daily_fee') p on true
 left join lateral(select greatest(coalesce((select sum(amount) from live_bill_items
   where school_id=st.school_id and student_id=st.id and kind='daily'),0)-coalesce((select sum(amount) from payments
   where school_id=st.school_id and student_id=st.id and category='daily_fee' and status='verified'),0),0) as daily_balance) d on true;
grant select on student_live_balances to klasora_runtime;

-- Every non-daily payment uses the identical student/fee/term charge rule, regardless of pending/verified.
create or replace function live_payment_guard() returns trigger language plpgsql as $$
declare t uuid; fid uuid; begin
 perform live_lock_student(new.school_id,new.student_id);
 if tg_op='UPDATE' and (new.student_id,new.school_id,new.amount,new.currency,new.fee_id,new.invoice_id)
   is distinct from (old.student_id,old.school_id,old.amount,old.currency,old.fee_id,old.invoice_id) then
   raise exception 'Reverse and re-enter a payment; never silently edit financial records'; end if;
 if new.category<>'daily_fee' then
   if new.currency<>'GHS' then raise exception 'Term payments require GHS'; end if;
   if tg_op='INSERT' then
     fid:=new.fee_id;
     if new.invoice_id is not null then
       select b.term_id,i.fee_id into t,fid from live_bill_items i join live_bills b on b.school_id=i.school_id and b.id=i.bill_id
       where i.school_id=new.school_id and i.student_id=new.student_id and i.id=new.invoice_id;
       if t is null then raise exception 'Invalid learner charge'; end if;
     else
       select id into t from terms where school_id=new.school_id and is_active and starts_on<=current_date;
     end if;
     if fid is not null then
       if t is null then raise exception 'Start/select the current term before recording its fee payment'; end if;
       new.invoice_id:=term_ensure_charge(new.school_id,new.student_id,t,fid); new.fee_id:=fid;
     end if;
   end if;
 end if;
 return new;
end $$;
-- Allocations remain receipt detail only; shared balance never subtracts them a second time.

create table term_bill_snapshots_v2 (
 id uuid primary key default gen_random_uuid(),school_id uuid not null references schools(id),student_id uuid not null,
 source_term_id uuid not null,target_term_id uuid not null,target_class_id uuid not null,
 bill_number text not null default ('TB-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,16))),
 generated_at timestamptz not null default now(),generated_by_user_id uuid not null references users(id),
 contents jsonb not null,total_amount_due numeric(12,2) not null,remaining_credit numeric(12,2) not null default 0,
 unique(school_id,student_id,target_term_id),unique(school_id,id),
 foreign key(school_id,student_id) references students(school_id,id),
 foreign key(school_id,source_term_id) references terms(school_id,id),
 foreign key(school_id,target_term_id) references terms(school_id,id),
 foreign key(school_id,target_class_id) references classes(school_id,id)
);
create index term_snapshot_source_idx on term_bill_snapshots_v2(school_id,source_term_id);
create index term_snapshot_class_idx on term_bill_snapshots_v2(school_id,target_term_id,target_class_id);
create index term_snapshot_actor_idx on term_bill_snapshots_v2(generated_by_user_id);
grant select,insert,update on term_bill_snapshots_v2 to klasora_runtime;
alter table term_bill_snapshots_v2 enable row level security;
alter table term_bill_snapshots_v2 force row level security;
create policy tenant_isolation on term_bill_snapshots_v2 using(school_id=current_school_id()) with check(school_id=current_school_id());

-- Pure preview: JSON lines are saved verbatim, never serve as live debt.
create function term_snapshot_preview(s uuid,source uuid,target uuid,only_student uuid default null,only_class uuid default null)
returns jsonb language plpgsql stable as $$
declare src terms; dst terms; expected uuid; result jsonb; begin
 if s is distinct from current_school_id() then raise exception 'School access denied'; end if;
 select * into src from terms where school_id=s and id=source;
 select * into dst from terms where school_id=s and id=target;
 select id into expected from terms where school_id=s and starts_on>src.starts_on order by starts_on,id limit 1;
 if src.id is null or not src.is_active or dst.id is null or expected is distinct from target then
   raise exception 'Select the current term and its next academic period'; end if;
 with roster as (
   select st.*,c.id as current_class_id,c.name as current_class_name,
     case when src.academic_year_id=dst.academic_year_id then c.id else pd.target_class_id end as next_class_id
   from students st join lateral (
     select e.class_id from class_enrollments e join classes ec on ec.school_id=e.school_id and ec.id=e.class_id
     where e.school_id=s and e.student_id=st.id and ec.academic_year_id=src.academic_year_id
       and e.starts_on<=least(current_date,src.ends_on) and (e.ends_on is null or e.ends_on>=src.starts_on)
     order by e.starts_on desc,e.id limit 1
   ) en on true join classes c on c.school_id=s and c.id=en.class_id
   left join promotion_decisions pd on pd.school_id=s and pd.student_id=st.id and pd.term_id=source
     and pd.status='approved' and pd.decision in ('promote','repeat')
   where st.school_id=s and st.active and (only_student is null or st.id=only_student)
     and (only_class is null or c.id=only_class)
 ), previews as (
   select r.id,r.first_name||' '||r.last_name as student_name,r.admission_number,r.next_class_id,
     nc.name as target_class,lb.balance,lb.pending_amount,
     case when nc.id is null or nc.academic_year_id<>dst.academic_year_id then 'Approved target class required'
       when coalesce(f.bad_currency,false) then 'Only GHS fee rules are supported' else null end as blocker,
     coalesce(f.items,'[]'::jsonb)||jsonb_build_array(jsonb_build_object(
       'kind',case when lb.balance<0 then 'credit' else 'arrears' end,
       'description',case when lb.balance<0 then 'Credit brought forward' else 'Arrears brought forward' end,
       'amount',lb.balance)) as items,
     greatest(coalesce(f.total,0)+lb.balance,0) as total_amount_due,
     greatest(-(coalesce(f.total,0)+lb.balance),0) as remaining_credit,
     coalesce((select jsonb_agg(to_jsonb(m) order by m.fee_id) from term_missing_charges(s,source,r.id) m),'[]'::jsonb) as missing_charges
   from roster r left join classes nc on nc.school_id=s and nc.id=r.next_class_id
   join student_live_balances lb on lb.school_id=s and lb.student_id=r.id
   left join lateral(select jsonb_agg(jsonb_build_object('kind','fee','fee_id',f.id,'description',f.description,'amount',f.amount) order by f.id) as items,
     sum(f.amount) as total,bool_or(f.currency<>'GHS') as bad_currency
     from class_fees f where f.school_id=s and f.class_id=r.next_class_id and f.academic_year_id=dst.academic_year_id
       and f.is_active and f.include_in_bill and f.fee_type not in ('daily','daily_feeding')
       and (f.term_id is null or f.term_id=target) and f.billing_target in ('all','returning_only')) f on true
 ) select coalesce(jsonb_agg(to_jsonb(p) order by p.id),'[]'::jsonb) into result from previews p;
 return jsonb_build_object('students',result,'fingerprint',md5(result::text),'source_term_id',source,'target_term_id',target);
end $$;
create function term_snapshot_generate(s uuid,source uuid,target uuid,actor uuid,expected text,ack_pending boolean,
 only_student uuid default null,only_class uuid default null) returns jsonb language plpgsql as $$
declare preview jsonb; r jsonb; sid uuid; begin
 -- Locks serialize against term charging and payment posting. Any blocker aborts entire scope.
 for sid in select id from students where school_id=s and active order by id loop perform live_lock_student(s,sid); end loop;
 preview:=term_snapshot_preview(s,source,target,only_student,only_class);
 if preview->>'fingerprint' is distinct from expected then raise exception 'Records changed; preview again'; end if;
 if jsonb_array_length(preview->'students')=0 then raise exception 'No eligible learners'; end if;
 for r in select * from jsonb_array_elements(preview->'students') loop
   if jsonb_array_length(r->'missing_charges')>0 then raise exception 'MISSING_TERM_CHARGES: run term-start charging'; end if;
   if r->>'blocker' is not null then raise exception '%',r->>'blocker'; end if;
   if (r->>'pending_amount')::numeric>0 and not ack_pending then raise exception 'PENDING_PAYMENTS: acknowledge warning first'; end if;
 end loop;
 for r in select * from jsonb_array_elements(preview->'students') loop
   insert into term_bill_snapshots_v2(school_id,student_id,source_term_id,target_term_id,target_class_id,generated_by_user_id,contents,total_amount_due,remaining_credit)
   values(s,(r->>'id')::uuid,source,target,(r->>'next_class_id')::uuid,actor,r,(r->>'total_amount_due')::numeric,(r->>'remaining_credit')::numeric)
   on conflict(school_id,student_id,target_term_id) do update set contents=excluded.contents,
     total_amount_due=excluded.total_amount_due,remaining_credit=excluded.remaining_credit,
     target_class_id=excluded.target_class_id,source_term_id=excluded.source_term_id,generated_at=now(),generated_by_user_id=actor;
 end loop;
 return preview;
end $$;
-- SQL entry points are tenant checked; HTTP authorization restricts mutations to Admin/Finance.
do $$ declare f record; begin for f in select oid::regprocedure as name from pg_proc
 where pronamespace='public'::regnamespace and proname like 'term_%' loop
 execute format('revoke execute on function %s from public',f.name);
 execute format('grant execute on function %s to klasora_runtime',f.name);
end loop; end $$;
