"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { PhoneCall, Check, CalendarDays, CheckCircle2 } from "lucide-react";
import { fullName, formatPhone, formatDate } from "@/lib/contacts";
import { rhythmLabel, daysOverdue } from "@/lib/callRhythm";
import { groupWeek, dayLabel } from "@/lib/callDigest";
import { runAction } from "@/lib/runAction";
import { markContactedToday } from "./actions";
import { inputAreaStyle, inputGroupStyle, mutedStyle, linkButtonStyle, secondaryButtonStyle, errorStyle } from "./ui";

const PER_DAY = 6;

// "This week's calls" at the top of /contacts: everyone with a call rhythm
// who's due today (overdue rolled forward, oldest first), the rest of the
// week by day, and who's been checked off since Monday. "Called" logs
// today's call, which moves the person to their next date.
export default function CallsDue({ schedule, today, hasRules, pausedUntil = null }) {
  const router = useRouter();
  const [done, setDone] = useState(() => new Set());
  const [expanded, setExpanded] = useState(() => new Set());
  const [error, setError] = useState("");

  const week = useMemo(() => groupWeek(schedule, today), [schedule, today]);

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

  const pending = (rows) => rows.filter((r) => !done.has(r.contact_id));
  const sections = [
    { key: "today", title: "Today", rows: pending(week.today) },
    ...week.days.map((d) => ({ key: d.date, title: dayLabel(d.date, today), rows: pending(d.rows) })),
  ].filter((s) => s.rows.length > 0);
  const toGo = sections.reduce((n, s) => n + s.rows.length, 0);
  const checkedOff = week.done.length + [...done].filter((id) => !week.done.some((r) => r.contact_id === id)).length;

  return (
    <div style={{ ...inputAreaStyle, marginBottom: 18 }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 12 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <PhoneCall size={16} color="var(--lh-navy)" />
          <span style={{ fontSize: 15, fontWeight: 700, color: "var(--lh-navy)" }}>This week&apos;s calls</span>
          <span style={mutedStyle}>
            {formatDate(week.weekStart)} to {formatDate(week.weekEnd)} · {toGo} left · {checkedOff} checked off
          </span>
        </div>
        <Link href="/settings#call-reminders" style={{ ...linkButtonStyle, textDecoration: "none" }}>
          Call rules, email and calendar
        </Link>
      </div>

      {pausedUntil && (
        <div style={{ ...inputGroupStyle, fontSize: 13, color: "var(--lh-navy)", marginBottom: 12, padding: "8px 12px" }}>
          Reminder emails are paused through {formatDate(pausedUntil)}.{" "}
          <Link href="/settings#call-reminders" style={{ color: "var(--lh-teal)", fontWeight: 600 }}>
            Change
          </Link>
        </div>
      )}

      {sections.length === 0 && (
        <div style={{ ...mutedStyle, fontSize: 13.5, marginBottom: 8 }}>Nobody else is scheduled this week.</div>
      )}

      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        {sections.map((s) => {
          const isToday = s.key === "today";
          const open = expanded.has(s.key);
          const shown = !isToday || open ? s.rows : s.rows.slice(0, PER_DAY);
          return (
            <div key={s.key}>
              <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, color: isToday ? "var(--lh-navy)" : "var(--lh-navy-soft)", marginBottom: 6 }}>
                {s.title} ({s.rows.length})
              </div>
              {isToday ? (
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
                            {overdue > 0 && <span style={{ color: "#B42318", fontWeight: 600 }}>{` · ${overdue} day${overdue === 1 ? "" : "s"} overdue`}</span>}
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
              ) : (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
                  {shown.map((r) => (
                    <span
                      key={r.contact_id}
                      style={{ display: "inline-flex", alignItems: "center", gap: 2, background: "white", border: "1px solid var(--lh-blue-line)", borderRadius: 999, padding: "2px 4px 2px 10px" }}
                    >
                      <Link
                        href={`/contacts/${r.contact_id}`}
                        title={`${rhythmLabel(r.every_days)}${r.rhythm_from ? ` (${r.rhythm_from})` : ""}${r.phone ? ` · ${formatPhone(r.phone)}` : ""}`}
                        style={{ fontSize: 13, fontWeight: 600, color: "var(--lh-navy)", textDecoration: "none" }}
                      >
                        {fullName(r) || "Unnamed"}
                      </Link>
                      <button
                        type="button"
                        onClick={() => logCall(r)}
                        aria-label={`Log a call with ${fullName(r)} today`}
                        title="Called today"
                        style={{ display: "inline-flex", background: "none", border: "none", cursor: "pointer", color: "var(--lh-teal)", padding: "3px 5px" }}
                      >
                        <Check size={14} />
                      </button>
                    </span>
                  ))}
                </div>
              )}
              {isToday && s.rows.length > PER_DAY && (
                <button
                  type="button"
                  onClick={() =>
                    setExpanded((prev) => {
                      const n = new Set(prev);
                      open ? n.delete(s.key) : n.add(s.key);
                      return n;
                    })
                  }
                  style={{ ...linkButtonStyle, marginTop: 6 }}
                >
                  {open ? "Show fewer" : `Show all ${s.rows.length}`}
                </button>
              )}
            </div>
          );
        })}
      </div>

      {week.done.length > 0 && (
        <div style={{ marginTop: 14 }}>
          <div style={{ fontSize: 12, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, color: "var(--lh-navy-soft)", marginBottom: 6 }}>
            Checked off this week ({week.done.length})
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {week.done.map((r) => (
              <Link
                key={r.contact_id}
                href={`/contacts/${r.contact_id}`}
                style={{ display: "inline-flex", alignItems: "center", gap: 5, fontSize: 12.5, color: "var(--lh-teal)", background: "white", border: "1px solid var(--lh-blue-line)", borderRadius: 999, padding: "3px 10px", textDecoration: "none", fontWeight: 600 }}
              >
                <CheckCircle2 size={13} /> {fullName(r)}
              </Link>
            ))}
          </div>
        </div>
      )}
      {error && <div style={errorStyle}>{error}</div>}
    </div>
  );
}
