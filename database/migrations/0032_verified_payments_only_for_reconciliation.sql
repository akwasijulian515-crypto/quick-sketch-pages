-- Reconciliation must calculate its opening adjustment from payments that
-- live_reconcile will actually allocate.
create or replace function live_reconciliation(s uuid,st uuid) returns jsonb language sql stable as $$
 with inv as (
 select i.*,coalesce(f.term_id,c.term_id,snap.target_term_id) as resolved_term,
 coalesce(f.class_id,snap.target_class_id) as resolved_class,
 coalesce((select sum(p.amount) from payments p where p.invoice_id=i.id and p.school_id=i.school_id and p.status='verified'),0) as paid
 from invoices i left join class_fees f on f.id=i.class_fee_id and f.school_id=i.school_id
 left join classes c on c.id=f.class_id and c.school_id=f.school_id
 left join term_bill_snapshots snap on snap.id=i.term_bill_snapshot_id and snap.school_id=i.school_id
 where i.school_id=s and i.student_id=st and i.status<>'void'
 ), pay as (
 select coalesce(sum(amount) filter(where status='verified'),0) as total,
 count(*) filter(where currency<>'GHS') as currencies,
 count(*) filter(where status='pending') as pending
 from payments where school_id=s and student_id=st and category<>'daily_fee'
 and status in ('verified','pending')
 ),
 x as (
 select coalesce(sum(greatest(amount_due-paid,0)) filter(where rolled_forward_at is null),0) as legacy_balance,
 coalesce(sum(base_amount_due),0) as base,
 count(*) filter(where base_amount_due>0 and (resolved_term is null or resolved_class is null)) as unresolved,
 count(*) filter(where currency<>'GHS') as currencies,
 md5(coalesce(jsonb_agg(to_jsonb(inv) order by id)::text,'[]') ||
 coalesce((select jsonb_agg(jsonb_build_array(id,amount,status) order by id)::text from payments
 where school_id=s and student_id=st and category<>'daily_fee'),'[]')) as fingerprint
 from inv
 )
 select jsonb_build_object(
 'student_id',st,
 'legacy_balance',x.legacy_balance,
 'base_charges',x.base,
 'verified_paid',pay.total,
 'opening_adjustment',x.legacy_balance+pay.total-x.base,
 'fingerprint',x.fingerprint,
 'unresolved',x.unresolved,
 'pending',pay.pending,
 'currencies',x.currencies+pay.currencies,
 'reconciled',exists(select 1 from live_billing_accounts where school_id=s and student_id=st)
 ) from x,pay
$$;
