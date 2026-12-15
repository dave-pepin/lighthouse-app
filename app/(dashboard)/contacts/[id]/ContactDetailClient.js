"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronLeft, Pencil, Trash2, X, Plus, Phone, Mail, CalendarCheck, ExternalLink } from "lucide-react";
import { fullName, formatBirthday, formatDate, formatPhone } from "@/lib/contacts";
import { runAction, fireAction } from "@/lib/runAction";
import { addContactTag, removeContactTag, addContactNote, deleteContactNote, deleteContact, markContactedToday } from "../actions";
import ContactForm from "../ContactForm";
import {
  cardStyle,
  inputStyle,
  labelStyle,
  primaryButtonStyle,
  secondaryButtonStyle,
  linkButtonStyle,
  mutedStyle,
  errorStyle,
  tagChipStyle,
  TAG_TYPE_LABELS,
} from "../ui";

function Field({ label, children }) {
  if (!children) return null;
  return (
    <div style={{ marginBottom: 10 }}>
      <div style={{ ...mutedStyle, fontSize: 11.5, fontWeight: 600, textTransform: "uppercase", letterSpacing: 0.4 }}>{label}</div>
      <div style={{ fontSize: 14, color: "var(--lh-navy)", marginTop: 2, whiteSpace: "pre-wrap" }}>{children}</div>
    </div>
  );
}

function yearsSince(dateString) {
  if (!dateString) return null;
  const [y, m, d] = dateString.split("-").map(Number);
  const now = new Date();
  let years = now.getFullYear() - y;
  if (now.getMonth() + 1 < m || (now.getMonth() + 1 === m && now.getDate() < d)) years -= 1;
  return years;
}

