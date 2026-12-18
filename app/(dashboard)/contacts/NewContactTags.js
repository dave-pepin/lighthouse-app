"use client";

import { useMemo, useState } from "react";
import { inputAreaStyle, inputGroupStyle, inputStyle, labelStyle, mutedStyle, tagChipStyle } from "./ui";

const GROUPS = [
  { type: "sport", title: "Sports" },
  { type: "team", title: "Teams" },
  { type: "activity", title: "Activities" },
  { type: null, title: "Other tags" },
];

// The Add contact form's tag list: every tag as a checkbox, grouped the same
// way as on a contact's page (TagChecklist), but nothing is saved until the
// contact is. New tags typed in the box are created with the contact.
export default function NewContactTags({ allTags, selected, onToggle, newTags, onNewTags }) {
  const [filter, setFilter] = useState("");

  const groups = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return GROUPS.map((g) => ({
      ...g,
      tags: allTags
        .filter((t) => (g.type ? t.type === g.type : !t.type))
        .filter((t) => !f || t.name.toLowerCase().includes(f))
        .sort((a, b) => a.name.localeCompare(b.name)),
    })).filter((g) => g.tags.length > 0);
  }, [allTags, filter]);

  return (
    <div style={inputAreaStyle}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={labelStyle}>
          Interests and tags <span style={{ ...mutedStyle, fontWeight: 500 }}>({selected.size} checked)</span>
        </div>
        {allTags.length > 12 && (
          <input
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Find a tag"
            aria-label="Find a tag"
            style={{ ...inputStyle, width: 180, padding: "6px 9px", fontSize: 13 }}
          />
        )}
      </div>

      {groups.map((g) => (
        <fieldset key={g.title} style={{ ...inputGroupStyle, margin: "0 0 10px", minWidth: 0 }}>
          <legend style={{ ...mutedStyle, fontSize: 11.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, padding: "0 6px", color: "var(--lh-navy-soft)" }}>
            {g.title}
          </legend>
          <div className="lh-tag-checklist">
            {g.tags.map((t) => {
              const on = selected.has(t.name);
              const chip = tagChipStyle(t.type);
              return (
                <label
                  key={t.id}
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    gap: 7,
                    borderRadius: 8,
                    padding: "5px 10px",
                    fontSize: 13,
                    lineHeight: 1.4,
                    cursor: "pointer",
                    border: on ? chip.border : "1px solid var(--lh-line)",
                    background: on ? chip.background : "white",
                    color: on ? chip.color : "var(--lh-navy-soft)",
                    fontWeight: on ? 600 : 500,
                  }}
                >
                  <input type="checkbox" checked={on} onChange={(e) => onToggle(t.name, e.target.checked)} style={{ margin: 0 }} />
                  {t.name}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
      {allTags.length > 0 && groups.length === 0 && <p style={{ ...mutedStyle, margin: "0 0 10px" }}>No tags match &ldquo;{filter}&rdquo;.</p>}

      <div style={{ ...inputGroupStyle, marginTop: 4 }}>
        <label htmlFor="contact-new-tags" style={{ ...labelStyle, marginBottom: 6 }}>
          New tags for this client, separated by commas
        </label>
        <input
          id="contact-new-tags"
          value={newTags}
          onChange={(e) => onNewTags(e.target.value)}
          placeholder="e.g. warm, pickleball"
          style={inputStyle}
        />
      </div>
    </div>
  );
}
