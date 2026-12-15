import Link from "next/link";
import { ChevronLeft } from "lucide-react";
import ImportClient from "./ImportClient";

export default function ImportContactsPage() {
  return (
    <div style={{ maxWidth: 900, margin: "0 auto", padding: "36px 32px 60px" }}>
      <Link href="/contacts" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 13, color: "var(--lh-slate)", textDecoration: "none" }}>
        <ChevronLeft size={15} /> Contacts
      </Link>
      <h1 className="lh-display" style={{ fontSize: 26, fontWeight: 600, margin: "10px 0 4px" }}>
        Import contacts
      </h1>
      <p style={{ fontSize: 14, color: "var(--lh-slate)", margin: "0 0 18px", lineHeight: 1.5 }}>
        Upload a CSV file. Anyone who matches a contact you already have by email or phone is merged into it: blank
        fields get filled in and nothing already filled in is changed. Importing the same file twice won&apos;t
        create duplicates.
      </p>
      <ImportClient />
    </div>
  );
}