export default function ContactDetailClient({ contact: c, tags, notes, journey, tagSuggestions }) {
  const router = useRouter();
  const [editing, setEditing] = useState(false);
  const [tagText, setTagText] = useState("");
  const [noteText, setNoteText] = useState("");
  const [error, setError] = useState("");
  const [isPending, startTransition] = useTransition();

  const handleAddTag = async (e) => {
    e.preventDefault();
    if (!tagText.trim()) return;
    setError("");
    try {
      await runAction(addContactTag(c.id, tagText));
      setTagText("");
      router.refresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleAddNote = async (e) => {
    e.preventDefault();
    setError("");
    try {
      await runAction(addContactNote(c.id, noteText));
      setNoteText("");
      router.refresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const handleDelete = async () => {
    if (!confirm(`Delete ${fullName(c)}? Their notes and tags go with them. This can't be undone.`)) return;
    try {
      await runAction(deleteContact(c.id));
      router.push("/contacts");
    } catch (err) {
      setError(err.message);
    }
  };

  const address = [c.street, [c.city, c.state].filter(Boolean).join(", "), c.zip].filter(Boolean).join("\n");
  const inHome = yearsSince(c.anniversary_date);
  const existing = new Set(tags.map((t) => t.name.toLowerCase()));

  return (
    <div style={{ maxWidth: 1040, margin: "0 auto", padding: "36px 32px 60px" }}>
      <Link href="/contacts" style={{ display: "inline-flex", alignItems: "center", gap: 4, fontSize: 13, color: "var(--lh-slate)", textDecoration: "none" }}>
        <ChevronLeft size={15} /> Contacts
      </Link>

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, flexWrap: "wrap", margin: "10px 0 18px" }}>
        <div>
          <h1 className="lh-display" style={{ fontSize: 28, fontWeight: 600, margin: 0 }}>
            {fullName(c)}
          </h1>
          <div style={{ ...mutedStyle, marginTop: 4 }}>
            {c.last_contacted_at ? `Last contacted ${formatDate(c.last_contacted_at)}` : "Not contacted yet"}
            {c.source === "journey" && " · Added from a Journey"}
            {c.source === "import" && " · Imported"}
          </div>
        </div>
        {!editing && (
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {c.phone && (
              <a href={`tel:${c.phone}`} style={secondaryButtonStyle}>
                <Phone size={14} /> Call
              </a>
            )}
            {(c.email || c.email_2) && (
              <a href={`mailto:${c.email || c.email_2}`} style={secondaryButtonStyle}>
                <Mail size={14} /> Email
              </a>
            )}
            <button
              type="button"
              style={secondaryButtonStyle}
              disabled={isPending}
              onClick={() => startTransition(() => fireAction(markContactedToday(c.id)).then(() => router.refresh()))}
            >
              <CalendarCheck size={14} /> Contacted today
            </button>
            <button type="button" style={primaryButtonStyle} onClick={() => setEditing(true)}>
              <Pencil size={14} /> Edit
            </button>
          </div>
        )}
      </div>

      {error && <div style={{ ...errorStyle, marginBottom: 12 }}>{error}</div>}

      {editing ? (
        <ContactForm contact={c} onDone={() => setEditing(false)} />
      ) : (
        <div className="lh-contact-detail-layout">
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <div style={cardStyle}>
              <div className="lh-contact-form-grid">
                <div>
                  <Field label="Phone">{[c.phone, c.phone_2].filter(Boolean).map(formatPhone).join("\n")}</Field>
                  <Field label="Email">{[c.email, c.email_2].filter(Boolean).join("\n")}</Field>
                  <Field label="Home">{address}</Field>
                </div>
                <div>
                  <Field label="Closing date">{formatDate(c.closing_date)}</Field>
                  <Field label="Home anniversary">
                    {c.anniversary_date &&
                      `${formatDate(c.anniversary_date)}${inHome > 0 ? ` (${inHome} year${inHome === 1 ? "" : "s"} in the home)` : ""}`}
                  </Field>
                  <Field label="Birthday">{formatBirthday(c)}</Field>
                  <Field label="Spouse or partner">{c.spouse_name}</Field>
                  <Field label="Kids">{c.kids}</Field>
                </div>
              </div>
              {!c.phone && !c.email && !address && !c.closing_date && !c.spouse_name && (
                <p style={{ ...mutedStyle, margin: 0 }}>Nothing else on file yet. Use Edit to fill in details.</p>
              )}
              {journey && (
                <Link
                  href={`/journey/${journey.id}`}
                  style={{ display: "inline-flex", alignItems: "center", gap: 5, marginTop: 6, fontSize: 13, fontWeight: 600, color: "var(--lh-teal)", textDecoration: "none" }}
                >
                  <ExternalLink size={13} /> View Journey{journey.property_address ? ` (${journey.property_address})` : ""}
                </Link>
              )}
            </div>

            <div style={cardStyle}>
              <div style={{ ...labelStyle, marginBottom: 8 }}>Interests and tags</div>
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginBottom: 10 }}>
                {tags.map((t) => (
                  <span key={t.id} style={tagChipStyle(t.type)} title={TAG_TYPE_LABELS[t.type] || "Tag"}>
                    {t.name}
                    <button
                      type="button"
                      aria-label={`Remove tag ${t.name}`}
                      onClick={() => fireAction(removeContactTag(c.id, t.id)).then(() => router.refresh())}
                      style={{ background: "none", border: "none", padding: 0, cursor: "pointer", color: "inherit", display: "flex" }}
                    >
                      <X size={11} />
                    </button>
                  </span>
                ))}
                {tags.length === 0 && <span style={mutedStyle}>No tags yet.</span>}
              </div>
              <form onSubmit={handleAddTag} style={{ display: "flex", gap: 6 }}>
                <input
                  value={tagText}
                  onChange={(e) => setTagText(e.target.value)}
                  placeholder="Add a tag, e.g. Chiefs fan"
                  list="tag-suggestions"
                  style={inputStyle}
                  aria-label="New tag"
                />
                <datalist id="tag-suggestions">
                  {tagSuggestions.filter((n) => !existing.has(n.toLowerCase())).map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
                <button type="submit" style={secondaryButtonStyle}>
                  <Plus size={14} /> Add
                </button>
              </form>
            </div>

            <button type="button" onClick={handleDelete} style={{ ...linkButtonStyle, color: "#B42318", alignSelf: "flex-start", display: "flex", alignItems: "center", gap: 5 }}>
              <Trash2 size={13} /> Delete contact
            </button>
          </div>

          <div style={cardStyle}>
            <div style={{ ...labelStyle, marginBottom: 8 }}>Notes</div>
            <form onSubmit={handleAddNote} style={{ marginBottom: 14 }}>
              <textarea
                value={noteText}
                onChange={(e) => setNoteText(e.target.value)}
                placeholder="What did you talk about?"
                rows={3}
                style={{ ...inputStyle, resize: "vertical" }}
                aria-label="New note"
              />
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginTop: 6 }}>
                <span style={mutedStyle}>Adding a note sets last contacted to today.</span>
                <button type="submit" style={primaryButtonStyle} disabled={!noteText.trim()}>
                  Add note
                </button>
              </div>
            </form>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {notes.map((n) => (
                <div key={n.id} style={{ borderTop: "1px solid var(--lh-line)", paddingTop: 10 }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
                    <span style={{ ...mutedStyle, fontWeight: 600 }}>{new Date(n.created_at).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}</span>
                    <button
                      type="button"
                      aria-label="Delete note"
                      onClick={() => confirm("Delete this note?") && fireAction(deleteContactNote(n.id, c.id)).then(() => router.refresh())}
                      style={{ background: "none", border: "none", cursor: "pointer", color: "var(--lh-slate-light)", padding: 2 }}
                    >
                      <X size={13} />
                    </button>
                  </div>
                  <div style={{ fontSize: 13.5, color: "var(--lh-navy)", whiteSpace: "pre-wrap", marginTop: 4 }}>{n.body}</div>
                </div>
              ))}
              {notes.length === 0 && <span style={mutedStyle}>No notes yet.</span>}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
