begin;

create table if not exists public.devotion_coaches (
  member_id uuid primary key references public.members(id) on delete cascade,
  created_at timestamptz not null default now()
);
create table if not exists public.devotion_assignments (
  member_id uuid primary key references public.members(id) on delete cascade,
  coach_id uuid not null references public.devotion_coaches(member_id),
  assigned_at timestamptz not null default now(),
  check (member_id <> coach_id)
);
create index if not exists devotion_assignments_coach_idx on public.devotion_assignments(coach_id);
create table if not exists public.devotion_entries (
  member_id uuid not null references public.members(id) on delete cascade,
  devotion_date date not null,
  reading_completed boolean not null,
  journal_completed boolean not null,
  recorded_by uuid references auth.users(id) on delete set null,
  coach_id uuid references public.members(id) on delete set null,
  updated_at timestamptz not null default now(),
  revision integer not null default 1 check (revision > 0),
  primary key (member_id, devotion_date)
);
create table if not exists public.devotion_audit (
  id bigint generated always as identity primary key,
  actor_id uuid references auth.users(id) on delete set null,
  member_id uuid,
  action text not null,
  before_value jsonb,
  after_value jsonb,
  created_at timestamptz not null default now()
);

alter table public.devotion_coaches enable row level security;
alter table public.devotion_assignments enable row level security;
alter table public.devotion_entries enable row level security;
alter table public.devotion_audit enable row level security;
revoke all on public.devotion_coaches, public.devotion_assignments,
  public.devotion_entries, public.devotion_audit from public, anon, authenticated;

create or replace function public.lc_devotion_overview(p_year integer, p_month integer)
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare a public.app_accounts%rowtype; admin_access boolean; month_start date; month_end date;
  today date := (now() at time zone 'Asia/Manila')::date; result jsonb;
begin
  select * into a from public.app_accounts where user_id=auth.uid() and status='active';
  if not found then raise exception 'Active account required' using errcode='42501'; end if;
  admin_access := public.lc_has_admin_access();
  if p_year is null or p_year not between 2000 and 2100 or p_month is null or p_month not between 1 and 12 then
    raise exception 'Choose a valid year and month';
  end if;
  month_start := make_date(p_year,p_month,1);
  month_end := (month_start + interval '1 month - 1 day')::date;
  with roster as (
    select m.id, m.member_number, concat_ws(' ',m.first_name,m.last_name) as name,
      m.status::text as status, da.coach_id, da.assigned_at,
      exists(select 1 from public.devotion_coaches c where c.member_id=m.id) as is_coach,
      exists(select 1 from public.app_accounts aa where aa.member_id=m.id and aa.status='active') as has_login,
      coalesce((da.coach_id=a.member_id and exists(select 1 from public.devotion_coaches c where c.member_id=a.member_id)),false) as can_record
    from public.members m left join public.devotion_assignments da on da.member_id=m.id
    where admin_access or m.id=a.member_id or (da.coach_id=a.member_id and exists(select 1 from public.devotion_coaches c where c.member_id=a.member_id))
  ), records as (
    select e.*,case when recorder.id is not null then concat_ws(' ',recorder.first_name,recorder.last_name)
      when aa.role='owner' then 'Owner' when aa.role='admin' then 'Administrator' else 'Former account' end as recorded_by_name
    from public.devotion_entries e join roster r on r.id=e.member_id
    left join public.app_accounts aa on aa.user_id=e.recorded_by
    left join public.members recorder on recorder.id=aa.member_id
    where e.devotion_date between month_start and least(month_end,today)
  ), annual as (
    select e.member_id, count(*) as reviewed,
      count(*) filter(where reading_completed) as reading,
      count(*) filter(where journal_completed) as journal,
      count(*) filter(where reading_completed and journal_completed) as completed
    from public.devotion_entries e join roster r on r.id=e.member_id
    where devotion_date between make_date(p_year,1,1) and least(make_date(p_year,12,31),today)
    group by e.member_id
  )
  select jsonb_build_object(
    'today',today,'can_manage',admin_access,'viewer_member_id',a.member_id,
    'is_coach',exists(select 1 from public.devotion_coaches where member_id=a.member_id),
    'roster',coalesce((select jsonb_agg(to_jsonb(r) order by lower(r.name),r.id) from roster r),'[]'::jsonb),
    'coaches',coalesce((select jsonb_agg(jsonb_build_object('id',m.id,'name',concat_ws(' ',m.first_name,m.last_name)) order by m.first_name,m.last_name)
      from public.devotion_coaches c join public.members m on m.id=c.member_id
      where admin_access or m.id=a.member_id or m.id in (select coach_id from roster)),'[]'::jsonb),
    'records',coalesce((select jsonb_agg(to_jsonb(e) order by e.devotion_date,e.member_id) from records e),'[]'::jsonb),
    'annual',coalesce((select jsonb_agg(to_jsonb(y)) from annual y),'[]'::jsonb)
  ) into result;
  return result;
