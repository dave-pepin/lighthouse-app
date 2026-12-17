import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ContactDetailClient from "./ContactDetailClient";
import { todayCentral } from "@/lib/callRhythm";

export default async function ContactPage({ params }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();

  const [{ data: contact }, { data: links }, { data: notes }, { data: allTags }, { data: callSchedule }] = await Promise.all([
    supabase.from("contacts").select("*").eq("id", id).maybeSingle(),
    supabase.from("contact_tag_links").select("contact_tags(id, name, type, call_every_days)").eq("contact_id", id),
    supabase.from("contact_notes").select("id, body, created_at").eq("contact_id", id).order("created_at", { ascending: false }),
    supabase.from("contact_tags").select("id, name, type").order("name"),
    supabase.rpc("my_call_schedule").eq("contact_id", id).maybeSingle(),
  ]);

  // RLS hides other agents' contacts, so "not yours" and "doesn't exist" look the same.
  if (!contact) notFound();

  let journey = null;
  if (contact.journey_id) {
    const { data } = await supabase.from("journeys").select("id, role, property_address").eq("id", contact.journey_id).maybeSingle();
    journey = data;
  }

  const tags = (links || [])
    .map((l) => l.contact_tags)
    .filter(Boolean)
    .sort((a, b) => a.name.localeCompare(b.name));

  // The tag whose rule applies (the most frequent one), shown as the default.
  const ruled = tags.filter((t) => t.call_every_days).sort((a, b) => a.call_every_days - b.call_every_days || a.name.localeCompare(b.name));
  const callTagRule = ruled[0] ? { name: ruled[0].name, days: ruled[0].call_every_days } : null;

  return (
    <ContactDetailClient
      contact={contact}
      tags={tags}
      notes={notes || []}
      journey={journey}
      allTags={allTags || []}
      callSchedule={callSchedule || null}
      callTagRule={callTagRule}
      today={todayCentral()}
    />
  );
}
