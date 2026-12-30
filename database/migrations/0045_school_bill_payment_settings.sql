alter table schools
  add column bill_address text,
  add column bill_payment_details text,
  add column bill_payment_due_date date,
  add constraint schools_bill_address_length_check
    check (bill_address is null or char_length(bill_address) <= 500),
  add constraint schools_bill_payment_details_length_check
    check (bill_payment_details is null or char_length(bill_payment_details) <= 500);
