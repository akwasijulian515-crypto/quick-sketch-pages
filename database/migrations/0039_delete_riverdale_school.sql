-- Permanently remove Riverdale School Complex and all tenant-owned records.
select set_config('app.platform_admin', 'true', true);

do $$
declare
  target record;
begin
  for target in
    select id, subdomain, contact_email
    from schools
    where subdomain ilike 'riverdale%' or name ilike '%Riverdale%'
  loop
    perform set_config('app.school_id', target.id::text, true);

    delete from live_payment_allocations where school_id=target.id;
    delete from live_bill_items where school_id=target.id;
    delete from live_bills where school_id=target.id;
    delete from payment_gateway_events where school_id=target.id;
    delete from payment_review_events where school_id=target.id;
    delete from coupons where school_id=target.id;
    delete from payments where school_id=target.id;
    delete from grade_entries where school_id=target.id;
    delete from assessments where school_id=target.id;
    delete from attendance_records where school_id=target.id;
    delete from attendance_sessions where school_id=target.id;
    delete from terminal_report_items where school_id=target.id;
    delete from terminal_report_verifications where school_id=target.id;
    delete from terminal_reports where school_id=target.id;
    delete from class_enrollments where school_id=target.id;
    delete from student_guardians where school_id=target.id;
    delete from teaching_assignments where school_id=target.id;
    delete from class_subjects where school_id=target.id;
    delete from classes where school_id=target.id;
    delete from subjects where school_id=target.id;
    delete from staff_profiles where school_id=target.id;
    delete from guardians where school_id=target.id;
    delete from students where school_id=target.id;
    delete from terms where school_id=target.id;
    delete from academic_years where school_id=target.id;
    delete from school_holidays where school_id=target.id;
    delete from school_workflow_settings where school_id=target.id;
    delete from audit_log where school_id=target.id;
    delete from memberships where school_id=target.id;
    delete from school_onboarding_applications
      where requested_subdomain=target.subdomain;
    delete from schools where id=target.id;

    delete from users u
    where lower(u.email)=lower(target.contact_email)
      and not exists (select 1 from memberships m where m.user_id=u.id)
      and not exists (select 1 from guardians g where g.user_id=u.id)
      and not exists (select 1 from staff_profiles sp where sp.user_id=u.id);
  end loop;
end $$;
