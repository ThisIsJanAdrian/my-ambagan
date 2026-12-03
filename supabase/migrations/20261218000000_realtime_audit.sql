-- Live Room updates: every Member action writes an Audit log entry, so its inserts are the signal clients refresh on.
-- Realtime applies the table's RLS, so a Member only hears about Rooms they belong to.
alter publication supabase_realtime add table public.audit_log;
