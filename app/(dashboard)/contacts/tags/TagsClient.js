"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Trash2, Plus } from "lucide-react";
import { filtersToParams } from "@/lib/contacts";
import { runAction } from "@/lib/runAction";
import { renameTag, setTagType, deleteTag, createTags } from "../actions";
import { cardStyle, inputStyle, labelStyle, mutedStyle, errorStyle, secondaryButtonStyle, tagChipStyle } from "../ui";

export default function TagsClient({ tags }) {
  const router = useRouter();
  const [filter, setFilter] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [error, setError] = useState("");

  const shown = useMemo(() => {
    const f = filter.trim().toLowerCase();
    return tags.filter(
      (t) =>
        (!f || t.name.toLowerCase().includes(f)) &&
        (typeFilter === "all" || (typeFilter === "none" ? !t.type : t.type === typeFilter))
    );
  }, [tags, filter, typeFilter]);

  const run = async (promise) => {
    setError("");
    try {
      await runAction(promise);
      router.refresh();
    } catch (err) {
      setError(err.message);
    }
  };

  return (
    <div>
      <NewTagsForm />
      <div style={{ display: "flex", gap: 8, marginBottom: 12, flexWrap: "wrap" }}>
        <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Find a tag" style={{ ...inputStyle, flex: "1 1 200px", width: "auto" }} aria-label="Find a tag" />
        <select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value)} style={{ ...inputStyle, width: 170 }} aria-label="Show tag type">
          <option value="all">All types</option>
          <option value="sport">Sports</option>
          <option value="team">Teams</option>
          <option value="activity">Activities</option>
          <option value="none">No type</option>
        </select>
      </div>
      {error && <div style={{ ...errorStyle, marginBottom: 10 }}>{error}</div>}
      <div style={{ ...cardStyle, padding: 0 }}>
        {shown.map((t, i) => (
          <TagRow key={t.id} tag={t} first={i === 0} run={run} />
        ))}
        {shown.length === 0 && <div style={{ padding: 18, ...mutedStyle }}>No tags here yet.</div>}
      </div>
    </div>
  );
}

function TagRow({ tag, first, run }) {
  const [name, setName] = useState(tag.name);
  const commitName = () => {
    if (name.trim() && name.trim() !== tag.name) run(renameTag(tag.id, name));
    else setName(tag.name);
  };
  const href = `/contacts?${filtersToParams({ tags: [tag.id] }).toString()}`;

  return (
    <div style={{ display: "flex", alignItems: "center", gap: 10, padding: "10px 14px", borderTop: first ? "none" : "1px solid var(--lh-line)", flexWrap: "wrap" }}>
      <span aria-hidden style={{ ...tagChipStyle(tag.type), width: 10, height: 10, padding: 0 }} />
      <input
        value={name}
        onChange={(e) => setName(e.target.value)}
        onBlur={commitName}
        onKeyDown={(e) => e.key === "Enter" && e.currentTarget.blur()}
        style={{ ...inputStyle, flex: "1 1 160px", width: "auto", padding: "6px 9px" }}
        aria-label={`Rename ${tag.name}`}
      />
      <select
        value={tag.type || ""}
        onChange={(e) => run(setTagType(tag.id, e.target.value || null))}
        style={{ ...inputStyle, width: 120, padding: "6px 9px" }}
        aria-label={`Type of ${tag.name}`}
      >
        <option value="">No type</option>
        <option value="sport">Sport</option>
        <option value="team">Team</option>
        <option value="activity">Activity</option>
      </select>
      <Link href={href} style={{ fontSize: 13, color: "var(--lh-teal)", fontWeight: 600, textDecoration: "none", width: 92, textAlign: "right" }}>
        {tag.count} contact{tag.count === 1 ? "" : "s"}
      </Link>
      <button
        type="button"
        aria-label={`Delete tag ${tag.name}`}
        title="Delete tag"
        onClick={() => confirm(`Delete the tag "${tag.name}"? It comes off ${tag.count} contact${tag.count === 1 ? "" : "s"}; the contacts stay.`) && run(deleteTag(tag.id))}
        style={{ background: "none", border: "none", cursor: "pointer", color: "var(--lh-slate-light)", padding: 4 }}
      >
        <Trash2 size={14} />
      </button>
    </div>
  );
}

function NewTagsForm() {
  const router = useRouter();
  const [names, setNames] = useState("");
  const [type, setType] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError("");
    setNotice("");
    if (!names.trim()) {
      setError("Type a tag name first.");
      return;
    }
    setSaving(true);
    try {
      const { count } = await runAction(createTags(names, type || null));
      setNames("");
      setNotice(count === 1 ? "Tag added." : `${count} tags added.`);
      router.refresh();
    } catch (err) {
      setError(err.message);
    }
    setSaving(false);
  };

  return (
    <form onSubmit={handleSubmit} style={{ ...cardStyle, marginBottom: 16 }}>
      <label style={labelStyle} htmlFor="new-tags">
        New tag
      </label>
      <p style={{ ...mutedStyle, margin: "0 0 8px" }}>
        Add several at once by separating them with commas, e.g. &ldquo;Chiefs, Vikings, Packers&rdquo;. They&apos;ll
        show up as checkboxes on every client&apos;s page.
      </p>
      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <input
          id="new-tags"
          value={names}
          onChange={(e) => setNames(e.target.value)}
          placeholder="Tag name"
          style={{ ...inputStyle, flex: "1 1 220px", width: "auto" }}
        />
        <select value={type} onChange={(e) => setType(e.target.value)} aria-label="Tag type" style={{ ...inputStyle, width: 130 }}>
          <option value="">No type</option>
          <option value="sport">Sport</option>
          <option value="team">Team</option>
          <option value="activity">Activity</option>
        </select>
        <button type="submit" style={secondaryButtonStyle} disabled={saving}>
          <Plus size={14} /> {saving ? "Adding…" : "Add"}
        </button>
      </div>
      {error && <div style={errorStyle}>{error}</div>}
      {notice && <div style={{ ...mutedStyle, color: "var(--lh-teal)", fontWeight: 600, marginTop: 6 }}>{notice}</div>}
    </form>
  );
}