end $$;

create or replace function public.lc_devotion_manage(p_action text,p_member_id uuid,p_coach_id uuid default null,p_expected_coach uuid default null)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare previous jsonb; next_value jsonb; old_coach uuid;
begin
  if not public.lc_has_admin_access() then raise exception 'Administrator access required' using errcode='42501'; end if;
  perform 1 from public.members where id=p_member_id for update;
  if not found then raise exception 'Member no longer exists'; end if;
  if p_action='enable_coach' then
    insert into public.devotion_coaches(member_id) values(p_member_id) on conflict do nothing;
    if not found then return jsonb_build_object('changed',false); end if;
    next_value := jsonb_build_object('is_coach',true);
  elsif p_action='disable_coach' then
    if exists(select 1 from public.devotion_assignments where coach_id=p_member_id) then
      raise exception 'Reassign this coach’s members before removing Life Coach status';
    end if;
    delete from public.devotion_coaches where member_id=p_member_id;
    if not found then return jsonb_build_object('changed',false); end if;
    previous := jsonb_build_object('is_coach',true);
    next_value := jsonb_build_object('is_coach',false);
  elsif p_action='assign' then
    select to_jsonb(d),d.coach_id into previous,old_coach from public.devotion_assignments d where member_id=p_member_id for update;
    if old_coach is distinct from p_expected_coach then raise exception 'Assignment changed. Refresh before saving.' using errcode='40001'; end if;
    if p_coach_id is not distinct from old_coach then return jsonb_build_object('changed',false); end if;
    if p_coach_id=p_member_id then raise exception 'Choose a different coach for this member'; end if;
    if p_coach_id is null then
      delete from public.devotion_assignments where member_id=p_member_id;
    else
      perform 1 from public.devotion_coaches where member_id=p_coach_id for key share;
      if not found then raise exception 'Selected Life Coach is no longer available'; end if;
      insert into public.devotion_assignments(member_id,coach_id) values(p_member_id,p_coach_id)
        on conflict(member_id) do update set coach_id=excluded.coach_id,assigned_at=now();
      next_value := jsonb_build_object('coach_id',p_coach_id);
    end if;
  else raise exception 'Unknown coaching action';
  end if;
  insert into public.devotion_audit(actor_id,member_id,action,before_value,after_value)
    values(auth.uid(),p_member_id,p_action,previous,next_value);
  return jsonb_build_object('changed',true);
end $$;

