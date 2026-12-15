import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import { createClient } from "@/lib/supabase/server";
import ContactForm from "../ContactForm";

export default async function NewContactPage() {
  const supabase = await createClient();
  const { data: tags } = await supabase.from("contact_tags").select("name").order("name");

  return (
    <div style={{ maxWidth: 720, margin: "0 auto", padding: "36px 32px 60px" }}>
      <Link href="/contacts" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 13, color: "var(--lh-slate)", textDecoration: "none" }}>
        <ChevronLeft size={15} /> Contacts
      </Link>
      <h1 className="lh-display" style={{ fontSize: 26, fontWeight: 600, margin: "10px 0 18px" }}>
        Add contact
      </h1>
      <ContactForm tagSuggestions={(tags || []).map((t) => t.name)} />
    </div>
  );
}
