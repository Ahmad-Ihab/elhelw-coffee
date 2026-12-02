-- A queued HTTP request carries only a single-use ticket, valid for one minute.
create table stock_alert.monitor_tickets (
  digest bytea primary key,
  expires_at timestamptz not null
);

create or replace function public.authorize_stock_monitor(candidate text) returns boolean
language plpgsql volatile security definer set search_path='' as $$
begin
  delete from stock_alert.monitor_tickets
    where digest=extensions.digest(candidate,'sha256') and expires_at>clock_timestamp();
  return found;
end $$;

create or replace function stock_alert.poll() returns bigint
language plpgsql security definer set search_path='' as $$
declare ticket text;
begin
  delete from stock_alert.monitor_tickets where expires_at<=clock_timestamp();
  if not exists(select from stock_alert.subscriptions s join public.profiles p
    on p.id=s.owner_id where p.role='admin') then return null; end if;
  ticket := encode(extensions.gen_random_bytes(32),'hex');
  insert into stock_alert.monitor_tickets values(extensions.digest(ticket,'sha256'),clock_timestamp()+interval '1 minute');
  return net.http_post(url:='https://gvjgvpmthtrrbnlrspzc.supabase.co/functions/v1/online-stock-monitor',
    headers:=jsonb_build_object('Content-Type','application/json','X-Stock-Monitor',ticket),
    body:='{}'::jsonb,timeout_milliseconds:=55000);
end $$;
