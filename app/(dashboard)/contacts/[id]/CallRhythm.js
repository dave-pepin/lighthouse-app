"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PhoneCall } from "lucide-react";
import { formatDate } from "@/lib/contacts";
import { RHYTHM_CHOICES, rhythmLabel, quickCallDates, toWeekday } from "@/lib/callRhythm";
import { runAction } from "@/lib/runAction";
import { setContactCallRhythm, setContactNextCall } from "../actions";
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
  const booked = !!schedule?.booked;
  const [picking, setPicking] = useState(false);
  const [pickDate, setPickDate] = useState("");
  const [note, setNote] = useState("");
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

  const book = async (date) => {
    setError("");
    setNote("");
    let d = date;
    if (d) {
      const weekday = toWeekday(d);
      if (weekday !== d) setNote(`That's a weekend, so it's set for Monday, ${formatDate(weekday)}.`);
      d = weekday;
    }
    setSaving(true);
    try {
      await runAction(setContactNextCall(contactId, d || null));
      setPicking(false);
      setPickDate("");
      router.refresh();
    } catch (err) {
      setError(err.message);
    }
    setSaving(false);
  };

  const tagText = tagRule ? `${rhythmLabel(tagRule.days)} (${tagRule.name})` : "none set";
  let next = "No call reminders for this contact.";
  if (schedule?.due_on) {
    const inDays = daysBetween(today, schedule.due_on);
    next = inDays <= 0 ? "Next call: due today" : `Next call: ${formatDate(schedule.due_on)} (in ${inDays} day${inDays === 1 ? "" : "s"})`;
    if (booked) next += ", you scheduled it";
  }
  const usual = value !== "" ? rhythmLabel(Number(value)).toLowerCase() : tagRule ? rhythmLabel(tagRule.days).toLowerCase() : null;
  const chip = {
    padding: "5px 10px",
    borderRadius: 999,
    border: "1px solid var(--lh-blue-line)",
    background: "white",
    color: "var(--lh-navy)",
    fontSize: 12.5,
    fontWeight: 600,
    cursor: saving ? "default" : "pointer",
  };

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
      <div style={{ ...mutedStyle, marginTop: 2 }}>
        {booked
          ? usual && value !== "0"
            ? `After that call, back to ${usual}.`
            : "A one-time call; no regular reminders after it."
          : <>Click &ldquo;Contacted today&rdquo; or add a note after a call to move this forward.</>}
      </div>

      <div style={{ borderTop: "1px solid var(--lh-blue-line)", marginTop: 12, paddingTop: 10 }}>
        <div style={{ fontSize: 13, fontWeight: 700, color: "var(--lh-navy)", marginBottom: 6 }}>
          {booked ? "Change the scheduled call" : "Schedule next call"}
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {quickCallDates(today).map((q) => (
            <button key={q.label} type="button" disabled={saving} onClick={() => book(q.date)} style={chip} title={formatDate(q.date)}>
              {q.label}
            </button>
          ))}
          <button type="button" disabled={saving} onClick={() => setPicking((p) => !p)} style={chip}>
            Pick a date
          </button>
          {booked && (
            <button type="button" disabled={saving} onClick={() => book(null)} style={{ ...chip, color: "#B42318", borderColor: "#F1C0BB" }}>
              Cancel it
            </button>
          )}
        </div>
        {picking && (
          <div style={{ display: "flex", gap: 6, marginTop: 8, alignItems: "center" }}>
            <input type="date" min={today} value={pickDate} onChange={(e) => setPickDate(e.target.value)} style={{ ...inputStyle, width: "auto" }} aria-label="Call date" />
            <button type="button" disabled={saving || !pickDate} onClick={() => book(pickDate)} style={{ ...chip, background: "var(--lh-navy)", color: "white", borderColor: "var(--lh-navy)" }}>
              Save
            </button>
          </div>
        )}
        {!booked && <div style={{ ...mutedStyle, marginTop: 6 }}>For one call sooner (or later) than usual; their regular rhythm picks up after it.</div>}
        {note && <div style={{ ...mutedStyle, marginTop: 6, color: "var(--lh-teal)", fontWeight: 600 }}>{note}</div>}
      </div>
      {error && <div style={errorStyle}>{error}</div>}
    </div>
  );
}
