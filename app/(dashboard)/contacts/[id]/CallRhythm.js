"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PhoneCall } from "lucide-react";
import { formatDate } from "@/lib/contacts";
import { RHYTHM_CHOICES, rhythmLabel } from "@/lib/callRhythm";
import { runAction } from "@/lib/runAction";
import { setContactCallRhythm } from "../actions";
import { inputAreaStyle, inputStyle, labelStyle, mutedStyle, errorStyle } from "../ui";

function daysBetween(fromIso, toIso) {
  const d = (iso) => {
    const [y, m, dd] = iso.split("-").map(Number);
    return Date.UTC(y, m - 1, dd) / 86400000;
  };
  return d(toIso) - d(fromIso);
}

// How often to call this contact: follow their tags (the default), a
// rhythm of their own, or no reminders; plus when the next call is due.
export default function CallRhythm({ contactId, override, tagRule, schedule, today }) {
  const router = useRouter();
  const [value, setValue] = useState(override === null || override === undefined ? "" : String(override));
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const save = async (next) => {
    const prev = value;
    setValue(next);
    setSaving(true);
    setError("");
    try {
      await runAction(setContactCallRhythm(contactId, next === "" ? null : Number(next)));
      router.refresh();
    } catch (err) {
      setValue(prev);
      setError(err.message);
    }
    setSaving(false);
  };

  const tagText = tagRule ? `${rhythmLabel(tagRule.days)} (${tagRule.name})` : "none set";
  let next = "No call reminders for this contact.";
  if (schedule?.due_on) {
    const inDays = daysBetween(today, schedule.due_on);
    next = inDays <= 0 ? "Next call: due today" : `Next call: ${formatDate(schedule.due_on)} (in ${inDays} day${inDays === 1 ? "" : "s"})`;
  }

  return (
    <div style={inputAreaStyle}>
      <label htmlFor="call-rhythm" style={{ ...labelStyle, display: "flex", alignItems: "center", gap: 6 }}>
        <PhoneCall size={14} /> How often to call
      </label>
      <select id="call-rhythm" value={value} disabled={saving} onChange={(e) => save(e.target.value)} style={{ ...inputStyle, background: "white" }}>
        <option value="">Follow tags: {tagText}</option>
        {RHYTHM_CHOICES.map((c) => (
          <option key={c.days} value={String(c.days)}>
            {c.label}
          </option>
        ))}
        <option value="0">No reminders</option>
      </select>
      <div style={{ ...mutedStyle, marginTop: 8, fontWeight: 600, color: schedule?.due_on && daysBetween(today, schedule.due_on) <= 0 ? "#B42318" : "var(--lh-navy-soft)" }}>
        {next}
      </div>
      <div style={{ ...mutedStyle, marginTop: 2 }}>Click &ldquo;Contacted today&rdquo; or add a note after a call to move this forward.</div>
      {error && <div style={errorStyle}>{error}</div>}
    </div>
  );
}
