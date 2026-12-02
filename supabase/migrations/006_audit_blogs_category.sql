-- Blog actions log with category 'blogs' (src/lib/audit/types.ts), but the original check
-- (002_audit_logs.sql) never allowed it, so every blog audit insert was rejected and swallowed.
alter table public.audit_logs drop constraint if exists audit_logs_category_check;
alter table public.audit_logs add constraint audit_logs_category_check
  check (category in ('authentication','users','leads','campaigns','communications','clinic_metrics','settings','google_ads','exports','integrations','blogs','system'));
