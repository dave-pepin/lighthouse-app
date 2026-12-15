-- Run this in the Supabase SQL Editor.
-- Functions below assign values with ":= (select ...)" on purpose. The
-- SQL Editor mistakes the usual form for creating a new table and splices
-- a row-level-security line into the function body, which breaks it.
-- Contacts: a searchable list of past clients and sphere, replacing Cloze.
-- Unlike Journeys (agency-scoped), contacts are private to the agent who
-- owns them: every row carries agent_id and every policy is
-- agent_id = auth.uid(). Delegates and agency owners do not see another
-- agent's contacts, and clients never reach these tables.
--
-- Also adds:
--   * auto-add from Journeys: a trigger on journeys creates or fills in a
--     contact when a Journey gets a closing date or is cancelled (see
--     upsert_contact_from_journey below), plus a one-time backfill at the end
--   * search_contacts(): the search + filters behind /contacts
--   * import_contacts(): the CSV import, one chunk of rows per call
--   * users.anniversary_digest_enabled / last_anniversary_digest_sent_at for
--     the Friday home anniversary email (app/api/cron/send-anniversary-digest)

-- ---------------------------------------------------------------- tables

create table contacts (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references users(id) on delete cascade,
  first_name text not null,
  last_name text,
  phone text,
  phone_2 text,
  email text,
  email_2 text,
  street text,
  city text,
  state text,
  zip text,
  closing_date date,
  anniversary_date date,
  birthday_month smallint check (birthday_month between 1 and 12),
  birthday_day smallint check (birthday_day between 1 and 31),
  birthday_year smallint,
  spouse_name text,
  kids text,
  last_contacted_at date,
  journey_id uuid unique references journeys(id) on delete set null,
  source text not null default 'manual' check (source in ('manual', 'import', 'journey')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index contacts_agent_id_idx on contacts (agent_id);
create index contacts_agent_email_idx on contacts (agent_id, lower(email));
create index contacts_agent_last_name_idx on contacts (agent_id, lower(last_name));

create table contact_tags (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references users(id) on delete cascade,
  name text not null,
  type text check (type in ('sport', 'team', 'activity')),
  created_at timestamptz not null default now()
);

create unique index contact_tags_agent_name_idx on contact_tags (agent_id, lower(name));

create table contact_tag_links (
  contact_id uuid not null references contacts(id) on delete cascade,
  tag_id uuid not null references contact_tags(id) on delete cascade,
  primary key (contact_id, tag_id)
);

create index contact_tag_links_tag_id_idx on contact_tag_links (tag_id);

create table contact_notes (
  id uuid primary key default gen_random_uuid(),
  contact_id uuid not null references contacts(id) on delete cascade,
  agent_id uuid not null references users(id) on delete cascade,
  body text not null,
  created_at timestamptz not null default now()
);

create index contact_notes_contact_id_idx on contact_notes (contact_id, created_at desc);

create table contact_groups (
  id uuid primary key default gen_random_uuid(),
  agent_id uuid not null references users(id) on delete cascade,
  name text not null,
  filters jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index contact_groups_agent_id_idx on contact_groups (agent_id);

alter table users add column if not exists anniversary_digest_enabled boolean not null default true;
alter table users add column if not exists last_anniversary_digest_sent_at timestamptz;

-- ---------------------------------------------------------------- RLS

alter table contacts enable row level security;
alter table contact_tags enable row level security;
alter table contact_tag_links enable row level security;
alter table contact_notes enable row level security;
alter table contact_groups enable row level security;

create policy agents_own_contacts on contacts for all using (agent_id = auth.uid()) with check (agent_id = auth.uid());
create policy agents_own_contact_tags on contact_tags for all using (agent_id = auth.uid()) with check (agent_id = auth.uid());
create policy agents_own_contact_notes on contact_notes for all using (agent_id = auth.uid()) with check (agent_id = auth.uid() and contact_id in (select id from contacts where agent_id = auth.uid()));
create policy agents_own_contact_groups on contact_groups for all using (agent_id = auth.uid()) with check (agent_id = auth.uid());
create policy agents_own_contact_tag_links on contact_tag_links for all using (contact_id in (select id from contacts where agent_id = auth.uid())) with check (contact_id in (select id from contacts where agent_id = auth.uid()) and tag_id in (select id from contact_tags where agent_id = auth.uid()));

-- ---------------------------------------------------------------- helpers

-- Last 10 digits of a phone number, so "+1 (712) 555-0100" and
-- "712.555.0100" compare equal. Null when there aren't 10 digits.
create or replace function phone_key(p text)
returns text
language sql
immutable
as $$ select case when length(regexp_replace(coalesce(p, ''), '\D', '', 'g')) >= 10 then right(regexp_replace(p, '\D', '', 'g'), 10) end $$;

-- The agent's existing contact with any of these emails or phones, if one.
create or replace function find_duplicate_contact(p_agent uuid, p_emails text[], p_phones text[])
returns uuid
language sql
stable
as $$
  select c.id from contacts c
  where c.agent_id = p_agent
    and (
      (lower(c.email) = any (select lower(e) from unnest(p_emails) e where coalesce(e, '') <> ''))
      or (lower(c.email_2) = any (select lower(e) from unnest(p_emails) e where coalesce(e, '') <> ''))
      or (phone_key(c.phone) = any (select phone_key(p) from unnest(p_phones) p where phone_key(p) is not null))
      or (phone_key(c.phone_2) = any (select phone_key(p) from unnest(p_phones) p where phone_key(p) is not null))
    )
  order by c.created_at
  limit 1
$$;

create or replace function contacts_touch_updated_at()
returns trigger
language plpgsql
as $$ begin new.updated_at := now(); return new; end $$;

create trigger contacts_updated_at before update on contacts for each row execute function contacts_touch_updated_at();

-- A new note counts as contact: move last_contacted_at forward.
create or replace function contact_notes_bump_last_contacted()
returns trigger
language plpgsql
as $$
begin
  update contacts set last_contacted_at = greatest(coalesce(last_contacted_at, '1900-01-01'), new.created_at::date) where id = new.contact_id;
  return new;
end $$;

create trigger contact_notes_last_contacted after insert on contact_notes for each row execute function contact_notes_bump_last_contacted();

-- Get-or-create a tag by name (case-insensitive), for one agent.
create or replace function contact_tag_id(p_agent uuid, p_name text, p_type text default null)
returns uuid
language plpgsql
as $$
declare
  v_id uuid;
  v_name text := btrim(p_name);
begin
  if v_name is null or v_name = '' then return null; end if;
  v_id := (select t.id from contact_tags t where t.agent_id = p_agent and lower(t.name) = lower(v_name) limit 1);
  if v_id is null then
    insert into contact_tags (agent_id, name, type) values (p_agent, v_name, nullif(p_type, '')) returning id into v_id;
  elsif p_type is not null and p_type <> '' then
    update contact_tags set type = p_type where id = v_id and type is null;
  end if;
  return v_id;
end $$;

-- ---------------------------------------------------------------- auto-add from Journeys

-- Called by the journeys trigger below and by the backfill at the end.
-- Closed Journey: create the contact, or fill in the blanks on the one
-- already there (matched by Journey link, then email, then phone) — never
-- overwrites anything already filled in. Cancelled Journey: add the client
-- only when they aren't already a contact.
-- Address and anniversary only come from a closed Buying Journey: for a
-- seller the property is the home they left, and for a cancelled Journey
-- they never moved in.
-- security definer because it runs from a trigger on an update an agency
-- teammate or delegate may have made, and the contact belongs to the
-- Journey's own agent (journeys.agent_id), not whoever saved the change.
create or replace function upsert_contact_from_journey(p_journey_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  j journeys%rowtype;
  v_id uuid;
  v_first text;
  v_last text;
  v_closed boolean;
  v_home boolean;
  v_tag_id uuid;
begin
  j := (select jr from journeys jr where jr.id = p_journey_id);
  if j.id is null or j.agent_id is null or coalesce(btrim(j.client_name), '') = '' then return null; end if;

  v_closed := j.closed_at is not null and not coalesce(j.cancelled, false);
  if not v_closed and not coalesce(j.cancelled, false) then return null; end if;
  v_home := v_closed and j.role = 'Buying';

  v_id := (select c.id from contacts c where c.journey_id = j.id);
  if v_id is null then
    v_id := find_duplicate_contact(j.agent_id, array[j.client_email, j.client_email_2], array[j.client_phone, j.client_phone_2]);
  end if;

  if v_id is not null then
    if not v_closed then return v_id; end if;
    update contacts set
      journey_id = coalesce(journey_id, case when not exists (select 1 from contacts where journey_id = j.id) then j.id end),
      phone = coalesce(phone, nullif(j.client_phone, '')),
      phone_2 = coalesce(phone_2, nullif(j.client_phone_2, '')),
      email = coalesce(email, nullif(j.client_email, '')),
      email_2 = coalesce(email_2, nullif(j.client_email_2, '')),
      street = coalesce(street, case when v_home then nullif(j.property_address, '') end),
      closing_date = coalesce(closing_date, j.closed_at),
      anniversary_date = coalesce(anniversary_date, case when v_home then j.closed_at end)
    where id = v_id;
  else
    -- "Bruce and Diane Brinkman" -> first "Bruce and Diane", last "Brinkman"
    if position(' ' in btrim(j.client_name)) > 0 then
      v_first := btrim(regexp_replace(btrim(j.client_name), '\s+\S+$', ''));
      v_last := substring(btrim(j.client_name) from '\S+$');
    else
      v_first := btrim(j.client_name);
    end if;
    insert into contacts (agent_id, first_name, last_name, phone, phone_2, email, email_2, street, closing_date, anniversary_date, journey_id, source)
    values (j.agent_id, v_first, v_last, nullif(j.client_phone, ''), nullif(j.client_phone_2, ''), nullif(j.client_email, ''), nullif(j.client_email_2, ''),
            case when v_home then nullif(j.property_address, '') end, case when v_closed then j.closed_at end, case when v_home then j.closed_at end, j.id, 'journey')
    returning id into v_id;
  end if;

  if v_closed then
    v_tag_id := contact_tag_id(j.agent_id, 'past client');
    insert into contact_tag_links (contact_id, tag_id) values (v_id, v_tag_id) on conflict do nothing;
  end if;
  return v_id;
end $$;

revoke all on function upsert_contact_from_journey(uuid) from public, anon, authenticated;

create or replace function journeys_add_contact()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.closed_at is not null and (tg_op = 'INSERT' or old.closed_at is distinct from new.closed_at))
     or (coalesce(new.cancelled, false) and (tg_op = 'INSERT' or not coalesce(old.cancelled, false))) then
    perform upsert_contact_from_journey(new.id);
  end if;
  return new;
end $$;

create trigger journeys_add_contact after insert or update of closed_at, cancelled on journeys for each row execute function journeys_add_contact();

-- ---------------------------------------------------------------- search

-- Everything the /contacts list filters on, in one call. security invoker
-- (the default), so RLS limits it to the caller's own contacts.
-- p_tag_mode: 'any' = has at least one of p_tag_ids, 'all' = has every one.
-- Returns {"total": n, "rows": [contact + "tags": [{id,name,type}]]}.
create or replace function search_contacts(
  p_q text default null,
  p_tag_ids uuid[] default null,
  p_tag_mode text default 'any',
  p_birthday_month int default null,
  p_anniversary_month int default null,
  p_not_contacted_months int default null,
  p_closed_from date default null,
  p_closed_to date default null,
  p_place text default null,
  p_limit int default 50,
  p_offset int default 0
)
returns jsonb
language sql
stable
as $$
  with q as (select nullif(btrim(p_q), '') as term, nullif(btrim(p_place), '') as place),
  matched as (
    select c.* from contacts c, q
    where c.agent_id = auth.uid()
      and (q.term is null
        or concat_ws(' ', c.first_name, c.last_name, c.first_name || ' ' || c.last_name, c.email, c.email_2, c.street, c.city, c.state, c.zip, c.spouse_name, c.kids) ilike '%' || q.term || '%'
        or (phone_key(q.term) is not null and phone_key(q.term) in (phone_key(c.phone), phone_key(c.phone_2)))
        or exists (select 1 from contact_tag_links l join contact_tags t on t.id = l.tag_id where l.contact_id = c.id and t.name ilike '%' || q.term || '%')
        or exists (select 1 from contact_notes n where n.contact_id = c.id and n.body ilike '%' || q.term || '%'))
      and (coalesce(cardinality(p_tag_ids), 0) = 0
        or (p_tag_mode = 'all' and (select count(distinct l.tag_id) from contact_tag_links l where l.contact_id = c.id and l.tag_id = any (p_tag_ids)) = cardinality(p_tag_ids))
        or (p_tag_mode <> 'all' and exists (select 1 from contact_tag_links l where l.contact_id = c.id and l.tag_id = any (p_tag_ids))))
      and (p_birthday_month is null or c.birthday_month = p_birthday_month)
      and (p_anniversary_month is null or extract(month from c.anniversary_date) = p_anniversary_month)
      and (p_not_contacted_months is null or c.last_contacted_at is null or c.last_contacted_at < (current_date - make_interval(months => p_not_contacted_months)))
      and (p_closed_from is null or c.closing_date >= p_closed_from)
      and (p_closed_to is null or c.closing_date <= p_closed_to)
      and (q.place is null or c.city ilike q.place || '%' or c.zip like q.place || '%')
  ),
  page as (
    select * from matched order by lower(coalesce(last_name, '')), lower(first_name) limit greatest(p_limit, 0) offset greatest(p_offset, 0)
  )
  select jsonb_build_object(
    'total', (select count(*) from matched),
    'rows', coalesce((
      select jsonb_agg(to_jsonb(p) || jsonb_build_object('tags', coalesce((
        select jsonb_agg(jsonb_build_object('id', t.id, 'name', t.name, 'type', t.type) order by lower(t.name))
        from contact_tag_links l join contact_tags t on t.id = l.tag_id where l.contact_id = p.id), '[]'::jsonb))
        order by lower(coalesce(p.last_name, '')), lower(p.first_name))
      from page p), '[]'::jsonb)
  )
$$;

-- ---------------------------------------------------------------- import

-- One chunk of CSV rows (a JSON array of objects keyed by the column names
-- of the prepared import file) for the signed-in agent. Each row either
-- merges into an existing contact (same email or phone: blanks filled in,
-- nothing overwritten, tags added) or becomes a new one. Rows with no first
-- or last name are skipped. Returns {"added", "merged", "skipped":[{row, reason}]}.
-- "tags" is "a; b; c"; "interest_tags" is "football (sport); Chiefs (team)",
-- used only to set each tag's type. "birthday" is "MM-DD" or "YYYY-MM-DD".
create or replace function import_contacts(p_rows jsonb)
returns jsonb
language plpgsql
as $$
declare
  v_agent uuid := auth.uid();
  r jsonb;
  v_idx int := 0;
  v_id uuid;
  v_first text;
  v_last text;
  v_bday text;
  v_bm smallint;
  v_bd smallint;
  v_by smallint;
  v_closing date;
  v_anniv date;
  v_contacted date;
  v_prev_contacted date;
  v_tag text;
  v_tag_id uuid;
  v_types jsonb;
  v_m text[];
  v_added int := 0;
  v_merged int := 0;
  v_skipped jsonb := '[]'::jsonb;
begin
  if v_agent is null or not exists (select 1 from users where id = v_agent) then
    raise exception 'Not signed in as an agent.';
  end if;

  for r in select * from jsonb_array_elements(p_rows) loop
    v_idx := v_idx + 1;
    begin
      v_first := nullif(btrim(r->>'first_name'), '');
      v_last := nullif(btrim(r->>'last_name'), '');
      if v_first is null and v_last is null then
        v_skipped := v_skipped || jsonb_build_object('row', coalesce((r->>'_row')::int, v_idx), 'reason', 'No name');
        continue;
      end if;
      if v_first is null then v_first := v_last; v_last := null; end if;

      v_bday := nullif(btrim(r->>'birthday'), '');
      v_bm := null; v_bd := null; v_by := null;
      if v_bday ~ '^\d{4}-\d{2}-\d{2}$' then
        v_by := substr(v_bday, 1, 4)::smallint; v_bm := substr(v_bday, 6, 2)::smallint; v_bd := substr(v_bday, 9, 2)::smallint;
      elsif v_bday ~ '^\d{1,2}-\d{1,2}$' then
        v_bm := split_part(v_bday, '-', 1)::smallint; v_bd := split_part(v_bday, '-', 2)::smallint;
      end if;
      if v_bm not between 1 and 12 or v_bd not between 1 and 31 then v_bm := null; v_bd := null; v_by := null; end if;

      v_closing := case when coalesce(r->>'closing_date', '') ~ '^\d{4}-\d{2}-\d{2}$' then (r->>'closing_date')::date end;
      v_anniv := case when coalesce(r->>'anniversary_date', '') ~ '^\d{4}-\d{2}-\d{2}$' then (r->>'anniversary_date')::date else v_closing end;
      v_contacted := case when coalesce(r->>'last_contacted', '') ~ '^\d{4}-\d{2}-\d{2}$' then (r->>'last_contacted')::date end;

      v_id := find_duplicate_contact(v_agent,
        array[r->>'email', r->>'email_2'],
        array[r->>'phone', r->>'phone_2']);

      if v_id is null then
        insert into contacts (agent_id, first_name, last_name, phone, phone_2, email, email_2, street, city, state, zip,
          closing_date, anniversary_date, birthday_month, birthday_day, birthday_year, spouse_name, kids, last_contacted_at, source)
        values (v_agent, v_first, v_last, nullif(btrim(r->>'phone'), ''), nullif(btrim(r->>'phone_2'), ''),
          nullif(btrim(r->>'email'), ''), nullif(btrim(r->>'email_2'), ''), nullif(btrim(r->>'street'), ''),
          nullif(btrim(r->>'city'), ''), nullif(btrim(r->>'state'), ''), nullif(btrim(r->>'zip'), ''),
          v_closing, v_anniv, v_bm, v_bd, v_by, nullif(btrim(r->>'spouse_name'), ''), nullif(btrim(r->>'kids'), ''), v_contacted, 'import')
        returning id into v_id;
        v_added := v_added + 1;
      else
        update contacts set
          last_name = coalesce(last_name, v_last),
          phone = coalesce(phone, nullif(btrim(r->>'phone'), '')),
          phone_2 = coalesce(phone_2, case when phone_key(r->>'phone_2') is distinct from phone_key(phone) then nullif(btrim(r->>'phone_2'), '') end),
          email = coalesce(email, nullif(btrim(r->>'email'), '')),
          email_2 = coalesce(email_2, case when lower(r->>'email_2') is distinct from lower(email) then nullif(btrim(r->>'email_2'), '') end),
          street = coalesce(street, nullif(btrim(r->>'street'), '')),
          city = coalesce(city, nullif(btrim(r->>'city'), '')),
          state = coalesce(state, nullif(btrim(r->>'state'), '')),
          zip = coalesce(zip, nullif(btrim(r->>'zip'), '')),
          closing_date = coalesce(closing_date, v_closing),
          anniversary_date = coalesce(anniversary_date, v_anniv),
          birthday_month = coalesce(birthday_month, v_bm),
          birthday_day = case when birthday_month is null then v_bd else birthday_day end,
          birthday_year = case when birthday_month is null then v_by else birthday_year end,
          spouse_name = coalesce(spouse_name, nullif(btrim(r->>'spouse_name'), '')),
          kids = coalesce(kids, nullif(btrim(r->>'kids'), '')),
          last_contacted_at = greatest(last_contacted_at, v_contacted)
        where id = v_id;
        v_merged := v_merged + 1;
      end if;

      -- tag types from "football (sport); Chiefs (team)"
      v_types := '{}'::jsonb;
      foreach v_tag in array string_to_array(coalesce(r->>'interest_tags', ''), ';') loop
        v_m := regexp_match(btrim(v_tag), '^(.*)\s+\((sport|team|activity)\)$');
        if v_m is not null then v_types := v_types || jsonb_build_object(lower(btrim(v_m[1])), v_m[2]); end if;
      end loop;
      foreach v_tag in array string_to_array(coalesce(r->>'tags', ''), ';') loop
        if btrim(v_tag) <> '' then
          -- tag first, link second: a tag created inside the same INSERT
          -- isn't visible yet to contact_tag_links' RLS check
          v_tag_id := contact_tag_id(v_agent, btrim(v_tag), v_types->>lower(btrim(v_tag)));
          insert into contact_tag_links (contact_id, tag_id) values (v_id, v_tag_id) on conflict do nothing;
        end if;
      end loop;

      if nullif(btrim(r->>'notes'), '') is not null
         and not exists (select 1 from contact_notes where contact_id = v_id and body = btrim(r->>'notes')) then
        -- an imported note isn't a new conversation: put back the real
        -- last-contacted date that the note trigger would move to today
        v_prev_contacted := (select c.last_contacted_at from contacts c where c.id = v_id);
        insert into contact_notes (contact_id, agent_id, body) values (v_id, v_agent, btrim(r->>'notes'));
        update contacts set last_contacted_at = v_prev_contacted where id = v_id;
      end if;
    exception when others then
      v_skipped := v_skipped || jsonb_build_object('row', coalesce((r->>'_row')::int, v_idx), 'reason', sqlerrm);
    end;
  end loop;

  return jsonb_build_object('added', v_added, 'merged', v_merged, 'skipped', v_skipped);
end $$;

-- ---------------------------------------------------------------- backfill

-- Every Journey that has already closed or been cancelled, oldest first.
select upsert_contact_from_journey(id) from journeys where closed_at is not null or cancelled order by coalesce(closed_at, created_at::date);

-- ---------------------------------------------------------------- hardening

-- From Supabase's security advisor: the trigger function isn't meant to be
-- callable over the API, and every function gets a fixed search_path.
revoke all on function journeys_add_contact() from public, anon, authenticated;
alter function phone_key(text) set search_path = public;
alter function find_duplicate_contact(uuid, text[], text[]) set search_path = public;
alter function contacts_touch_updated_at() set search_path = public;
alter function contact_notes_bump_last_contacted() set search_path = public;
alter function contact_tag_id(uuid, text, text) set search_path = public;
alter function search_contacts(text, uuid[], text, int, int, int, date, date, text, int, int) set search_path = public;
alter function import_contacts(jsonb) set search_path = public;
