alter table terms add column if not exists is_active boolean not null default false;

create unique index if not exists one_active_term_per_school
  on terms(school_id) where is_active;
