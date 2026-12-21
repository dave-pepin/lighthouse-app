import { createClient } from "@/lib/supabase/server";
import { normalizeFilters, filtersToRpcArgs } from "@/lib/contacts";
import ContactsClient from "./ContactsClient";
import { todayCentral } from "@/lib/callRhythm";

// The agent's own contacts: past clients and sphere (replacing Cloze). All
// filtering runs in the search_contacts() database function — see
// add-contacts-migration.sql — so the page only ever loads one page of rows.
const PAGE_SIZE = 50;

export default async function ContactsPage({ searchParams }) {
  const supabase = await createClient();
  const params = await searchParams;
  const filters = normalizeFilters(params || {});
  const currentPage = Math.max(1, parseInt(params?.page, 10) || 1);

  const today = todayCentral();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const [{ data: result, error }, { data: tags }, { data: groups }, { data: due }, { data: me }] = await Promise.all([
    supabase.rpc("search_contacts", filtersToRpcArgs(filters, { limit: PAGE_SIZE, offset: (currentPage - 1) * PAGE_SIZE })),
    supabase.from("contact_tags").select("id, name, type, call_every_days, contact_tag_links(count)").order("name"),
    supabase.from("contact_groups").select("id, name, filters").order("name"),
    supabase.rpc("my_call_schedule"),
    supabase.from("users").select("emails_paused_until").eq("id", user?.id).maybeSingle(),
  ]);

  const tagList = (tags || []).map((t) => ({
    id: t.id,
    name: t.name,
    type: t.type,
    count: t.contact_tag_links?.[0]?.count ?? 0,
    callEveryDays: t.call_every_days,
  }));

  return (
    <ContactsClient
      filters={filters}
      rows={result?.rows || []}
      total={result?.total || 0}
      loadError={error ? "Couldn't load your contacts. Refresh to try again." : ""}
      currentPage={currentPage}
      pageSize={PAGE_SIZE}
      tags={tagList}
      groups={groups || []}
      callSchedule={due || []}
      emailsPausedUntil={me?.emails_paused_until && me.emails_paused_until >= today ? me.emails_paused_until : null}
      today={today}
    />
  );
}
