-- Remove reconciliation account checks from live bill generation.
drop table if exists reconciliation_exceptions cascade;

create or replace function live_generation_preview(
  s uuid, source uuid, target uuid, filter_class uuid default null,
  filter_student uuid default null, is_admission boolean default false
)
returns table(
  student_id uuid,
  student_name text,
  admission_number text,
  current_class text,
  target_class_id uuid,
  target_class text,
  items jsonb,
  tuition numeric,
  blocker text,
  fingerprint text
)
language plpgsql stable as $$
declare
  src terms;
  dst terms;
  expected uuid;
  roster record;
  target_class record;
  fee_lines jsonb;
  fee_total numeric;
  fee_error boolean;
  block text;
begin
  if s is distinct from current_school_id() then raise exception 'School access denied'; end if;
  select * into src from terms where school_id=s and id=source;
  select * into dst from terms where school_id=s and id=target;
  select id into expected from terms where school_id=s and starts_on>src.starts_on order by starts_on limit 1;
  if src.id is null or dst.id is null or expected is distinct from target then
    raise exception 'Choose the next academic period';
  end if;

  for roster in
    select st.id, st.first_name || ' ' || st.last_name as name, st.admission_number,
           c.id as current_class_id, c.name as current_class_name
    from students st
    join lateral (
      select e.class_id
      from class_enrollments e
      join classes ec on ec.id=e.class_id and ec.school_id=e.school_id
      where e.school_id=s and e.student_id=st.id
        and ec.academic_year_id=src.academic_year_id
      order by e.starts_on desc limit 1
    ) enrollment on true
    join classes c on c.id=enrollment.class_id and c.school_id=s
    where st.school_id=s and st.active
      and (filter_student is null or st.id=filter_student)
      and (filter_class is null or c.id=filter_class)
  loop
    if is_admission then
      select * into target_class from classes c
      where c.school_id=s and c.id=roster.current_class_id and c.academic_year_id=dst.academic_year_id;
      if target_class.id is null then
        select * into target_class from classes c
        where c.school_id=s and c.academic_year_id=dst.academic_year_id
        order by c.name limit 1;
      end if;
    elsif src.academic_year_id=dst.academic_year_id then
      select * into target_class from classes c
      where c.school_id=s and c.id=roster.current_class_id;
    else
      select pd.target_class_id into target_class.id
      from promotion_decisions pd
      where pd.school_id=s and pd.student_id=roster.id and pd.term_id=source
        and pd.status='approved' and pd.decision in ('promote','repeat')
      limit 1;
      if target_class.id is not null then
        select * into target_class from classes c where c.school_id=s and c.id=target_class.id;
      end if;
    end if;

    fee_lines:='[]'::jsonb;
    fee_total:=0;
    fee_error:=false;
    if target_class.id is not null then
      select coalesce(jsonb_agg(jsonb_build_object(
               'fee_id',f.id,'description',f.description,'amount',f.amount,'kind','fee')
               order by f.id),'[]'::jsonb),
             coalesce(sum(f.amount),0),
             bool_or(f.currency<>'GHS')
      into fee_lines,fee_total,fee_error
      from class_fees f
      where f.school_id=s and f.class_id=target_class.id
        and f.academic_year_id=dst.academic_year_id
        and (f.term_id is null or f.term_id=target)
        and f.is_active and f.include_in_bill
        and f.fee_type not in ('daily','daily_feeding')
        and (f.billing_target='all' or f.billing_target=case
              when is_admission then 'new_admissions_only' else 'returning_only' end);
    end if;

    block:=null;
    if target_class.id is null or target_class.academic_year_id<>dst.academic_year_id then
      block:='Target class is not in the next academic year';
    elsif exists(select 1 from live_bills b where b.school_id=s and b.student_id=roster.id and b.term_id=target) then
      block:='Bill already exists';
    elsif fee_error then
      block:='Only GHS fee rules are supported';
    elsif fee_lines='[]'::jsonb then
      block:='No billable fee rules for target class';
    end if;

    student_id:=roster.id;
    student_name:=roster.name;
    admission_number:=roster.admission_number;
    current_class:=roster.current_class_name;
    target_class_id:=target_class.id;
    target_class:=target_class.name;
    items:=fee_lines;
    tuition:=fee_total;
    blocker:=block;
    fingerprint:=md5(fee_lines::text||coalesce(target_class.id::text,'')||coalesce(block,''));
    return next;
  end loop;
end $$;
