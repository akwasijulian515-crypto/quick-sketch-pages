-- Additive cutover: original invoices, snapshots and receipts are never rewritten.
create table live_bills (
 id uuid primary key default gen_random_uuid(), school_id uuid not null references schools(id),
 student_id uuid not null, term_id uuid not null, class_id uuid not null,
 bill_number text not null default ('LB-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,16))),
 due_on date, admission boolean not null default false, revision integer not null default 1,
 created_at timestamptz not null default now(),
 unique(school_id,id), unique(school_id,student_id,term_id), unique(school_id,bill_number),
 foreign key(school_id,student_id) references students(school_id,id),
 foreign key(school_id,term_id) references terms(school_id,id),
 foreign key(school_id,class_id) references classes(school_id,id)
);
create table live_bill_items (
 id uuid primary key default gen_random_uuid(), school_id uuid not null references schools(id),
 bill_id uuid not null, student_id uuid not null, description text not null,
 amount numeric(12,2) not null, fee_id uuid, legacy_invoice_id uuid,
 source_key text, daily_date date, kind text not null check(kind in ('fee','opening','adjustment','daily')),
 foreign key(school_id,bill_id) references live_bills(school_id,id),
 foreign key(school_id,student_id) references students(school_id,id),
 foreign key(school_id,fee_id) references class_fees(school_id,id),
 foreign key(school_id,legacy_invoice_id) references invoices(school_id,id),
 unique(school_id,legacy_invoice_id), unique(school_id,source_key)
);
alter table payments add constraint payments_school_id_id_unique unique(school_id,id);
create table live_payment_allocations (
 id uuid primary key default gen_random_uuid(), school_id uuid not null references schools(id),
 student_id uuid not null, payment_id uuid not null, bill_id uuid not null,
 amount numeric(12,2) not null check(amount>=0), credit_applied boolean not null default false,
 created_at timestamptz not null default now(),
 foreign key(school_id,student_id) references students(school_id,id),
 foreign key(school_id,payment_id) references payments(school_id,id),
 foreign key(school_id,bill_id) references live_bills(school_id,id), unique(payment_id,bill_id)
);
create table live_billing_accounts (
 school_id uuid not null references schools(id), student_id uuid not null,
 reconciled_at timestamptz not null default now(), reconciled_by uuid not null references users(id),
 legacy_fingerprint text not null, accepted_legacy_balance numeric(12,2) not null,
 primary key(school_id,student_id), foreign key(school_id,student_id) references students(school_id,id)
);
create table live_billing_events (
 id uuid primary key default gen_random_uuid(), school_id uuid not null references schools(id),
 student_id uuid not null, actor_id uuid references users(id), action text not null,
 reason text not null check(length(trim(reason))>=3), details jsonb not null,
 occurred_at timestamptz not null default now(),
 foreign key(school_id,student_id) references students(school_id,id)
);
create index live_bills_term_class_idx on live_bills(school_id,term_id,class_id);
create index live_bills_student_idx on live_bills(school_id,student_id);
create index live_bill_items_bill_idx on live_bill_items(school_id,bill_id);
create index live_bill_items_student_idx on live_bill_items(school_id,student_id);
create index live_bill_items_fee_idx on live_bill_items(school_id,fee_id);
create index live_payment_allocations_bill_idx on live_payment_allocations(school_id,bill_id);
create index live_payment_allocations_student_idx on live_payment_allocations(school_id,student_id);
create index live_billing_events_student_idx on live_billing_events(school_id,student_id,occurred_at);
grant select,insert,update on live_bills,live_bill_items,live_payment_allocations,live_billing_accounts to klasora_runtime;
grant select,insert on live_billing_events to klasora_runtime;
revoke delete,truncate on live_bills,live_bill_items,live_payment_allocations,live_billing_accounts,live_billing_events from klasora_runtime;
revoke update on live_billing_events from klasora_runtime;
do $$ declare n text; begin
 foreach n in array array['live_bills','live_bill_items','live_payment_allocations','live_billing_accounts','live_billing_events'] loop
 execute format('alter table %I enable row level security',n);
 execute format('alter table %I force row level security',n);
 execute format('create policy tenant_isolation on %I using(school_id=current_school_id()) with check(school_id=current_school_id())',n);
 end loop;
end $$;

-- Daily collections remain their own cash stream. A later daily payment reduces its
-- consolidated source charge rather than being counted again as a term payment.
create view live_bill_charges with (security_invoker=true) as
 select b.id as bill_id,b.school_id,b.student_id,
 greatest(coalesce(sum(case when i.kind='daily' then greatest(i.amount-coalesce((
 select sum(p.amount) from payments p where p.school_id=i.school_id and p.student_id=i.student_id
 and p.daily_fee_date=i.daily_date and p.category='daily_fee' and p.status='verified'),0),0)
 else i.amount end),0),0)::numeric(12,2) as tuition
 from live_bills b left join live_bill_items i on i.bill_id=b.id and i.school_id=b.school_id
 group by b.id;
create view live_bill_balances with (security_invoker=true) as
 select b.*,t.name as term_name,t.starts_on,y.name as academic_year_name,c.name as class_name,
 ch.tuition,coalesce(a.paid,0)::numeric(12,2) as paid,
 coalesce(a.credit,0)::numeric(12,2) as credit,
 greatest(ch.tuition-coalesce(a.paid,0),0)::numeric(12,2) as own_balance
 from live_bills b join live_bill_charges ch on ch.bill_id=b.id
 join terms t on t.school_id=b.school_id and t.id=b.term_id
 join academic_years y on y.id=t.academic_year_id and y.school_id=t.school_id
 join classes c on c.id=b.class_id and c.school_id=b.school_id
 left join lateral (select sum(a.amount) as paid,sum(a.amount) filter(where a.credit_applied) as credit
 from live_payment_allocations a join payments p on p.id=a.payment_id and p.school_id=a.school_id
 where a.bill_id=b.id and a.school_id=b.school_id and p.status='verified') a on true;
create view live_bill_totals with (security_invoker=true) as
 select b.*,coalesce(old.arrears,0)::numeric(12,2) as arrears,
 greatest(b.tuition+coalesce(old.arrears,0)-b.credit,0)::numeric(12,2) as total_due,
 (b.paid-b.credit)::numeric(12,2) as amount_paid,
 (b.own_balance+coalesce(old.arrears,0))::numeric(12,2) as balance
 from live_bill_balances b left join lateral(select sum(o.own_balance) as arrears
 from live_bill_balances o where o.school_id=b.school_id and o.student_id=b.student_id
 and o.starts_on<b.starts_on) old on true;
create view live_account_totals with (security_invoker=true) as
 select ac.school_id,ac.student_id,coalesce(ch.charged,0)::numeric(12,2) as charged,
 coalesce(paid.total,0)::numeric(12,2) as paid,
 greatest(coalesce(paid.total,0)-coalesce(alloc.total,0),0)::numeric(12,2) as available_credit,
 greatest(coalesce(ch.charged,0)-coalesce(alloc.total,0),0)::numeric(12,2) as outstanding
 from live_billing_accounts ac
 left join lateral(select sum(tuition) as charged from live_bill_charges b where b.school_id=ac.school_id and b.student_id=ac.student_id) ch on true
 left join lateral(select sum(amount) as total from payments p where p.school_id=ac.school_id and p.student_id=ac.student_id and p.status='verified' and p.category<>'daily_fee') paid on true
 left join lateral(select sum(a.amount) as total from live_payment_allocations a join payments p on p.id=a.payment_id and p.school_id=a.school_id where a.school_id=ac.school_id and a.student_id=ac.student_id and p.status='verified') alloc on true;
grant select on live_bill_charges,live_bill_balances,live_bill_totals,live_account_totals to klasora_runtime;

create function live_lock_student(s uuid,st uuid) returns void language plpgsql as $$
begin
 if s is distinct from current_school_id() then raise exception 'School access denied'; end if;
 perform 1 from students where school_id=s and id=st for update;
 if not found then raise exception 'Learner not found'; end if;
end $$;
create function live_audit(s uuid,st uuid,action_name text,reason_text text,detail jsonb) returns void language sql as $$
 insert into live_billing_events(school_id,student_id,actor_id,action,reason,details)
 values(s,st,nullif(current_setting('app.billing_actor',true),'')::uuid,action_name,reason_text,detail)
$$;
-- Release only allocations above a revised charge; preserve all unaffected splits.
create function live_trim_allocations(s uuid,st uuid,why text) returns void language plpgsql as $$
declare b record;a record; excess numeric; take numeric;
begin
 for b in select * from live_bill_balances where school_id=s and student_id=st and paid>tuition loop
 excess:=b.paid-b.tuition;
 for a in select a.* from live_payment_allocations a join payments p on p.id=a.payment_id and p.school_id=a.school_id
 where a.school_id=s and a.bill_id=b.id and p.status='verified' order by a.created_at desc,a.id desc loop
 take:=least(excess,a.amount); if take>0 then
 update live_payment_allocations set amount=amount-take where id=a.id;
 perform live_audit(s,st,'allocation_released',why,jsonb_build_object('payment_id',a.payment_id,'bill_id',b.id,'amount',take));
 excess:=excess-take; end if; exit when excess<=0;
 end loop;
 end loop;
end $$;
create function live_allocate(s uuid,st uuid,pid uuid,preferred uuid default null,use_credit boolean default false) returns void language plpgsql as $$
declare p record;b record;available numeric;take numeric;
begin
 perform live_lock_student(s,st);
 select * into p from payments where school_id=s and student_id=st and id=pid and status='verified' and category<>'daily_fee';
 if not found then return; end if;
 if preferred is not null and not exists(select 1 from live_bills where school_id=s and student_id=st and id=preferred) then raise exception 'Bill does not belong to this learner'; end if;
 select p.amount-coalesce(sum(amount),0) into available from live_payment_allocations where school_id=s and payment_id=pid;
 for b in select * from live_bill_balances where school_id=s and student_id=st and own_balance>0
 order by (id=preferred) desc nulls last, starts_on,id loop
 take:=least(available,b.own_balance); exit when take<=0;
 insert into live_payment_allocations(school_id,student_id,payment_id,bill_id,amount,credit_applied)
 values(s,st,pid,b.id,take,use_credit)
 on conflict(payment_id,bill_id) do update set amount=live_payment_allocations.amount+excluded.amount;
 perform live_audit(s,st,'payment_allocated',case when use_credit then 'Apply available credit' else 'Allocate verified payment' end,
 jsonb_build_object('payment_id',pid,'bill_id',b.id,'amount',take,'credit',use_credit));
 available:=available-take;
 end loop;
end $$;
create function live_use_credit(s uuid,st uuid) returns void language plpgsql as $$
declare p record;begin
 perform live_trim_allocations(s,st,'Revised charge releases excess to credit');
 for p in select id from payments where school_id=s and student_id=st and status='verified' and category<>'daily_fee' order by paid_at,id loop
 perform live_allocate(s,st,p.id,null,true);
 end loop;
end $$;

-- A preview is also the cutover fingerprint. Accounts with opening adjustments
-- require a human reason; balances are not silently invented from missing rows.
create function live_reconciliation(s uuid,st uuid) returns jsonb language sql stable as $$
 with inv as (
 select i.*,coalesce(f.term_id,c.term_id,snap.target_term_id) as resolved_term,
 coalesce(f.class_id,snap.target_class_id) as resolved_class,
 coalesce((select sum(p.amount) from payments p where p.invoice_id=i.id and p.school_id=i.school_id and p.status='verified'),0) as paid
 from invoices i left join class_fees f on f.id=i.class_fee_id and f.school_id=i.school_id
 left join classes c on c.id=f.class_id and c.school_id=f.school_id
 left join term_bill_snapshots snap on snap.id=i.term_bill_snapshot_id and snap.school_id=i.school_id
 where i.school_id=s and i.student_id=st and i.status<>'void'
 ), pay as (select coalesce(sum(amount),0) as total,count(*) filter(where currency<>'GHS') as currencies,
 count(*) filter(where status='pending') as pending from payments where school_id=s and student_id=st and category<>'daily_fee' and status in ('verified','pending')),
 x as (select coalesce(sum(greatest(amount_due-paid,0)) filter(where rolled_forward_at is null),0) as legacy_balance,
 coalesce(sum(base_amount_due),0) as base,count(*) filter(where base_amount_due>0 and (resolved_term is null or resolved_class is null)) as unresolved,
 count(*) filter(where currency<>'GHS') as currencies,
 md5(coalesce(jsonb_agg(to_jsonb(inv) order by id)::text,'[]') || coalesce((select jsonb_agg(jsonb_build_array(id,amount,status) order by id)::text from payments where school_id=s and student_id=st and category<>'daily_fee'),'[]')) as fingerprint from inv)
 select jsonb_build_object('student_id',st,'legacy_balance',x.legacy_balance,'base_charges',x.base,'verified_paid',pay.total,
 'opening_adjustment',x.legacy_balance+pay.total-x.base,'fingerprint',x.fingerprint,
 'unresolved',x.unresolved,'pending',pay.pending,'currencies',x.currencies+pay.currencies,
 'reconciled',exists(select 1 from live_billing_accounts where school_id=s and student_id=st)) from x,pay
$$;
create function live_reconcile(s uuid,st uuid,actor uuid,expected text,why text,accept_opening boolean default false) returns jsonb language plpgsql as $$
declare preview jsonb;i record;bid uuid;tid uuid;cid uuid;delta numeric;p record;
begin
 perform live_lock_student(s,st);
 if exists(select 1 from live_billing_accounts where school_id=s and student_id=st) then raise exception 'Account already reconciled'; end if;
 preview:=live_reconciliation(s,st);
 if preview->>'fingerprint' is distinct from expected then raise exception 'Records changed. Refresh reconciliation preview'; end if;
 if (preview->>'unresolved')::int>0 or (preview->>'pending')::int>0 or (preview->>'currencies')::int>0 then raise exception 'Resolve missing periods, pending payments or unsupported currency first'; end if;
 delta:=(preview->>'opening_adjustment')::numeric;
 if delta<>0 and not accept_opening then raise exception 'Opening adjustment requires explicit approval'; end if;
 if length(trim(why))<3 then raise exception 'Reconciliation reason is required'; end if;
 perform set_config('app.billing_actor',actor::text,true);
 insert into live_billing_accounts(school_id,student_id,reconciled_by,legacy_fingerprint,accepted_legacy_balance)
 values(s,st,actor,expected,(preview->>'legacy_balance')::numeric);
 for i in select i.*,coalesce(f.term_id,c.term_id,snap.target_term_id) as tid,
 coalesce(f.class_id,snap.target_class_id) as cid from invoices i
 left join class_fees f on f.id=i.class_fee_id and f.school_id=i.school_id
 left join classes c on c.id=f.class_id and c.school_id=f.school_id
 left join term_bill_snapshots snap on snap.id=i.term_bill_snapshot_id and snap.school_id=i.school_id
 where i.school_id=s and i.student_id=st and i.status<>'void' and i.base_amount_due>0 order by i.created_at,i.id loop
 insert into live_bills(school_id,student_id,term_id,class_id,due_on) values(s,st,i.tid,i.cid,i.due_on)
 on conflict(school_id,student_id,term_id) do update set revision=live_bills.revision returning id into bid;
 insert into live_bill_items(school_id,student_id,bill_id,description,amount,fee_id,legacy_invoice_id,kind)
 values(s,st,bid,i.description,i.base_amount_due,i.class_fee_id,i.id,'fee');
 end loop;
 if delta<>0 then
 select b.id into bid from live_bills b join terms t on t.id=b.term_id where b.school_id=s and b.student_id=st order by t.starts_on,b.id limit 1;
 if bid is null then raise exception 'No confirmed bill period for opening debt'; end if;
 insert into live_bill_items(school_id,student_id,bill_id,description,amount,kind,source_key)
 values(s,st,bid,'Audited legacy opening adjustment',delta,'opening','opening:'||st);
 end if;
 if exists(select 1 from live_bills b left join live_bill_items i on i.bill_id=b.id where b.school_id=s and b.student_id=st group by b.id having sum(i.amount)<0) then raise exception 'Opening adjustment would create a negative bill'; end if;
 -- Keep historical invoice splits where possible, then allocate remaining money FIFO.
 for p in select * from payments where school_id=s and student_id=st and status='verified' and category<>'daily_fee' order by paid_at,id loop
 select it.bill_id into bid from live_bill_items it where it.school_id=s and it.legacy_invoice_id=p.invoice_id limit 1;
 perform live_allocate(s,st,p.id,bid,false);
 end loop;
 perform live_audit(s,st,'reconciled',why,preview);
 if (select outstanding from live_account_totals where school_id=s and student_id=st) is distinct from (preview->>'legacy_balance')::numeric then
 raise exception 'Reconciliation does not match the accepted balance'; end if;
 return preview;
end $$;

create function live_generation_preview(s uuid,source uuid,target uuid,filter_class uuid default null,filter_student uuid default null,is_admission boolean default false)
 returns table(student_id uuid,student_name text,admission_number text,current_class text,target_class_id uuid,target_class text,items jsonb,tuition numeric,blocker text,fingerprint text)
 language plpgsql stable as $$
declare src terms;dst terms;expected uuid;begin
 if s is distinct from current_school_id() then raise exception 'School access denied'; end if;
 select * into src from terms where school_id=s and id=source;
 select * into dst from terms where school_id=s and id=target;
 select id into expected from terms where school_id=s and starts_on>src.starts_on order by starts_on limit 1;
 if src.id is null or dst.id is null or expected is distinct from target or
 (src.academic_year_id=dst.academic_year_id and (substring(dst.name from '[123]')::int is distinct from substring(src.name from '[123]')::int+1)) or
 (src.academic_year_id<>dst.academic_year_id and (substring(src.name from '[123]') is distinct from '3' or substring(dst.name from '[123]') is distinct from '1')) then
 raise exception 'Choose the next of three terms; create the correct academic period first'; end if;
 return query with roster as (
 select st.id,st.first_name||' '||st.last_name as name,st.admission_number as number,c.name as current_name,
 case when is_admission then c.id when src.academic_year_id=dst.academic_year_id then c.id else pd.target_class_id end as tc,
 case when src.academic_year_id<>dst.academic_year_id and not is_admission and (pd.status is distinct from 'approved' or pd.decision not in ('promote','repeat')) then 'Approved next-year class required' end as promotion_error
 from students st join lateral(select e.class_id from class_enrollments e join classes c on c.id=e.class_id and c.school_id=e.school_id
 where e.school_id=s and e.student_id=st.id and c.academic_year_id=case when is_admission then dst.academic_year_id else src.academic_year_id end order by e.starts_on desc limit 1) enrol on true
 join classes c on c.id=enrol.class_id and c.school_id=s
 left join promotion_decisions pd on pd.school_id=s and pd.student_id=st.id and pd.term_id=source
 where st.school_id=s and st.active and (filter_student is null or st.id=filter_student)
 and (filter_class is null or c.id=filter_class)
 ), plan as (
 select r.*,tc.name as target_name,
 coalesce(f.lines,'[]'::jsonb) as lines,coalesce(f.total,0) as total,
 case when not exists(select 1 from live_billing_accounts a where a.school_id=s and a.student_id=r.id) then 'Reconcile learner account first'
 when r.promotion_error is not null then r.promotion_error when tc.id is null or tc.academic_year_id<>dst.academic_year_id then 'Target class is not in next academic year'
 when exists(select 1 from live_bills b where b.school_id=s and b.student_id=r.id and b.term_id=target) then 'Bill already exists'
 when coalesce(f.currency_error,false) then 'Only GHS fee rules are supported'
 when f.lines is null then 'No billable fee rules for target class' end as blocked
 from roster r left join classes tc on tc.school_id=s and tc.id=r.tc
 left join lateral(select jsonb_agg(jsonb_build_object('fee_id',f.id,'description',f.description,'amount',f.amount,'kind','fee') order by f.id) as lines,
 sum(f.amount) as total,bool_or(f.currency<>'GHS') as currency_error from class_fees f
 where f.school_id=s and f.class_id=r.tc and f.academic_year_id=dst.academic_year_id and (f.term_id is null or f.term_id=target)
 and f.is_active and f.include_in_bill and f.fee_type not in ('daily','daily_feeding')
 and (f.billing_target='all' or f.billing_target=case when is_admission then 'new_admissions_only' else 'returning_only' end)) f on true
 ) select p.id,p.name,p.number,p.current_name,p.tc,p.target_name,p.lines,p.total,p.blocked,
 md5(p.lines::text||coalesce(p.tc::text,'')||coalesce(p.blocked,'')) from plan p order by p.name,p.id limit 50;
end $$;
create function live_generate(s uuid,source uuid,target uuid,st uuid,expected text,actor uuid,is_admission boolean default false) returns uuid language plpgsql as $$
declare p record;i jsonb;bid uuid;daily record;begin
 perform live_lock_student(s,st);perform set_config('app.billing_actor',actor::text,true);
 select * into p from live_generation_preview(s,source,target,null,st,is_admission);
 if p.student_id is null or p.blocker is not null then raise exception '%',coalesce(p.blocker,'Learner has no eligible class'); end if;
 if p.fingerprint is distinct from expected then raise exception 'Fee rules changed. Preview again'; end if;
 insert into live_bills(school_id,student_id,term_id,class_id,due_on,admission)
 select s,st,target,p.target_class_id,starts_on,is_admission from terms where id=target returning id into bid;
 for i in select * from jsonb_array_elements(p.items) loop
 insert into live_bill_items(school_id,student_id,bill_id,description,amount,fee_id,kind)
 values(s,st,bid,i->>'description',(i->>'amount')::numeric,(i->>'fee_id')::uuid,'fee');end loop;
 if exists(select 1 from school_workflow_settings where school_id=s and daily_fee_arrears_mode='consolidated') then
 for daily in select sess.attendance_date as day,sum(f.amount) as amount
 from attendance_records ar join attendance_sessions sess on sess.id=ar.attendance_session_id and sess.school_id=ar.school_id
 join classes c on c.id=sess.class_id and c.school_id=s
 join class_fees f on f.school_id=s and f.class_id=c.id and f.academic_year_id=c.academic_year_id and f.fee_type in ('daily','daily_feeding') and f.is_active
 join terms t on t.id=source and t.school_id=s
 where ar.school_id=s and ar.student_id=st and ar.status in ('present','late') and sess.attendance_date between t.starts_on and t.ends_on
 group by sess.attendance_date loop
 insert into live_bill_items(school_id,student_id,bill_id,description,amount,kind,daily_date,source_key)
 values(s,st,bid,'Daily fees: '||daily.day,daily.amount,'daily',daily.day,'daily:'||st||':'||daily.day)
 on conflict(school_id,source_key) do nothing;
 end loop;end if;
 perform live_use_credit(s,st);
 perform live_audit(s,st,'bill_generated','Generate upcoming term bill',jsonb_build_object('bill_id',bid,'source_term',source,'target_term',target,'items',p.items));
 return bid;
end $$;

-- Old per-fee invoice creation must not reintroduce duplicate charges after cutover.
create function live_invoice_guard() returns trigger language plpgsql as $$ begin
 perform 1 from students where school_id=new.school_id and id=new.student_id for update;
 if exists(select 1 from live_billing_accounts where school_id=new.school_id and student_id=new.student_id) then
 raise exception 'Use the live term billing desk for this reconciled learner'; end if;return new;
end $$;
create trigger live_invoice_cutover_guard before insert on invoices for each row execute function live_invoice_guard();
create function live_payment_guard() returns trigger language plpgsql as $$ begin
 perform 1 from students where school_id=new.school_id and id=new.student_id for update;
 if exists(select 1 from live_billing_accounts where school_id=new.school_id and student_id=new.student_id) and new.category<>'daily_fee' then
 if new.currency<>'GHS' then raise exception 'Live term payments require GHS'; end if;
 if tg_op='UPDATE' and (new.student_id<>old.student_id or new.school_id<>old.school_id or new.amount<>old.amount) then
 raise exception 'Reverse and re-enter a payment; never silently edit financial records'; end if;
 end if;return new;
end $$;
create trigger live_payment_before before insert or update on payments for each row execute function live_payment_guard();
create function live_payment_sync() returns trigger language plpgsql as $$ begin
 if exists(select 1 from live_billing_accounts where school_id=new.school_id and student_id=new.student_id) then
 if new.category='daily_fee' then perform live_trim_allocations(new.school_id,new.student_id,'Daily collection updates consolidated source charge');
 elsif new.status='verified' and (tg_op='INSERT' or old.status<>'verified') then
 perform live_allocate(new.school_id,new.student_id,new.id,nullif(current_setting('app.billing_preferred',true),'')::uuid,false);
 end if;end if;return new;
end $$;
create trigger live_payment_after after insert or update on payments for each row execute function live_payment_sync();

-- Explicit recalculation keeps non-rule items and requires the version shown in preview.
create function live_recalculate(s uuid,bid uuid,actor uuid,expected text,why text,execute_change boolean default false) returns jsonb language plpgsql as $$
declare b live_bills;lines jsonb;old_lines jsonb;finger text;i jsonb;result jsonb;begin
 select * into b from live_bills where school_id=s and id=bid;
 if b.id is null then raise exception 'Bill not found'; end if;perform live_lock_student(s,b.student_id);
 select coalesce(jsonb_agg(jsonb_build_object('fee_id',id,'description',description,'amount',amount) order by id),'[]'::jsonb) into lines
 from class_fees where school_id=s and class_id=b.class_id and is_active and include_in_bill and fee_type not in ('daily','daily_feeding')
 and currency='GHS' and (term_id=b.term_id or term_id is null) and (billing_target='all' or billing_target=case when b.admission then 'new_admissions_only' else 'returning_only' end);
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'fee_id',fee_id,'description',description,'amount',amount) order by id),'[]'::jsonb) into old_lines
 from live_bill_items where school_id=s and bill_id=bid and kind='fee';
 finger:=md5(lines::text||old_lines::text||b.revision::text);
 result:=jsonb_build_object('old_items',old_lines,'new_items',lines,'fingerprint',finger,'bill_id',bid);
 if execute_change then
 if expected is distinct from finger then raise exception 'Bill or rules changed. Preview again';end if;
 if length(trim(why))<3 then raise exception 'Reason required';end if;
 if exists(select 1 from live_bill_items where school_id=s and bill_id=bid and legacy_invoice_id is not null) then raise exception 'Imported bills require individual audited adjustments, not rule replacement';end if;
 perform set_config('app.billing_actor',actor::text,true);
 update live_bill_items set amount=0 where school_id=s and bill_id=bid and kind='fee';
 for i in select * from jsonb_array_elements(lines) loop
 insert into live_bill_items(school_id,student_id,bill_id,description,amount,fee_id,kind) values(s,b.student_id,bid,i->>'description',(i->>'amount')::numeric,(i->>'fee_id')::uuid,'fee');end loop;
 update live_bills set revision=revision+1 where id=bid;
 perform live_use_credit(s,b.student_id);perform live_audit(s,b.student_id,'bill_recalculated',why,result);
 end if;return result;
end $$;
-- Limit SQL entry points to the app's tenant-scoped runtime role.
do $$ declare f record;begin for f in select oid::regprocedure as name from pg_proc where pronamespace='public'::regnamespace and proname like 'live_%' loop
 execute format('revoke execute on function %s from public',f.name);
 execute format('grant execute on function %s to klasora_runtime',f.name);end loop;end $$;
