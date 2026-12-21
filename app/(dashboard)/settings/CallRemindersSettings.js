"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { Copy, Check, RefreshCw, X, Plus } from "lucide-react";
import { RHYTHM_CHOICES, rhythmLabel } from "@/lib/callRhythm";
import { runAction } from "@/lib/runAction";
import { setTagCallRhythm, getCalendarLink, setCallDigestEnabled, setEmailsPausedUntil } from "../contacts/actions";
import { todayCentral } from "@/lib/callRhythm";
import { formatDate } from "@/lib/contacts";

const box = {
  background: "var(--lh-paper)",
  border: "1px solid var(--lh-line)",
  borderRadius: 12,
  padding: "16px 18px",
};
const input = {
  border: "1px solid var(--lh-blue-line)",
  borderRadius: 8,
  padding: "8px 10px",
  fontSize: 13.5,
  fontFamily: "inherit",
  color: "var(--lh-navy)",
  background: "white",
};
const button = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  background: "white",
  color: "var(--lh-navy)",
  border: "1px solid var(--lh-line)",
  borderRadius: 8,
  padding: "8px 12px",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
};
const muted = { fontSize: 12.5, color: "var(--lh-slate)" };

// Settings > Call reminders: how often to call each tag, and the private
// calendar link for Apple Calendar (app/api/calendar/[token]).
export default function CallRemindersSettings({ tags, calendarToken, host, digestEnabled = true, pausedUntil = null }) {
  const router = useRouter();
  const [tagId, setTagId] = useState("");
  const [days, setDays] = useState("30");
  const [token, setToken] = useState(calendarToken || "");
  const [copied, setCopied] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [digestOn, setDigestOn] = useState(digestEnabled !== false);
  const today = todayCentral();
  const activePause = pausedUntil && String(pausedUntil).slice(0, 10) >= today ? String(pausedUntil).slice(0, 10) : "";
  const [paused, setPaused] = useState(!!activePause);
  const [pauseUntil, setPauseUntil] = useState(activePause);
  const [pauseMsg, setPauseMsg] = useState("");

  const savePause = async (on, until) => {
    setError("");
    setPauseMsg("");
    if (on && !until) {
      setPaused(true);
      setPauseMsg("Pick the last day you'll be away, and the emails start again the next morning.");
      return;
    }
    try {
      await runAction(setEmailsPausedUntil(on ? until : null));
      setPaused(on);
      setPauseMsg(on ? `Paused through ${formatDate(until)}.` : "Emails are back on.");
      router.refresh();
    } catch (err) {
      setError(err.message);
    }
  };

  const rules = tags.filter((t) => t.call_every_days).sort((a, b) => a.call_every_days - b.call_every_days || a.name.localeCompare(b.name));
  const available = tags.filter((t) => !t.call_every_days);

  const run = async (promise) => {
    setError("");
    setBusy(true);
    try {
      const result = await runAction(promise);
      router.refresh();
      return result;
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const addRule = async (e) => {
    e.preventDefault();
    if (!tagId) {
      setError("Pick a tag first.");
      return;
    }
    await run(setTagCallRhythm(tagId, Number(days)));
    setTagId("");
  };

  const feedUrl = token ? `webcal://${host}/api/calendar/${token}.ics` : "";

  const makeLink = async (reset) => {
    if (reset && !confirm("Make a new link? The old one stops working, so you'll need to subscribe again in Calendar.")) return;
    const result = await run(getCalendarLink(reset));
    if (result?.token) setToken(result.token);
  };

  const copy = async () => {
    await navigator.clipboard.writeText(feedUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
      <div style={box}>
        <div style={{ fontSize: 14, fontWeight: 700, color: "var(--lh-navy)", marginBottom: 4 }}>How often to call each tag</div>
        <p style={{ ...muted, margin: "0 0 12px" }}>
          Anyone with the tag gets that rhythm. With two rules, the more frequent one wins. People already overdue
          when a rule starts are spread across its first cycle, not all due at once. You can override any one
          person on their contact page.
        </p>
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 12 }}>
          {rules.map((t) => (
            <div key={t.id} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", border: "1px solid var(--lh-blue-line)", borderRadius: 10, padding: "8px 12px", background: "var(--lh-blue-wash)" }}>
              <span style={{ fontSize: 14, fontWeight: 600, color: "var(--lh-navy)", flex: "1 1 120px" }}>{t.name}</span>
              <select
                value={String(t.call_every_days)}
                onChange={(e) => run(setTagCallRhythm(t.id, Number(e.target.value)))}
                disabled={busy}
                style={input}
                aria-label={`How often to call ${t.name}`}
              >
                {RHYTHM_CHOICES.map((c) => (
                  <option key={c.days} value={String(c.days)}>
                    {c.label}
                  </option>
                ))}
                {!RHYTHM_CHOICES.some((c) => c.days === t.call_every_days) && (
                  <option value={String(t.call_every_days)}>{rhythmLabel(t.call_every_days)}</option>
                )}
              </select>
              <span style={muted}>
                {t.count} contact{t.count === 1 ? "" : "s"}
              </span>
              <button
                type="button"
                onClick={() => run(setTagCallRhythm(t.id, null))}
                disabled={busy}
                aria-label={`Remove the rule for ${t.name}`}
                title="Remove rule"
                style={{ background: "none", border: "none", cursor: "pointer", color: "var(--lh-slate-light)", padding: 4 }}
              >
                <X size={14} />
              </button>
            </div>
          ))}
          {rules.length === 0 && <span style={muted}>No rules yet.</span>}
        </div>
        <form onSubmit={addRule} style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
          <select value={tagId} onChange={(e) => setTagId(e.target.value)} style={{ ...input, flex: "1 1 160px" }} aria-label="Tag">
            <option value="">Choose a tag…</option>
            {available.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name} ({t.count})
              </option>
            ))}
          </select>
          <select value={days} onChange={(e) => setDays(e.target.value)} style={input} aria-label="How often">
            {RHYTHM_CHOICES.map((c) => (
              <option key={c.days} value={String(c.days)}>
                {c.label}
              </option>
            ))}
          </select>
          <button type="submit" style={button} disabled={busy}>
            <Plus size={14} /> Add rule
          </button>
        </form>
        <p style={{ ...muted, margin: "8px 0 0" }}>
          Need a tag that isn&apos;t listed, like &ldquo;warm&rdquo;? Add it in Contacts, then Manage tags.
        </p>
      </div>

      <div style={box}>
        <label style={{ display: "flex", alignItems: "flex-start", gap: 10, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={digestOn}
            disabled={busy}
            onChange={async (e) => {
              const next = e.target.checked;
              setDigestOn(next);
              setError("");
              try {
                await runAction(setCallDigestEnabled(next));
              } catch (err) {
                setDigestOn(!next);
                setError(err.message);
              }
            }}
            style={{ marginTop: 3 }}
          />
          <span>
            <span style={{ fontSize: 14, fontWeight: 700, color: "var(--lh-navy)", display: "block" }}>Weekday call email</span>
            <span style={{ ...muted, display: "block", marginTop: 2 }}>
              Monday to Friday around 7am. Monday&apos;s lists everyone to call that week; each day after lists
              who&apos;s still left (anyone overdue first) and who you&apos;ve checked off. No email once everyone&apos;s done.
            </span>
          </span>
        </label>
      </div>

      <div style={{ ...box, borderColor: paused ? "var(--lh-blue-line)" : "var(--lh-line)", background: paused ? "var(--lh-blue-wash)" : box.background }}>
        <label style={{ display: "flex", alignItems: "flex-start", gap: 10, cursor: "pointer" }}>
          <input
            type="checkbox"
            checked={paused}
            onChange={(e) => (e.target.checked ? (setPaused(true), pauseUntil && savePause(true, pauseUntil)) : savePause(false, null))}
            style={{ marginTop: 3 }}
          />
          <span>
            <span style={{ fontSize: 14, fontWeight: 700, color: "var(--lh-navy)", display: "block" }}>Pause reminder emails (sick or on vacation)</span>
            <span style={{ ...muted, display: "block", marginTop: 2 }}>
              Stops the weekday call email and the Friday anniversary email until you&apos;re back. Your calls
              stay on the This week list in Lighthouse; anything you miss carries over.
            </span>
          </span>
        </label>
        {paused && (
          <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 10, marginLeft: 26 }}>
            <label htmlFor="pause-until" style={{ fontSize: 13, color: "var(--lh-navy)" }}>
              Last day away
            </label>
            <input
              id="pause-until"
              type="date"
              min={today}
              value={pauseUntil}
              onChange={(e) => {
                setPauseUntil(e.target.value);
                if (e.target.value) savePause(true, e.target.value);
              }}
              style={input}
            />
          </div>
        )}
        {pauseMsg && <div style={{ ...muted, color: "var(--lh-teal)", fontWeight: 600, marginTop: 8, marginLeft: 26 }}>{pauseMsg}</div>}
      </div>

      <div style={box}>
        <div style={{ fontSize: 14, fontWeight: 700, color: "var(--lh-navy)", marginBottom: 4 }}>Apple Calendar</div>
        <p style={{ ...muted, margin: "0 0 12px" }}>
          Subscribe once and each day you have calls due shows as an all-day &ldquo;Calls due&rdquo; event with the
          names and numbers. Calls you haven&apos;t made yet roll forward to today. Calendar checks for changes about
          once an hour.
        </p>
        {token ? (
          <>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
              <input readOnly value={feedUrl} onFocus={(e) => e.target.select()} style={{ ...input, flex: "1 1 280px", fontSize: 12.5 }} aria-label="Calendar link" />
              <button type="button" onClick={copy} style={button}>
                {copied ? <Check size={14} /> : <Copy size={14} />} {copied ? "Copied" : "Copy"}
              </button>
              <a href={feedUrl} style={{ ...button, textDecoration: "none" }}>
                Open in Calendar
              </a>
            </div>
            <ol style={{ ...muted, margin: "12px 0 0", paddingLeft: 18, lineHeight: 1.6 }}>
              <li>On your Mac, click <strong>Open in Calendar</strong> (or in Calendar choose File, New Calendar Subscription, and paste the link).</li>
              <li>Set <strong>Location</strong> to iCloud so it shows on your iPhone too, and <strong>Auto-refresh</strong> to every hour.</li>
            </ol>
            <p style={{ ...muted, margin: "10px 0 0" }}>
              Anyone with this link can see the names and numbers in it, so keep it to yourself.{" "}
              <button type="button" onClick={() => makeLink(true)} disabled={busy} style={{ background: "none", border: "none", padding: 0, color: "var(--lh-teal)", fontWeight: 600, cursor: "pointer", fontSize: 12.5, display: "inline-flex", alignItems: "center", gap: 4 }}>
                <RefreshCw size={12} /> Make a new link
              </button>
            </p>
          </>
        ) : (
          <button type="button" onClick={() => makeLink(false)} disabled={busy} style={button}>
            Create my calendar link
          </button>
        )}
      </div>
      {error && <div style={{ fontSize: 13, color: "#B42318" }}>{error}</div>}
    </div>
  );
}
