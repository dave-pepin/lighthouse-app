import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import TagsClient from "./TagsClient";

export default async function ManageTagsPage() {
  const supabase = await createClient();
  const { data } = await supabase.from("contact_tags").select("id, name, type, contact_tag_links(count)").order("name");
  const tags = (data || []).map((t) => ({ id: t.id, name: t.name, type: t.type, count: t.contact_tag_links?.[0]?.count ?? 0 }));

  return (
    <div style={{ maxWidth: 760, margin: "0 auto", padding: "36px 32px 60px" }}>
      <Link href="/contacts" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 13, color: "var(--lh-slate)", textDecoration: "none" }}>
        <ChevronLeft size={15} /> Contacts
      </Link>
      <h1 className="lh-display" style={{ fontSize: 26, fontWeight: 600, margin: "10px 0 4px" }}>
        Manage tags
      </h1>
      <p style={{ fontSize: 14, color: "var(--lh-slate)", margin: "0 0 18px" }}>
        Rename a tag onto an existing name to merge the two. Changes apply to every contact with the tag.
      </p>
      <TagsClient tags={tags} />
    </div>
  );
}
