-- Start the first real inventory scan as soon as a new subscription commits.
-- pg_net sends after commit; existing subscriptions are not re-queued by reading the setting.
create function stock_alert.scan_on_subscription() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  perform stock_alert.poll();
  return new;
end $$;

revoke all on function stock_alert.scan_on_subscription() from public, anon, authenticated;
create trigger scan_online_stock_on_subscription
  after insert on stock_alert.subscriptions
  for each row execute function stock_alert.scan_on_subscription();
