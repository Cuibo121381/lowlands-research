create table public.jobs (
  id text primary key,
  source text not null,
  listing jsonb not null,
  visible boolean not null default true,
  check (jsonb_typeof(listing) = 'object' and listing->>'id' = id)
);
alter table public.jobs enable row level security;
revoke all on public.jobs from public, anon, authenticated;
grant select on public.jobs to anon, authenticated;
grant select, insert, update on public.jobs to service_role;
create policy read_published_jobs on public.jobs for select to anon, authenticated using (visible);

create table public.application_progress (
  user_id uuid not null references auth.users(id) on delete cascade,
  job_id text not null,
  saved boolean not null,
  status text not null check (status in ('none', 'preparing', 'applied', 'interview', 'closed')),
  job_snapshot jsonb not null check (jsonb_typeof(job_snapshot) = 'object' and job_snapshot ? 'id' and job_snapshot->>'id' = job_id),
  primary key (user_id, job_id),
  check (saved or status <> 'none')
);
alter table public.application_progress enable row level security;
revoke all on public.application_progress from public, anon, authenticated;
grant select, insert, update, delete on public.application_progress to authenticated;
create policy manage_own_progress on public.application_progress
  for all to authenticated using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create table public.catalogue_revision (
  singleton boolean primary key default true check (singleton),
  updated_at timestamptz not null
);
alter table public.catalogue_revision enable row level security;
revoke all on public.catalogue_revision from public, anon, authenticated;
grant select, insert, update on public.catalogue_revision to service_role;

create function public.publish_job_snapshot(feed jsonb) returns void
language plpgsql security invoker set search_path = '' as $$
declare
  sync_time timestamptz := (feed->>'updated_at')::timestamptz;
begin
  if sync_time is null or jsonb_typeof(feed->'jobs') is distinct from 'array'
    or jsonb_typeof(feed->'sources') is distinct from 'array' then
    raise exception 'Invalid public snapshot';
  end if;
  insert into public.catalogue_revision(singleton,updated_at) values (true,sync_time)
    on conflict (singleton) do update set updated_at=excluded.updated_at
      where public.catalogue_revision.updated_at < excluded.updated_at;
  if not found then return; end if;
  insert into public.jobs(id,source,listing,visible)
    select item->>'id',item->>'source',item,true
      from jsonb_array_elements(feed->'jobs') as items(item)
    on conflict (id) do update set source=excluded.source, listing=excluded.listing, visible=true;
  update public.jobs j set visible=false
    where j.visible and (
      j.source in (select s->>'name' from jsonb_array_elements(feed->'sources') as sources(s) where s->>'status' = 'ok')
      or (j.listing->>'deadline')::date < (sync_time at time zone 'Europe/Amsterdam')::date
      or left(j.listing->>'last_verified',10)::date < (sync_time at time zone 'Europe/Amsterdam')::date - 7
    ) and not exists (select 1 from jsonb_array_elements(feed->'jobs') as items(item) where item->>'id'=j.id);
end;
$$;
revoke all on function public.publish_job_snapshot(jsonb) from public, anon, authenticated;
grant execute on function public.publish_job_snapshot(jsonb) to service_role;
