"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { birthdayInputValue, formatPhone } from "@/lib/contacts";
import { runAction } from "@/lib/runAction";
import { saveContact } from "./actions";
import { inputAreaStyle, inputStyle, labelStyle, primaryButtonStyle, secondaryButtonStyle, errorStyle, mutedStyle } from "./ui";

const SECTIONS = [
  {
    title: "Basics",
    fields: [
      ["first_name", "First name"],
      ["last_name", "Last name"],
      ["phone", "Phone", "tel"],
      ["phone_2", "Second phone", "tel"],
      ["email", "Email", "email"],
      ["email_2", "Second email", "email"],
    ],
  },
  {
    title: "Home",
    fields: [
      ["street", "Street address", "text", true],
      ["city", "City"],
      ["state", "State"],
      ["zip", "ZIP"],
      ["closing_date", "Closing date", "date"],
    ],
  },
  {
    title: "Dates",
    fields: [
      ["birthday", "Birthday (MM-DD, or YYYY-MM-DD with the year)"],
      ["anniversary_date", "Home anniversary", "date"],
      ["last_contacted_at", "Last contacted", "date"],
    ],
  },
  {
    title: "Household",
    fields: [
      ["spouse_name", "Spouse or partner"],
      ["kids", 'Kids, e.g. "Emma (8), Jack (5)"'],
    ],
  },
];

function initialValues(contact) {
  const v = {};
  for (const s of SECTIONS) for (const [key] of s.fields) v[key] = contact?.[key] ?? "";
  v.birthday = birthdayInputValue(contact);
  // Shown (and so saved) without the +1, like everywhere else.
  v.phone = formatPhone(v.phone);
  v.phone_2 = formatPhone(v.phone_2);
  return v;
}

// Add (no contact) or edit (contact given). On add, the agent can type
// tags too; on edit, tags are handled on the detail page itself.
export default function ContactForm({ contact = null, onDone, tagSuggestions = [] }) {
  const router = useRouter();
  const [values, setValues] = useState(() => initialValues(contact));
  const [tagText, setTagText] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const set = (key) => (e) => setValues((v) => ({ ...v, [key]: e.target.value }));

  const handleSubmit = async (e) => {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const tags = tagText.split(",").map((t) => t.trim()).filter(Boolean);
      const { id } = await runAction(
        saveContact(contact?.id || null, {
          ...values,
          tags,
          anniversary_follows_closing: !contact?.anniversary_date,
        })
      );
      if (onDone) onDone();
      else router.push(`/contacts/${id}`);
      router.refresh();
    } catch (err) {
      setError(err.message);
      setSaving(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      {SECTIONS.map((section) => (
        <div key={section.title} style={inputAreaStyle}>
          <div style={{ fontSize: 13, fontWeight: 700, color: "var(--lh-navy)", marginBottom: 10 }}>{section.title}</div>
          <div className="lh-contact-form-grid">
            {section.fields.map(([key, label, type = "text", wide]) => (
              <div key={key} style={wide ? { gridColumn: "1 / -1" } : undefined}>
                <label style={labelStyle} htmlFor={`contact-${key}`}>
                  {label}
                </label>
                <input id={`contact-${key}`} type={type} value={values[key]} onChange={set(key)} style={inputStyle} />
              </div>
            ))}
          </div>
          {section.title === "Dates" && (
            <p style={{ ...mutedStyle, margin: "8px 0 0" }}>
              Leave the anniversary blank and it will match the closing date.
            </p>
          )}
        </div>
      ))}

      {!contact && (
        <div style={inputAreaStyle}>
          <label style={labelStyle} htmlFor="contact-tags">
            Tags, separated by commas
          </label>
          <input
            id="contact-tags"
            value={tagText}
            onChange={(e) => setTagText(e.target.value)}
            placeholder="past client, Chiefs, golf"
            list="contact-tag-suggestions"
            style={inputStyle}
          />
          <datalist id="contact-tag-suggestions">
            {tagSuggestions.map((t) => (
              <option key={t} value={t} />
            ))}
          </datalist>
        </div>
      )}

      {error && <div style={errorStyle}>{error}</div>}
      <div style={{ display: "flex", gap: 8 }}>
        <button type="submit" style={primaryButtonStyle} disabled={saving}>
          {saving ? "Saving…" : contact ? "Save changes" : "Add contact"}
        </button>
        <button type="button" style={secondaryButtonStyle} onClick={() => (onDone ? onDone() : router.back())}>
          Cancel
        </button>
      </div>
    </form>
  );
}
