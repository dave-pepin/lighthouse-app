"use client";

import { useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus } from "lucide-react";
import { runAction } from "@/lib/runAction";
import { setContactTag, addContactTag } from "../actions";
import { inputAreaStyle, inputGroupStyle, inputStyle, labelStyle, secondaryButtonStyle, mutedStyle, errorStyle, tagChipStyle } from "../ui";

const GROUPS = [
  { type: "sport", title: "Sports" },
  { type: "team", title: "Teams" },
  { type: "activity", title: "Activities" },
  { type: null, title: "Other tags" },
];

// Every one of the agent's tags as a checkbox, grouped by type, so a
// contact can be tagged by ticking through the list. Each tick saves on
// its own; the box flips straight away and flips back if the save fails.
export default function TagChecklist({ contactId, allTags, selectedIds }) {
  const router = useRouter();
  const [selected, setSelected] = useState(() => new Set(selectedIds));
  const [saving, setSaving] = useState(() => new Set());
  const [filter, setFilter] = useState("");
  const [newTag, setNewTag] = useState("");
  const [newType, setNewType] = useState("");
  const [error, setError] = useState("");
  const [adding, setAdding] = useState(false);
  const newTagRef = useRef(null);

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

  const toggle = async (tagId, on) => {
    setError("");
    setSelected((s) => {
      const n = new Set(s);
      on ? n.add(tagId) : n.delete(tagId);
      return n;
    });
    setSaving((s) => new Set(s).add(tagId));
    try {
      await runAction(setContactTag(contactId, tagId, on));
      router.refresh(); // a tag can change how often to call this contact
    } catch (err) {
      setSelected((s) => {
        const n = new Set(s);
        on ? n.delete(tagId) : n.add(tagId);
        return n;
      });
      setError(err.message);
    }
    setSaving((s) => {
      const n = new Set(s);
      n.delete(tagId);
      return n;
    });
  };

  const handleAdd = async (e) => {
    e.preventDefault();
    if (!newTag.trim()) {
      setError("Type the new tag's name first, then click Add tag.");
      newTagRef.current?.focus();
      return;
    }
    setError("");
    setAdding(true);
    try {
      const { tagId } = await runAction(addContactTag(contactId, newTag, newType || null));
      setSelected((s) => new Set(s).add(tagId));
      setNewTag("");
      router.refresh();
    } catch (err) {
      setError(err.message);
    }
    setAdding(false);
  };

  return (
    <div style={inputAreaStyle}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={labelStyle}>
          Interests and tags <span style={{ ...mutedStyle, fontWeight: 500 }}>({selected.size} checked)</span>
          <div style={{ ...mutedStyle, fontWeight: 400, marginTop: 2 }}>Check everything that fits. Each box saves as you click it.</div>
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
              const on = selected.has(t.id);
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
                    opacity: saving.has(t.id) ? 0.6 : 1,
                  }}
                >
                  <input type="checkbox" checked={on} onChange={(e) => toggle(t.id, e.target.checked)} style={{ margin: 0 }} />
                  {t.name}
                </label>
              );
            })}
          </div>
        </fieldset>
      ))}
      {allTags.length === 0 && <p style={{ ...mutedStyle, margin: "0 0 10px" }}>No tags yet. Add your first one below.</p>}
      {allTags.length > 0 && groups.length === 0 && <p style={{ ...mutedStyle, margin: "0 0 10px" }}>No tags match &ldquo;{filter}&rdquo;.</p>}

      <form onSubmit={handleAdd} style={{ ...inputGroupStyle, display: "flex", gap: 6, flexWrap: "wrap", alignItems: "flex-end", marginTop: 4 }}>
        <div style={{ ...labelStyle, flexBasis: "100%", marginBottom: 0 }}>Add a new tag for this client</div>
        <input
          ref={newTagRef}
          value={newTag}
          onChange={(e) => setNewTag(e.target.value)}
          placeholder="New tag, e.g. Chiefs"
          aria-label="New tag"
          style={{ ...inputStyle, flex: "1 1 160px", width: "auto" }}
        />
        <select value={newType} onChange={(e) => setNewType(e.target.value)} aria-label="Tag type" style={{ ...inputStyle, width: 120 }}>
          <option value="">No type</option>
          <option value="sport">Sport</option>
          <option value="team">Team</option>
          <option value="activity">Activity</option>
        </select>
        <button type="submit" style={secondaryButtonStyle} disabled={adding}>
          <Plus size={14} /> {adding ? "Adding…" : "Add tag"}
        </button>
      </form>
      {error && <div style={errorStyle}>{error}</div>}
    </div>
  );
}