create or replace function public.lc_devotion_save(p_member_id uuid,p_date date,p_reading boolean,p_journal boolean,p_expected_revision integer)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare a public.app_accounts%rowtype; previous jsonb; result jsonb; version integer; assigned_coach uuid;
begin
  select * into a from public.app_accounts where user_id=auth.uid() and status='active';
  if not found then raise exception 'Active account required' using errcode='42501'; end if;
  perform 1 from public.members where id=p_member_id for update;
  if not found then raise exception 'Member no longer exists'; end if;
  select coach_id into assigned_coach from public.devotion_assignments where member_id=p_member_id;
  if not coalesce((
    a.member_id is not null and assigned_coach=a.member_id and
    exists(select 1 from public.devotion_coaches where member_id=a.member_id)
  ),false) then raise exception 'You may only record devotions for your assigned members' using errcode='42501'; end if;
  if p_date is null or p_date < date '2000-01-01' or p_date > (now() at time zone 'Asia/Manila')::date
    or p_reading is null or p_journal is null or p_expected_revision is null or p_expected_revision<0 then
    raise exception 'Choose a past or current date and both completion marks';
  end if;
  select to_jsonb(e),e.revision into previous,version from public.devotion_entries e where member_id=p_member_id and devotion_date=p_date for update;
  if coalesce(version,0)<>p_expected_revision then raise exception 'This record changed. Refresh before saving.' using errcode='40001'; end if;
  if version is not null and (previous->>'reading_completed')::boolean=p_reading and (previous->>'journal_completed')::boolean=p_journal then return previous; end if;
  insert into public.devotion_entries(member_id,devotion_date,reading_completed,journal_completed,recorded_by,coach_id)
    values(p_member_id,p_date,p_reading,p_journal,auth.uid(),assigned_coach)
    on conflict(member_id,devotion_date) do update set reading_completed=excluded.reading_completed,
      journal_completed=excluded.journal_completed,recorded_by=excluded.recorded_by,coach_id=excluded.coach_id,
      updated_at=now(),revision=public.devotion_entries.revision+1 returning to_jsonb(devotion_entries.*) into result;
  insert into public.devotion_audit(actor_id,member_id,action,before_value,after_value)
    values(auth.uid(),p_member_id,'save_marks',previous,result);
  return result;
end $$;

create or replace function public.lc_devotion_bulk_save(p_changes jsonb)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare item jsonb; saved jsonb; results jsonb := '[]'::jsonb;
begin
  if not exists(select 1 from public.app_accounts a join public.devotion_coaches c on c.member_id=a.member_id
    where a.user_id=auth.uid() and a.status='active') then
    raise exception 'Only an active linked Life Coach may record devotions' using errcode='42501';
  end if;
  if p_changes is null or jsonb_typeof(p_changes)<>'array' then raise exception 'Choose members and dates to update'; end if;
  if jsonb_array_length(p_changes) not between 1 and 1000 then raise exception 'Choose between 1 and 1000 member-days per update'; end if;
  if exists(select 1 from jsonb_array_elements(p_changes) c
    where jsonb_typeof(c)<>'object' or jsonb_typeof(c->'complete') is distinct from 'boolean'
      or jsonb_typeof(c->'member_id') is distinct from 'string'
      or jsonb_typeof(c->'devotion_date') is distinct from 'string'
      or (c->>'devotion_date') !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
      or jsonb_typeof(c->'expected_revision') is distinct from 'number'
      or (c->>'expected_revision') !~ '^(0|[1-9][0-9]{0,8})$') then
    raise exception 'Each devotion needs a member, date, completion status and current revision';
  end if;
  if exists(select 1 from jsonb_array_elements(p_changes) c group by (c->>'member_id')::uuid,(c->>'devotion_date')::date having count(*)>1) then
    raise exception 'The same member and date cannot appear twice';
  end if;
  for item in select value from jsonb_array_elements(p_changes) order by value->>'member_id',value->>'devotion_date'
  loop
    saved := public.lc_devotion_save((item->>'member_id')::uuid,(item->>'devotion_date')::date,
      (item->>'complete')::boolean,(item->>'complete')::boolean,(item->>'expected_revision')::integer);
    results := results || jsonb_build_array(saved);
  end loop;
  return jsonb_build_object('records',results,'count',jsonb_array_length(results));
end $$;
revoke all on function public.lc_devotion_bulk_save(jsonb) from public,anon;
grant execute on function public.lc_devotion_bulk_save(jsonb) to authenticated;

revoke all on function public.lc_devotion_overview(integer,integer),
  public.lc_devotion_manage(text,uuid,uuid,uuid),
  public.lc_devotion_save(uuid,date,boolean,boolean,integer) from public,anon;
grant execute on function public.lc_devotion_overview(integer,integer),
  public.lc_devotion_manage(text,uuid,uuid,uuid),
  public.lc_devotion_save(uuid,date,boolean,boolean,integer) to authenticated;

notify pgrst, 'reload schema';
commit;
