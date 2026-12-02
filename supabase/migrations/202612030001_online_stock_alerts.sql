create extension if not exists pg_cron;
create extension if not exists pg_net with schema extensions;
create schema stock_alert;
revoke all on schema stock_alert from public, anon, authenticated;

create table stock_alert.subscriptions (
  owner_id uuid primary key references public.profiles(id) on delete cascade,
  sampled_at timestamptz,
  low_skus text[] not null default '{}'
);
alter table public.internal_notices add column stock_alert_item jsonb;
-- Stock alerts have their own per-device retry queue.
create or replace function public.queue_internal_push() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if TG_TABLE_NAME='internal_notices' then
    if new.stock_alert_item is null then
      insert into public.push_outbox(recipient,kind) values(new.recipient,'notice');
    end if;
  elsif TG_TABLE_NAME='chat_group_messages' then
    insert into public.push_outbox(recipient,kind)
      select user_id,'chat' from public.chat_group_members where group_id=new.group_id and user_id<>new.sender;
  else
    insert into public.push_outbox(recipient,kind) values(new.recipient,'chat');
  end if;
  return new;
end $$;

create table stock_alert.deliveries (
  id bigint generated always as identity primary key,
  owner_id uuid not null references stock_alert.subscriptions(owner_id) on delete cascade,
  notice_id uuid not null references public.internal_notices(id) on delete cascade,
  token text not null references public.push_devices(token) on delete cascade,
  retry_after timestamptz not null default now(),
  unique(notice_id,token)
);

create function public.online_stock_alert_setting(enabled boolean default null)
returns boolean language plpgsql security definer set search_path='' as $$
declare account uuid := auth.uid();
begin
  if not public.is_admin() then raise exception 'Admin access required' using errcode='42501'; end if;
  if enabled is true then
    insert into stock_alert.subscriptions(owner_id) values(account) on conflict do nothing;
  elsif enabled is false then
    delete from stock_alert.subscriptions where owner_id=account;
  end if;
  return exists(select 1 from stock_alert.subscriptions where owner_id=account);
end $$;
revoke all on function public.online_stock_alert_setting(boolean) from public,anon;
grant execute on function public.online_stock_alert_setting(boolean) to authenticated;

create function public.process_online_stock_snapshot(sample_time timestamptz, products jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare subscriber record; item jsonb; notice uuid; low_now text[]; added integer := 0;
begin
  if sample_time is null or sample_time > clock_timestamp()+interval '1 minute'
     or sample_time < clock_timestamp()-interval '10 minutes' then raise exception 'Stale stock snapshot'; end if;
  if jsonb_typeof(products) is distinct from 'array' or jsonb_array_length(products)<>24
     or (select count(distinct p->>'sku') from jsonb_array_elements(products)p)<>24
     or exists(select from jsonb_array_elements(products)p where
       (p->>'sku') !~ '^EL-(PL-[LMD]|BL-[LMD]|FR|HZ)-(050|100|200)$'
       or coalesce(p->>'available','') !~ '^[0-9]+$' or coalesce(trim(p->>'name'),'')='') then
    raise exception 'Incomplete online inventory';
  end if;
  select coalesce(array_agg(p->>'sku'),'{}') into low_now from jsonb_array_elements(products)p
    where (p->>'available')::bigint <= 3;
  for subscriber in select s.* from stock_alert.subscriptions s join public.profiles p on p.id=s.owner_id
    where p.role='admin' order by s.owner_id for update of s loop
    if sample_time <= subscriber.sampled_at then continue; end if;
    for item in select jsonb_build_object('sku',p->>'sku','name',p->>'name','available',(p->>'available')::bigint,
      'grams',right(p->>'sku',3)::integer) from jsonb_array_elements(products)p
      where p->>'sku'=any(low_now) and not(p->>'sku'=any(subscriber.low_skus)) loop
      insert into public.internal_notices(sender,recipient,title,body,stock_alert_item)
        values(subscriber.owner_id,subscriber.owner_id,'تنبيه مخزون الأونلاين',
          format('%s · %s جم — المتاح %s',item->>'name',item->>'grams',item->>'available'),item)
        returning id into notice;
      insert into stock_alert.deliveries(owner_id,notice_id,token)
        select subscriber.owner_id,notice,token from public.push_devices where user_id=subscriber.owner_id;
      added := added+1;
    end loop;
    update stock_alert.subscriptions set sampled_at=sample_time,low_skus=low_now where owner_id=subscriber.owner_id;
  end loop;
  return added;
end $$;

create function public.claim_stock_alert_pushes()
returns table(delivery_id bigint,notice_id uuid,device_token text,device_language text,item jsonb)
language sql security definer set search_path='' as $$
  with batch as (select d.id from stock_alert.deliveries d join public.profiles p on p.id=d.owner_id and p.role='admin'
    join public.push_devices t on t.user_id=d.owner_id and t.token=d.token where d.retry_after<=now()
    order by d.id limit 50 for update of d skip locked),
  claimed as (update stock_alert.deliveries d set retry_after=now()+interval '4 minutes'
    from batch where batch.id=d.id returning d.*)
  select c.id,c.notice_id,c.token,t.language,n.stock_alert_item from claimed c
    join public.push_devices t on t.token=c.token and t.user_id=c.owner_id join public.internal_notices n on n.id=c.notice_id
$$;

create function public.finish_stock_alert_pushes(delivered bigint[]) returns void
language sql security definer set search_path='' as $$
  delete from stock_alert.deliveries where id=any(delivered)
$$;
select vault.create_secret(encode(extensions.gen_random_bytes(32),'hex'),'online_stock_monitor_token');
create function public.authorize_stock_monitor(candidate text) returns boolean
language sql stable security definer set search_path='' as $$
  select coalesce(candidate=(select decrypted_secret from vault.decrypted_secrets where name='online_stock_monitor_token'),false)
$$;
revoke all on function public.process_online_stock_snapshot(timestamptz,jsonb), public.claim_stock_alert_pushes(),
 public.finish_stock_alert_pushes(bigint[]),public.authorize_stock_monitor(text) from public,anon,authenticated;
grant execute on function public.process_online_stock_snapshot(timestamptz,jsonb), public.claim_stock_alert_pushes(),
 public.finish_stock_alert_pushes(bigint[]),public.authorize_stock_monitor(text) to service_role;

create function stock_alert.poll() returns bigint language sql security definer set search_path='' as $$
  select net.http_post(url:='https://gvjgvpmthtrrbnlrspzc.supabase.co/functions/v1/online-stock-monitor',
    headers:=jsonb_build_object('Content-Type','application/json','X-Stock-Monitor',decrypted_secret),
    body:='{}'::jsonb,timeout_milliseconds:=55000) from vault.decrypted_secrets
    where name='online_stock_monitor_token' and exists(select from stock_alert.subscriptions s
      join public.profiles p on p.id=s.owner_id where p.role='admin')
$$;
revoke all on function stock_alert.poll() from public,anon,authenticated;
select cron.schedule('online-stock-low-alerts','*/5 * * * *','select stock_alert.poll()');
