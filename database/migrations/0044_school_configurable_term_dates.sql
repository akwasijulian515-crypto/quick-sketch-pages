alter table terms
  add column if not exists dates_configured boolean not null default true;
