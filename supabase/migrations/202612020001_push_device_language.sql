alter table public.push_devices
  add column if not exists language text not null default 'ar' check (language in ('ar', 'en'));
