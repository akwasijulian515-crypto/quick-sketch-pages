import type { NeonQueryFunction } from '@neondatabase/serverless';
import { withDatabaseContext, type RuntimeEnv } from './database';

type School = { schoolId: string; userId: string; role: string };
const reply = (data: unknown, status = 200) => Response.json(data, { status, headers: { 'cache-control': 'no-store' } });
const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const termBillingEnabled = (env: RuntimeEnv) => env.TERM_BILLING_V2_ENABLED === 'true';

export async function handleTermBillingApi(request: Request, env: RuntimeEnv, sql: NeonQueryFunction<false, false>, school: School): Promise<Response | null> {
 const url = new URL(request.url);
 const own = url.pathname.startsWith('/api/school/term-charges') || url.pathname.startsWith('/api/school/term-bill-snapshots') || url.pathname === '/api/school/term-bill-settings';
 const payments = ['/api/school/payments','/api/school/other-payments'].includes(url.pathname);
 if (!own && !payments) return null;
 if (!termBillingEnabled(env)) return own ? reply({ enabled: false, error: 'Term billing is awaiting migration review and activation.' }, url.pathname.endsWith('/status') ? 200 : 503) : null;
 const context = { schoolId: school.schoolId };
 try {
 if (url.pathname === '/api/school/term-bill-settings' && request.method === 'GET') {
   const rows = await withDatabaseContext(sql, context, tx => tx`
     select name, contact_phone, bill_address, bill_payment_details, bill_payment_due_date
     from schools where id=${school.schoolId}::uuid`);
   const row = rows[0];
   return reply({ settings: row ? {
     school_name: row['name'],
     contact_phone: row['contact_phone'],
     bill_address: row['bill_address'],
     bill_payment_details: row['bill_payment_details'],
     bill_payment_due_date: row['bill_payment_due_date'],
   } : null });
 }
 if (url.pathname === '/api/school/term-charges/status' && request.method === 'GET') {
   const rows = await withDatabaseContext(sql, context, tx => tx`
     select t.id as term_id,t.name as term_name,
       coalesce((select jsonb_agg(to_jsonb(m) order by m.student_name,m.description)
       from term_missing_charges(${school.schoolId}::uuid,t.id) m),'[]'::jsonb) as missing_charges
     from terms t where t.school_id=${school.schoolId}::uuid and t.is_active`);
   return reply({ enabled: true, ...rows[0], missing_charges: rows[0]?.['missing_charges'] ?? [] });
 }
 if (url.pathname === '/api/school/term-bill-snapshots' && request.method === 'GET') {
   const target = url.searchParams.get('target_term_id'); const student = url.searchParams.get('student_id'); const cls = url.searchParams.get('class_id');
   if (!uuid(target) || (student && !uuid(student)) || (cls && !uuid(cls))) return reply({ error: 'Choose valid term/student/class identifiers.' },400);
   const rows = await withDatabaseContext(sql, context,tx=>tx`select * from term_bill_snapshots_v2
     where school_id=${school.schoolId}::uuid and target_term_id=${target}::uuid
     and (${student}::uuid is null or student_id=${student}::uuid) and (${cls}::uuid is null or target_class_id=${cls}::uuid)
     order by generated_at,id limit 500`);
   return reply({ snapshots: rows });
 }
 if (own && request.method === 'POST') {
   const payload: unknown = await request.json().catch(()=>null);
   if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return reply({error:'A JSON object is required.'},400);
   const body = payload as Record<string,unknown>; const student = body['student_id'] ?? null; const cls = body['class_id'] ?? null;
   if ((student !== null && !uuid(student)) || (cls !== null && !uuid(cls))) return reply({error:'Invalid student or class.'},400);
   if (url.pathname === '/api/school/term-charges/start') {
     const term = body['term_id']; if (!uuid(term)) return reply({error:'Select the term.'},400);
     const rows=await withDatabaseContext(sql,context,tx=>tx`select term_start_charges(${school.schoolId}::uuid,${term}::uuid,${student}::uuid) as inserted`);
     return reply({ result: rows[0] });
   }
   const source=body['source_term_id'],target=body['target_term_id'];
   if (!uuid(source) || !uuid(target)) return reply({error:'Select current and next terms.'},400);
   if (!['/api/school/term-bill-snapshots/preview','/api/school/term-bill-snapshots/generate'].includes(url.pathname)) return reply({error:'Not found'},404);
   const rows=await withDatabaseContext(sql,context,tx=>tx`select term_snapshot_preview(${school.schoolId}::uuid,${source}::uuid,${target}::uuid,${student}::uuid,${cls}::uuid) as preview`);
   const preview = rows[0]?.['preview'] as { students: { missing_charges: unknown[]; pending_amount: string | number; blocker: string | null }[]; fingerprint: string } | undefined;
   if (!preview) return reply({error:'Preview unavailable.'},409);
   if (url.pathname.endsWith('/preview')) return reply({preview});
   const missing=preview.students.flatMap(s=>s.missing_charges);
   if (missing.length) return reply({code:'MISSING_TERM_CHARGES',error:'Run term-start charging before generating these bills.',missing_charges:missing,action:'/api/school/term-charges/start'},409);
   if (preview.students.some(s=>Number(s.pending_amount)>0) && body['acknowledge_pending']!==true)
     return reply({code:'PENDING_PAYMENTS',error:'Pending payments are not deducted. Review and acknowledge this warning.',preview},409);
   if (typeof body['fingerprint']!=='string' || !/^[0-9a-f]{32}$/.test(body['fingerprint'])) return reply({error:'Preview before generating.'},400);
   const generated=await withDatabaseContext(sql,context,tx=>tx`select term_snapshot_generate(${school.schoolId}::uuid,${source}::uuid,${target}::uuid,${school.userId}::uuid,${body['fingerprint']},${body['acknowledge_pending']===true},${student}::uuid,${cls}::uuid) as generated`);
   return reply({result:generated[0]?.['generated']});
 }
 if (payments && request.method==='GET') {
   const fee=url.searchParams.get('fee_id');
   if (fee && !uuid(fee)) return reply({error:'Invalid fee.'},400);
   if (fee) {
     const rows=await withDatabaseContext(sql,context,tx=>tx`
       select distinct st.id as student_id,st.first_name,st.last_name,st.admission_number,c.name as class_name,
         coalesce(ch.amount,0) as original_amount,coalesce(ch.amount,0) as base_amount_due,
         greatest(lb.balance-coalesce(ch.amount,0),0) as arrears_amount,null::text as arrears_sources,
         lb.verified_paid as paid_amount,lb.pending_amount, greatest(lb.balance,0) as balance_due,
         greatest(-lb.balance,0) as credit_amount,lb.currency,'recorded'::text as invoice_status
       from students st join student_live_balances lb on lb.school_id=st.school_id and lb.student_id=st.id
       left join lateral(select i.amount,b.class_id from live_bill_items i join live_bills b on b.school_id=i.school_id and b.id=i.bill_id
         join terms t on t.school_id=b.school_id and t.id=b.term_id where i.school_id=st.school_id and i.student_id=st.id and i.fee_id=${fee}::uuid
         order by t.starts_on desc limit 1) ch on true
       left join class_enrollments e on e.school_id=st.school_id and e.student_id=st.id and e.ends_on is null
       left join classes c on c.school_id=st.school_id and c.id=coalesce(e.class_id,ch.class_id)
       join class_fees f on f.school_id=st.school_id and f.id=${fee}::uuid
       where st.school_id=${school.schoolId}::uuid and st.active and (ch.class_id is not null or e.class_id=f.class_id)
       order by st.last_name,st.first_name`);
     return reply({balances:rows});
   }
   const rows=await withDatabaseContext(sql,context,tx=>tx`
     select p.*,st.first_name,st.last_name,st.admission_number,coalesce(i.description,f.description) as fee_description,
       c.name as class_name,greatest(lb.balance,0) as balance_due,rec.display_name as recorded_by,rev.display_name as reviewed_by
     from payments p join students st on st.school_id=p.school_id and st.id=p.student_id
     join student_live_balances lb on lb.school_id=p.school_id and lb.student_id=p.student_id
     left join live_bill_items i on i.school_id=p.school_id and i.id=p.invoice_id
     left join live_bills b on b.school_id=i.school_id and b.id=i.bill_id
     left join class_fees f on f.school_id=p.school_id and f.id=p.fee_id
     left join classes c on c.school_id=p.school_id and c.id=coalesce(b.class_id,f.class_id)
     left join users rec on rec.id=p.recorded_by_user_id left join users rev on rev.id=p.reviewed_by_user_id
     where p.school_id=${school.schoolId}::uuid and p.category<>'daily_fee'
       and (${url.pathname.endsWith('/other-payments')} or p.status='verified') order by p.paid_at desc limit 200`);
   return reply({payments:rows});
 }
 if (payments && request.method==='POST') {
   const payload:unknown=await request.json().catch(()=>null);
   if (!payload || typeof payload!=='object' || Array.isArray(payload)) return reply({error:'A JSON object is required.'},400);
   const body=payload as Record<string,unknown>; const st=body['student_id'],fee=body['fee_id'],amount=Number(body['amount']),method=String(body['method']);
   if (!uuid(st)||!uuid(fee)||!Number.isFinite(amount)||amount<=0||amount>99999999.99||!['cash','card','mobile_money','bank_transfer','other'].includes(method)) return reply({error:'Choose a valid learner, fee, amount and method.'},400);
   const isOther=url.pathname.endsWith('/other-payments');
   const rows=await withDatabaseContext(sql,context,tx=>tx`
     insert into payments(school_id,student_id,fee_id,receipt_number,amount,currency,method,category,status,recorded_by_user_id,verified_at,receipt_issued_at)
     select ${school.schoolId}::uuid,${st}::uuid,f.id,${'FP-'+crypto.randomUUID().replaceAll('-','').slice(0,16).toUpperCase()},${amount},f.currency,${method}::payment_method,
       case when f.fee_type in ('tuition','pta') then 'school_fee'::payment_category when f.fee_type='exam' then 'examination_fee'::payment_category else 'other'::payment_category end,
       ${!isOther&&school.role==='school_admin'?'verified':'pending'}::gateway_payment_status,${school.userId}::uuid,
       case when ${!isOther&&school.role==='school_admin'} then now() end,case when ${!isOther&&school.role==='school_admin'} then now() end
     from class_fees f where f.school_id=${school.schoolId}::uuid and f.id=${fee}::uuid and f.fee_type not in ('daily','daily_feeding')
     returning *`);
   if (!rows[0]) return reply({error:'Fee not found.'},404);
   const balances=await withDatabaseContext(sql,context,tx=>tx`select greatest(balance,0) as balance_due from student_live_balances where school_id=${school.schoolId}::uuid and student_id=${st}::uuid`);
   return reply({payment:rows[0],balance_due:balances[0]?.['balance_due']??0},201);
 }
 return own ? reply({error:'Method not allowed.'},405) : null;
 } catch(error) {
   const message=error instanceof Error?error.message:'';
   if (/School access denied|applicable|has not started|current term|Invalid learner|term payments|Term payments|GHS|Records changed|No eligible|Approved target|MISSING_TERM|PENDING_PAYMENTS|academic period/i.test(message)) return reply({error:message},409);
   throw error;
 }
}

export async function sharedPortalBalance(sql:NeonQueryFunction<false,false>, schoolId:string, studentId:string) {
 const rows=await withDatabaseContext(sql,{schoolId},tx=>tx`select balance,pending_amount,verified_paid,recorded_charges,currency from student_live_balances where school_id=${schoolId}::uuid and student_id=${studentId}::uuid`);
 const row=rows[0]; return {balance_due:Math.max(Number(row?.['balance']??0),0),credit_amount:Math.max(-Number(row?.['balance']??0),0),pending_amount:row?.['pending_amount']??0};
}
