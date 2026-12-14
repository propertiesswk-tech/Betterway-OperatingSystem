-- Credit notes reduce output VAT in the VAT 201 summary.
ALTER TABLE public.invoices DROP CONSTRAINT IF EXISTS invoices_invoice_type_check;
ALTER TABLE public.invoices
  ADD CONSTRAINT invoices_invoice_type_check
  CHECK (invoice_type IN ('BANK_DSA','ADVISORY_FEE','PARTNER_BILL','CREDIT_NOTE'));
