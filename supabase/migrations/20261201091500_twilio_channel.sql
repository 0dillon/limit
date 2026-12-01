alter table public.call_logs drop constraint if exists call_logs_channel_check;
alter table public.call_logs add constraint call_logs_channel_check
  check (channel in ('browser', 'vapi', 'bimpe', 'twilio'));
