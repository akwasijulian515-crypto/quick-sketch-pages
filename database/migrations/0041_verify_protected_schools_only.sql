-- Verify that only the protected tenants remain.
do $$
declare
  unexpected_count integer;
  protected_count integer;
begin
  select count(*) into unexpected_count
  from schools
  where lower(btrim(name)) not in ('jabies', 'daddy''s home')
    and lower(btrim(name)) not like 'jabies %'
    and lower(btrim(name)) not like 'daddy''s home %';

  select count(*) into protected_count
  from schools
  where lower(btrim(name)) in ('jabies', 'daddy''s home')
     or lower(btrim(name)) like 'jabies %'
     or lower(btrim(name)) like 'daddy''s home %';

  if unexpected_count <> 0 then
    raise exception 'Unexpected schools remain: %', unexpected_count;
  end if;

  if protected_count < 2 then
    raise exception 'Protected school verification failed: % protected schools found', protected_count;
  end if;
end $$;
