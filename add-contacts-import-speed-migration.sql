-- Run this in the Supabase SQL Editor, after add-contacts-migration.sql.
-- Fixes big imports timing out: see the notes in each section.
-- Indexes for the duplicate check, so it stays fast as the list grows
create index if not exists contacts_agent_email_2_idx on contacts (agent_id, lower(email_2));
create index if not exists contacts_agent_phone_key_idx on contacts (agent_id, phone_key(phone));
create index if not exists contacts_agent_phone_2_key_idx on contacts (agent_id, phone_key(phone_2));

-- One indexed lookup per email/phone column instead of a scan of every contact.
create or replace function find_duplicate_contact(p_agent uuid, p_emails text[], p_phones text[])
returns uuid
language sql
stable
set search_path = public
as $$
  with e as (select distinct lower(x) v from unnest(p_emails) x where coalesce(x, '') <> ''),
  p as (select distinct phone_key(x) v from unnest(p_phones) x where phone_key(x) is not null),
  hits as (
    select c.id, c.created_at from contacts c join e on lower(c.email) = e.v where c.agent_id = p_agent
    union all
    select c.id, c.created_at from contacts c join e on lower(c.email_2) = e.v where c.agent_id = p_agent
    union all
    select c.id, c.created_at from contacts c join p on phone_key(c.phone) = p.v where c.agent_id = p_agent
    union all
    select c.id, c.created_at from contacts c join p on phone_key(c.phone_2) = p.v where c.agent_id = p_agent
  )
  select id from hits order by created_at limit 1
$$;

-- Row-level security checks that look up one contact or tag by id instead
-- of building the agent's whole list for every row written. (select
-- auth.uid()) is evaluated once per statement, not once per row.
drop policy if exists agents_own_contacts on contacts;
drop policy if exists agents_own_contact_tags on contact_tags;
drop policy if exists agents_own_contact_notes on contact_notes;
drop policy if exists agents_own_contact_groups on contact_groups;
drop policy if exists agents_own_contact_tag_links on contact_tag_links;
create policy agents_own_contacts on contacts for all using (agent_id = (select auth.uid())) with check (agent_id = (select auth.uid()));
create policy agents_own_contact_tags on contact_tags for all using (agent_id = (select auth.uid())) with check (agent_id = (select auth.uid()));
create policy agents_own_contact_groups on contact_groups for all using (agent_id = (select auth.uid())) with check (agent_id = (select auth.uid()));
create policy agents_own_contact_notes on contact_notes for all using (agent_id = (select auth.uid())) with check (agent_id = (select auth.uid()) and exists (select 1 from contacts c where c.id = contact_id and c.agent_id = (select auth.uid())));
create policy agents_own_contact_tag_links on contact_tag_links for all using (exists (select 1 from contacts c where c.id = contact_id and c.agent_id = (select auth.uid()))) with check (exists (select 1 from contacts c where c.id = contact_id and c.agent_id = (select auth.uid())) and exists (select 1 from contact_tags t where t.id = tag_id and t.agent_id = (select auth.uid())));

-- The import runs as the function's owner (security definer). With RLS in
-- the way, Postgres can't use the phone/email indexes for the duplicate
-- check (phone_key isn't leakproof), so each row scanned every contact and
-- big imports hit the 8-second statement timeout. It is still scoped to
-- the caller: v_agent is auth.uid(), checked to be an agent, and every
-- row it reads or writes is filtered to that agent_id.
alter function import_contacts(jsonb) security definer;
revoke all on function import_contacts(jsonb) from public, anon;
grant execute on function import_contacts(jsonb) to authenticated;

-- Internal helpers: called only from the functions above, never over the API.
revoke all on function find_duplicate_contact(uuid, text[], text[]) from public, anon, authenticated;
revoke all on function contact_tag_id(uuid, text, text) from public, anon, authenticated;

analyze contacts;
analyze contact_tags;
analyze contact_tag_links;
analyze contact_notes;
