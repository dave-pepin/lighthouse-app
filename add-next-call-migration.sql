-- Run this in the Supabase SQL Editor, after add-call-reminders-migration.sql.
-- "Schedule next call": a one-time date on a contact (contacts.next_call_on)
-- that takes the place of their usual rhythm for one call. It counts until
-- they're contacted on or after that date; then their tag rhythm (or their
-- own) carries on as before. It works for anyone, including contacts with
-- no rhythm or "No reminders". call_schedule() now also returns "booked":
-- true when the date shown is one the agent picked.

alter table contacts add column if not exists next_call_on date;

drop function if exists my_call_schedule(date);
drop function if exists call_schedule(uuid);

create or replace function call_schedule(p_agent uuid)
returns table (
  contact_id uuid,
  first_name text,
  last_name text,
  phone text,
  email text,
  every_days int,
  rhythm_from text,
  last_contacted_at date,
  scheduled_on date,
  due_on date,
  booked boolean
)
language sql
stable
security definer
set search_path = public
as $$
  with tag_rules as (
    select l.contact_id, t.call_every_days as every_days, t.name, t.call_rule_since as since,
           row_number() over (partition by l.contact_id order by t.call_every_days, lower(t.name)) as rn
    from contact_tag_links l join contact_tags t on t.id = l.tag_id
    where t.agent_id = p_agent and t.call_every_days is not null
  ),
  rhythm as (
    select c.id, c.first_name, c.last_name, c.phone, c.email, c.last_contacted_at, c.created_at,
      case when c.call_every_days is not null then nullif(c.call_every_days, 0) else r.every_days end as every_days,
      case when c.call_every_days is not null then 'set on this contact' else r.name end as rhythm_from,
      case when c.call_every_days is not null then coalesce(c.call_rhythm_since, current_date) else coalesce(r.since, current_date) end as since,
      c.call_every_days is not null as is_override,
      -- a picked date counts until they've been contacted on or after it
      case when c.next_call_on is not null and (c.last_contacted_at is null or c.last_contacted_at < c.next_call_on)
           then c.next_call_on end as booked_on
    from contacts c
    left join tag_rules r on r.contact_id = c.id and r.rn = 1
    where c.agent_id = p_agent
  ),
  scheduled as (
    select *,
      case
        when booked_on is not null then booked_on
        when last_contacted_at is not null and last_contacted_at + every_days >= since then last_contacted_at + every_days
        when is_override then since
        else add_business_days(since, abs(hashtext(id::text)) % greatest(1, (every_days * 5) / 7))
      end as scheduled_on
    from rhythm
    where every_days is not null or booked_on is not null
  ),
  weekday as (
    select *, scheduled_on + case extract(isodow from scheduled_on) when 6 then -1 when 7 then 1 else 0 end as business_on
    from scheduled
  )
  select id, first_name, last_name, phone, email, every_days, rhythm_from, last_contacted_at,
    business_on as scheduled_on,
    greatest(current_date, business_on) as due_on,
    booked_on is not null as booked
  from weekday
$$;

revoke all on function call_schedule(uuid) from public, anon, authenticated;
grant execute on function call_schedule(uuid) to service_role;

create or replace function my_call_schedule(p_until date default null)
returns table (
  contact_id uuid,
  first_name text,
  last_name text,
  phone text,
  email text,
  every_days int,
  rhythm_from text,
  last_contacted_at date,
  scheduled_on date,
  due_on date,
  booked boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select * from call_schedule(auth.uid()) s
  where p_until is null or s.due_on <= p_until
  order by s.due_on, lower(coalesce(s.last_name, '')), lower(s.first_name)
$$;

revoke all on function my_call_schedule(date) from public, anon;
grant execute on function my_call_schedule(date) to authenticated;
