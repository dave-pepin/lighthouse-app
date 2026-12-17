"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PhoneCall, Check, CalendarDays } from "lucide-react";
import { fullName, formatPhone, formatDate } from "@/lib/contacts";
import { rhythmLabel, daysOverdue } from "@/lib/callRhythm";
import { runAction } from "@/lib/runAction";
import { markContactedToday } from "./actions";
import { inputAreaStyle, inputGroupStyle, mutedStyle, linkButtonStyle, secondaryButtonStyle, errorStyle } from "./ui";

const SHOWN = 8;

// Who's due for a call today (overdue ones roll forward to today), from
// my_call_schedule(). "Called" logs today's call, which moves the person to
// their next date.
export default function CallsDue({ due, today, hasRules }) {
  const router = useRouter();
  const [showAll, setShowAll] = useState(false);
  const [done, setDone] = useState(() => new Set());
  const [error, setError] = useState("");

  if (!hasRules) {
    return (
      <div style={{ ...inputAreaStyle, marginBottom: 18, display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <CalendarDays size={16} color="var(--lh-navy)" />
        <span style={{ fontSize: 13.5, color: "var(--lh-navy)" }}>
          Get reminded who to call: set how often to call each tag (for example, sphere every month) in{" "}
          <Link href="/settings#call-reminders" style={{ color: "var(--lh-teal)", fontWeight: 600 }}>
            Settings
          </Link>
          .
        </span>
      </div>
    );
  }

  const remaining = due.filter((r) => !done.has(r.contact_id));
  const shown = showAll ? remaining : remaining.slice(0, SHOWN);

  const logCall = async (row) => {
    setError("");
    setDone((s) => new Set(s).add(row.contact_id));
    try {
      await runAction(markContactedToday(row.contact_id));
      router.refresh();
    } catch (err) {
      setDone((s) => {
        const n = new Set(s);
        n.delete(row.contact_id);
        return n;
      });
      setError(err.message);
    }
  };

  return (
    <div style={{ ...inputAreaStyle, marginBottom: 18 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: remaining.length ? 10 : 0 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <PhoneCall size={16} color="var(--lh-navy)" />
          <span style={{ fontSize: 15, fontWeight: 700, color: "var(--lh-navy)" }}>
            {remaining.length ? `Calls due today: ${remaining.length}` : "No calls due today"}
          </span>
        </div>
        <Link href="/settings#call-reminders" style={{ ...linkButtonStyle, textDecoration: "none" }}>
          Call rules and calendar
        </Link>
      </div>

      {shown.length > 0 && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
          {shown.map((r) => {
            const overdue = daysOverdue(r, today);
            return (
              <div key={r.contact_id} style={{ ...inputGroupStyle, display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap", padding: "8px 12px" }}>
                <div style={{ flex: "1 1 220px", minWidth: 0 }}>
                  <Link href={`/contacts/${r.contact_id}`} style={{ fontSize: 14, fontWeight: 600, color: "var(--lh-navy)", textDecoration: "none" }}>
                    {fullName(r) || "Unnamed"}
                  </Link>
                  <div style={mutedStyle}>
                    {rhythmLabel(r.every_days)}
                    {r.rhythm_from ? ` (${r.rhythm_from})` : ""}
                    {" · "}
                    {r.last_contacted_at ? `last contacted ${formatDate(r.last_contacted_at)}` : "no call logged yet"}
                    {overdue > 0 && <span style={{ color: "#B42318", fontWeight: 600 }}>{` · ${overdue} days overdue`}</span>}
                  </div>
                </div>
                {r.phone && (
                  <a href={`tel:${r.phone}`} style={{ fontSize: 13.5, color: "var(--lh-teal)", fontWeight: 600, textDecoration: "none", whiteSpace: "nowrap" }}>
                    {formatPhone(r.phone)}
                  </a>
                )}
                <button type="button" onClick={() => logCall(r)} style={{ ...secondaryButtonStyle, padding: "6px 10px" }}>
                  <Check size={14} /> Called
                </button>
              </div>
            );
          })}
        </div>
      )}

      {remaining.length > SHOWN && (
        <button type="button" onClick={() => setShowAll((v) => !v)} style={{ ...linkButtonStyle, marginTop: 8 }}>
          {showAll ? "Show fewer" : `Show all ${remaining.length}`}
        </button>
      )}
      {error && <div style={errorStyle}>{error}</div>}
    </div>
  );
}
