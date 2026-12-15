import { notFound } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import ContactDetailClient from "./ContactDetailClient";

export default async function ContactPage({ params }) {
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const supabase = await createClient();

  const [{ data: contact }, { data: links }, { data: notes }, { data: allTags }] = await Promise.all([
    supabase.from("contacts").select("*").eq("id", id).maybeSingle(),
    supabase.from("contact_tag_links").select("contact_tags(id, name, type)").eq("contact_id", id),
    supabase.from("contact_notes").select("id, body, created_at").eq("contact_id", id).order("created_at", { ascending: false }),
    supabase.from("contact_tags").select("name").order("name"),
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

  return (
    <ContactDetailClient
      contact={contact}
      tags={tags}
      notes={notes || []}
      journey={journey}
      tagSuggestions={(allTags || []).map((t) => t.name)}
    />
  );
}
