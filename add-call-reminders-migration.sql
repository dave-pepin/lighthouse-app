-- Run this in the Supabase SQL Editor, after the other contacts migrations.
-- Call reminders: how often to call each contact, who's due, and a private
-- calendar feed (app/api/calendar/[token]) that Apple Calendar subscribes to.
--
-- Rhythm: a tag can carry a rule (contact_tags.call_every_days, e.g. sphere
-- = 30); a contact can override it (contacts.call_every_days: a number of
-- days, or 0 for "don't remind me"). With several tagged rules, the most
-- frequent wins.
--
-- Due date: last_contacted_at + rhythm (scheduled_on), rolled forward to
-- today when overdue (due_on); days overdue count from scheduled_on. Catch-up: someone already overdue when their rule started is
-- not due all at once; they're spread evenly across one cycle after the
-- rule's start date (a stable hash of the contact id picks the day), so
-- turning on "past clients every 3 months" doesn't put 350 calls on day one.
-- A rhythm set on one contact isn't spread: they're due from the day it's set.
-- Calls never land on a weekend: Saturday moves back to Friday, Sunday to
-- Monday, and the catch-up spread counts business days only.
--
-- Values are assigned with ":= (select ...)" on purpose: the SQL Editor
-- mistakes the usual form for creating a new table.

alter table contact_tags add column if not exists call_every_days int check (call_every_days is null or call_every_days between 1 and 730);
alter table contact_tags add column if not exists call_rule_since date;
alter table contacts add column if not exists call_every_days int check (call_every_days is null or call_every_days between 0 and 730);
alter table contacts add column if not exists call_rhythm_since date;
alter table users add column if not exists calendar_token uuid unique;

-- Each contact's rhythm and next call date, for one agent. Internal: called
-- by my_call_schedule() below (the app) and by the calendar feed (service role).
-- p_days business days after p_start (Monday to Friday). A weekend start
-- counts from the Monday after it. add_business_days(Fri, 1) = Mon.
create or replace function add_business_days(p_start date, p_days int)
returns date
language sql
immutable
set search_path = public
as $$
  with s as (
    select p_start + case extract(isodow from p_start) when 6 then 2 when 7 then 1 else 0 end as d
  )
  select d - (extract(isodow from d)::int - 1) + ((extract(isodow from d)::int - 1 + p_days) / 5) * 7 + ((extract(isodow from d)::int - 1 + p_days) % 5)
  from s
$$;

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
  due_on date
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
      c.call_every_days is not null as is_override
    from contacts c
    left join tag_rules r on r.contact_id = c.id and r.rn = 1
    where c.agent_id = p_agent
  ),
  scheduled as (
    select *,
      case
        when last_contacted_at is not null and last_contacted_at + every_days >= since then last_contacted_at + every_days
        when is_override then since
        -- catch-up: a stable business day within the first cycle
        else add_business_days(since, abs(hashtext(id::text)) % greatest(1, (every_days * 5) / 7))
      end as scheduled_on
    from rhythm
    where every_days is not null
  )
  -- Business days only: a call that would land on a Saturday moves back to
  -- Friday, one on a Sunday to Monday.
  , weekday as (
    select *, scheduled_on + case extract(isodow from scheduled_on) when 6 then -1 when 7 then 1 else 0 end as business_on
    from scheduled
  )
  select id, first_name, last_name, phone, email, every_days, rhythm_from, last_contacted_at,
    business_on as scheduled_on,
    greatest(current_date, business_on) as due_on
  from weekday
$$;

revoke all on function call_schedule(uuid) from public, anon, authenticated;
grant execute on function call_schedule(uuid) to service_role;

-- The signed-in agent's schedule, optionally only what's due on or before
-- p_until (today = what's due now, overdue included).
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
  due_on date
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

-- The weekday call email (app/api/cron/send-call-digest): on by default,
-- and the date it last went out so a repeat trigger can't send it twice.
alter table users add column if not exists call_digest_enabled boolean not null default true;
alter table users add column if not exists last_call_digest_sent_on date;

-- "Pause reminder emails until ..." in Settings (sick days, vacations): the
-- weekday call email and the Friday anniversary email both skip an agent
-- through this date, then start again on their own.
alter table users add column if not exists emails_paused_until date;
