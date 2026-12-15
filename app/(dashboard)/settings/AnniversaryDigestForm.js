"use client";

import { useState } from "react";
import { Check } from "lucide-react";
import { updateAnniversaryDigestEnabled } from "./actions";
import { runAction } from "@/lib/runAction";

const fieldGroupStyle = {
  background: "var(--lh-paper)",
  border: "1px solid var(--lh-line)",
  borderRadius: 12,
  padding: "16px 18px",
};

// On/off for the Friday home-anniversary email (see
// app/api/cron/send-anniversary-digest). Saves as soon as it's toggled.
export default function AnniversaryDigestForm({ enabled }) {
  const [on, setOn] = useState(enabled !== false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState("");

  const toggle = async (next) => {
    setOn(next);
    setSaving(true);
    setSaved(false);
    setError("");
    try {
      await runAction(updateAnniversaryDigestEnabled(next));
      setSaved(true);
    } catch (err) {
      setOn(!next);
      setError(err.message || "Couldn't save that preference.");
    }
    setSaving(false);
  };

  return (
    <div style={fieldGroupStyle}>
      <label style={{ display: "flex", alignItems: "flex-start", gap: 10, cursor: "pointer" }}>
        <input type="checkbox" checked={on} disabled={saving} onChange={(e) => toggle(e.target.checked)} style={{ marginTop: 3 }} />
        <span>
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--lh-navy)", display: "block" }}>
            Friday home anniversary email
          </span>
          <span style={{ fontSize: 12, color: "var(--lh-slate)", lineHeight: 1.45, display: "block", marginTop: 2 }}>
            Every Friday morning, a list of your contacts&apos; home anniversaries that fall next Friday through
            the Thursday after, so you have a week to reach out.
          </span>
        </span>
      </label>
      {error && <div style={{ fontSize: 13, color: "var(--lh-red)", marginTop: 8 }}>{error}</div>}
      {saved && (
        <span style={{ display: "flex", alignItems: "center", gap: 5, color: "var(--lh-teal)", fontSize: 13, fontWeight: 600, marginTop: 8 }}>
          <Check size={14} /> Saved
        </span>
      )}
    </div>
  );
}
