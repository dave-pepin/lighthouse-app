-- Run this in the Supabase SQL Editor, after the other contacts migrations.
-- Adds p_missing to search_contacts(): the "Missing" filters on /contacts
-- (email, phone, address, birthday, closing). A contact matches when every
-- listed item is blank. The old signature is dropped first so the API has
-- only one search_contacts to call.

drop function if exists search_contacts(text, uuid[], text, int, int, int, date, date, text, int, int);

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
  p_offset int default 0,
  p_missing text[] default null
)
returns jsonb
language sql
stable
set search_path = public
as $$
  with q as (select nullif(btrim(p_q), '') as term, nullif(btrim(p_place), '') as place, coalesce(p_missing, '{}') as missing),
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
      and (not ('email' = any (q.missing)) or (coalesce(c.email, '') = '' and coalesce(c.email_2, '') = ''))
      and (not ('phone' = any (q.missing)) or (coalesce(c.phone, '') = '' and coalesce(c.phone_2, '') = ''))
      and (not ('address' = any (q.missing)) or coalesce(c.street, '') = '')
      and (not ('birthday' = any (q.missing)) or c.birthday_month is null)
      and (not ('closing' = any (q.missing)) or c.closing_date is null)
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

revoke all on function search_contacts(text, uuid[], text, int, int, int, date, date, text, int, int, text[]) from public, anon;
grant execute on function search_contacts(text, uuid[], text, int, int, int, date, date, text, int, int, text[]) to authenticated;
