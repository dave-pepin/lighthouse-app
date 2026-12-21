"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Search, Plus, Upload, Tags, Copy, Download, Bookmark, X, ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight, Trash2 } from "lucide-react";
import { filtersToParams, hasAnyFilter, EMPTY_FILTERS, fullName, formatDate, formatPhone, pageWindow, MISSING_FIELDS, toCsv, EXPORT_COLUMNS } from "@/lib/contacts";
import { runAction, fireAction } from "@/lib/runAction";
import { saveGroup, deleteGroup, listMatchingContacts, deleteContacts } from "./actions";
import CallsDue from "./CallsDue";
import {
  pageStyle,
  cardStyle,
  inputStyle,
  labelStyle,
  primaryButtonStyle,
  secondaryButtonStyle,
  linkButtonStyle,
  mutedStyle,
  errorStyle,
  tagChipStyle,
} from "./ui";

function hrefFor(filters, page = 1) {
  const p = filtersToParams(filters);
  if (page > 1) p.set("page", String(page));
  const s = p.toString();
  return s ? `/contacts?${s}` : "/contacts";
}

function sameFilters(a, b) {
  return filtersToParams(a).toString() === filtersToParams(b).toString();
}

export default function ContactsClient({ filters, rows, total, loadError, currentPage, pageSize, tags, groups, callSchedule = [], today, emailsPausedUntil = null }) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [q, setQ] = useState(filters.q);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [groupName, setGroupName] = useState("");
  const [savingGroup, setSavingGroup] = useState(false);
  const [showGroupForm, setShowGroupForm] = useState(false);
  const [busy, setBusy] = useState("");
  const debounceRef = useRef(null);
  // Contacts ticked for a batch delete. Kept across pages and searches, so
  // the agent can tick a few here, search, tick a few more, then delete.
  const [selected, setSelected] = useState(() => new Set());
  const [deleting, setDeleting] = useState(false);

  // Keep the box in step when the URL changes from elsewhere (a group link, Clear).
  useEffect(() => setQ(filters.q), [filters.q]);

  const apply = (patch) => {
    const next = { ...filters, ...patch };
    startTransition(() => router.replace(hrefFor(next), { scroll: false }));
  };

  const onSearchChange = (value) => {
    setQ(value);
    clearTimeout(debounceRef.current);
    debounceRef.current = setTimeout(() => apply({ q: value }), 300);
  };

  const tagById = Object.fromEntries(tags.map((t) => [t.id, t]));
  const selectedTags = filters.tags.map((id) => tagById[id]).filter(Boolean);
  const availableTags = tags.filter((t) => !filters.tags.includes(t.id));

  const flash = (message) => {
    setNotice(message);
    setTimeout(() => setNotice(""), 3000);
  };

  const handleCopyEmails = async () => {
    setError("");
    setBusy("emails");
    try {
      const all = await runAction(listMatchingContacts(filters));
      const emails = [...new Set(all.map((c) => c.email || c.email_2).filter(Boolean))];
      if (emails.length === 0) {
        setError("None of these contacts has an email address.");
      } else {
        await navigator.clipboard.writeText(emails.join("; "));
        flash(`Copied ${emails.length} email address${emails.length === 1 ? "" : "es"}. Paste them into Bcc in Outlook.`);
      }
    } catch (err) {
      setError(err.message || "Couldn't copy those emails.");
    }
    setBusy("");
  };

  const handleExport = async () => {
    setError("");
    setBusy("export");
    try {
      const all = await runAction(listMatchingContacts(filters));
      const csv = toCsv(all, EXPORT_COLUMNS);
      const blob = new Blob(["﻿" + csv], { type: "text/csv;charset=utf-8" });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `contacts-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setError(err.message || "Couldn't export those contacts.");
    }
    setBusy("");
  };

  const toggleSelected = (id, on) =>
    setSelected((prev) => {
      const next = new Set(prev);
      on ? next.add(id) : next.delete(id);
      return next;
    });

  const pageIds = rows.map((c) => c.id);
  const allOnPageSelected = pageIds.length > 0 && pageIds.every((id) => selected.has(id));

  const toggleSelectPage = (on) =>
    setSelected((prev) => {
      const next = new Set(prev);
      pageIds.forEach((id) => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  const handleSelectAllMatching = async () => {
    setError("");
    setBusy("select");
    try {
      const all = await runAction(listMatchingContacts(filters));
      setSelected((prev) => new Set([...prev, ...all.map((c) => c.id)]));
    } catch (err) {
      setError(err.message || "Couldn't select those contacts.");
    }
    setBusy("");
  };

  const handleDeleteSelected = async () => {
    const n = selected.size;
    if (!n) return;
    if (!confirm(`Delete ${n.toLocaleString()} contact${n === 1 ? "" : "s"}? Their notes and tags go with them. This can't be undone.`)) return;
    setError("");
    setDeleting(true);
    try {
      const { deleted } = await runAction(deleteContacts([...selected]));
      setSelected(new Set());
      flash(`Deleted ${deleted.toLocaleString()} contact${deleted === 1 ? "" : "s"}.`);
      router.refresh();
    } catch (err) {
      setError(err.message || "Couldn't delete those contacts.");
    }
    setDeleting(false);
  };

  const handleSaveGroup = async (e) => {
    e.preventDefault();
    setError("");
    setSavingGroup(true);
    try {
      await runAction(saveGroup(groupName, filters));
      setGroupName("");
      setShowGroupForm(false);
      flash("Group saved.");
    } catch (err) {
      setError(err.message);
    }
    setSavingGroup(false);
  };

  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const anyFilter = hasAnyFilter(filters);

  return (
    <div style={pageStyle}>
      <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 22 }}>
        <div>
          <h1 className="lh-display" style={{ fontSize: 28, fontWeight: 600, margin: 0 }}>
            Contacts
          </h1>
          <p style={{ fontSize: 14, color: "var(--lh-slate)", marginTop: 4, marginBottom: 0 }}>
            Your past clients and sphere, searchable by what they care about.
          </p>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link href="/contacts/tags" style={secondaryButtonStyle}>
            <Tags size={15} /> Manage tags
          </Link>
          <Link href="/contacts/import" style={secondaryButtonStyle}>
            <Upload size={15} /> Import
          </Link>
          <Link href="/contacts/new" style={primaryButtonStyle}>
            <Plus size={15} /> Add contact
          </Link>
        </div>
      </div>

      <CallsDue schedule={callSchedule} today={today} hasRules={tags.some((t) => t.callEveryDays) || callSchedule.length > 0} pausedUntil={emailsPausedUntil} />

      <div className="lh-contacts-layout">
        <aside style={{ display: "flex", flexDirection: "column", gap: 14 }}>
          <div style={cardStyle}>
            <div style={{ ...labelStyle, marginBottom: 8 }}>Saved groups</div>
            <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
              <GroupLink label="All contacts" href="/contacts" active={!anyFilter} />
              {groups.map((g) => (
                <div key={g.id} style={{ display: "flex", alignItems: "center", gap: 4 }}>
                  <GroupLink label={g.name} href={hrefFor(g.filters)} active={anyFilter && sameFilters(g.filters, filters)} />
                  <button
                    type="button"
                    aria-label={`Delete group ${g.name}`}
                    title="Delete group"
                    onClick={() => {
                      if (confirm(`Delete the group "${g.name}"? The contacts in it aren't affected.`)) {
                        fireAction(deleteGroup(g.id));
                      }
                    }}
                    style={{ background: "none", border: "none", cursor: "pointer", color: "var(--lh-slate-light)", padding: 4 }}
                  >
                    <X size={13} />
                  </button>
                </div>
              ))}
              {groups.length === 0 && (
                <p style={{ ...mutedStyle, margin: "4px 0 0" }}>
                  Set some filters, then &ldquo;Save as group&rdquo; to keep a list like &ldquo;NFL fans&rdquo;.
                </p>
              )}
            </div>
          </div>
        </aside>

        <section style={{ minWidth: 0 }}>
          <div style={{ ...cardStyle, marginBottom: 14 }}>
            <div style={{ position: "relative", marginBottom: 12 }}>
              <Search size={16} color="var(--lh-slate)" style={{ position: "absolute", left: 11, top: 11 }} />
              <input
                type="search"
                value={q}
                onChange={(e) => onSearchChange(e.target.value)}
                placeholder="Search names, phones, emails, addresses, spouses, kids, tags and notes"
                aria-label="Search contacts"
                style={{ ...inputStyle, paddingLeft: 34, fontSize: 14.5 }}
              />
            </div>

            <div className="lh-contacts-filters">
              <div>
                <label style={labelStyle} htmlFor="tag-filter">Tags</label>
                <select
                  id="tag-filter"
                  value=""
                  onChange={(e) => e.target.value && apply({ tags: [...filters.tags, e.target.value] })}
                  style={inputStyle}
                >
                  <option value="">Add a tag…</option>
                  {availableTags.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.name} ({t.count})
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label style={labelStyle} htmlFor="contacted-filter">Not contacted in</label>
                <select
                  id="contacted-filter"
                  value={filters.notContactedMonths || ""}
                  onChange={(e) => apply({ notContactedMonths: e.target.value ? Number(e.target.value) : null })}
                  style={inputStyle}
                >
                  <option value="">Any time</option>
                  <option value="3">3 months</option>
                  <option value="6">6 months</option>
                  <option value="12">12 months</option>
                </select>
              </div>
              <div>
                <label style={labelStyle} htmlFor="closed-from">Closed between</label>
                <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                  <input id="closed-from" type="date" value={filters.closedFrom} onChange={(e) => apply({ closedFrom: e.target.value })} style={inputStyle} aria-label="Closed on or after" />
                  <input type="date" value={filters.closedTo} onChange={(e) => apply({ closedTo: e.target.value })} style={inputStyle} aria-label="Closed on or before" />
                </div>
              </div>
              <div>
                <label style={labelStyle} htmlFor="place-filter">City or ZIP</label>
                <PlaceInput value={filters.place} onCommit={(place) => apply({ place })} />
              </div>
            </div>

            <div style={{ display: "flex", gap: 16, flexWrap: "wrap", alignItems: "center", marginTop: 12 }}>
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--lh-navy)" }}>
                <input type="checkbox" checked={filters.birthdayThisMonth} onChange={(e) => apply({ birthdayThisMonth: e.target.checked })} />
                Birthday this month
              </label>
              <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--lh-navy)" }}>
                <input type="checkbox" checked={filters.anniversaryThisMonth} onChange={(e) => apply({ anniversaryThisMonth: e.target.checked })} />
                Home anniversary this month
              </label>
            </div>

            <div style={{ display: "flex", gap: 14, flexWrap: "wrap", alignItems: "center", marginTop: 10 }}>
              <span style={{ ...labelStyle, marginBottom: 0 }}>Missing:</span>
              {MISSING_FIELDS.map((m) => (
                <label key={m.key} style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 13, color: "var(--lh-navy)" }}>
                  <input
                    type="checkbox"
                    checked={filters.missing.includes(m.key)}
                    onChange={(e) =>
                      apply({
                        missing: e.target.checked ? [...filters.missing, m.key] : filters.missing.filter((k) => k !== m.key),
                      })
                    }
                  />
                  {m.label}
                </label>
              ))}
              {anyFilter && (
                <button type="button" style={linkButtonStyle} onClick={() => { setQ(""); apply(EMPTY_FILTERS); }}>
                  Clear filters
                </button>
              )}
            </div>

            {selectedTags.length > 0 && (
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center", marginTop: 12 }}>
                {selectedTags.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => apply({ tags: filters.tags.filter((id) => id !== t.id) })}
                    style={{ ...tagChipStyle(t.type, true), cursor: "pointer" }}
                    aria-label={`Remove tag filter ${t.name}`}
                  >
                    {t.name} <X size={11} />
                  </button>
                ))}
                {selectedTags.length > 1 && (
                  <span style={{ display: "inline-flex", border: "1px solid var(--lh-line)", borderRadius: 999, overflow: "hidden", marginLeft: 4 }}>
                    {["any", "all"].map((mode) => (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => apply({ tagMode: mode })}
                        style={{
                          border: "none",
                          padding: "3px 10px",
                          fontSize: 12,
                          fontWeight: 600,
                          cursor: "pointer",
                          background: filters.tagMode === mode ? "var(--lh-navy)" : "white",
                          color: filters.tagMode === mode ? "white" : "var(--lh-navy)",
                        }}
                      >
                        {mode === "any" ? "Any of these" : "All of these"}
                      </button>
                    ))}
                  </span>
                )}
              </div>
            )}
          </div>

          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, flexWrap: "wrap", marginBottom: 10 }}>
            <div style={{ fontSize: 13.5, color: "var(--lh-navy)", fontWeight: 600 }}>
              {isPending ? "Searching…" : `${total.toLocaleString()} contact${total === 1 ? "" : "s"}`}
            </div>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              {anyFilter && (
                <button type="button" style={secondaryButtonStyle} onClick={() => setShowGroupForm((v) => !v)}>
                  <Bookmark size={14} /> Save as group
                </button>
              )}
              <button type="button" style={secondaryButtonStyle} onClick={handleCopyEmails} disabled={!total || busy === "emails"}>
                <Copy size={14} /> {busy === "emails" ? "Copying…" : "Copy emails"}
              </button>
              <button type="button" style={secondaryButtonStyle} onClick={handleExport} disabled={!total || busy === "export"}>
                <Download size={14} /> {busy === "export" ? "Exporting…" : "Export CSV"}
              </button>
            </div>
          </div>

          {totalPages > 1 && (
            <div style={{ marginBottom: 10 }}>
              <Pager filters={filters} currentPage={currentPage} totalPages={totalPages} compact />
            </div>
          )}

          {showGroupForm && (
            <form onSubmit={handleSaveGroup} style={{ ...cardStyle, display: "flex", gap: 8, alignItems: "center", marginBottom: 10, flexWrap: "wrap" }}>
              <input
                autoFocus
                value={groupName}
                onChange={(e) => setGroupName(e.target.value)}
                placeholder='Group name, e.g. "NFL fans"'
                style={{ ...inputStyle, flex: "1 1 220px", width: "auto" }}
                aria-label="Group name"
              />
              <button type="submit" style={primaryButtonStyle} disabled={savingGroup}>
                {savingGroup ? "Saving…" : "Save group"}
              </button>
              <span style={mutedStyle}>The group updates itself as contacts change.</span>
            </form>
          )}

          {notice && <div style={{ ...cardStyle, background: "var(--lh-teal-soft)", borderColor: "#BFE0DC", fontSize: 13, marginBottom: 10 }}>{notice}</div>}
          {(error || loadError) && <div style={{ ...errorStyle, marginBottom: 10 }}>{error || loadError}</div>}

          {rows.length > 0 && (
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                flexWrap: "wrap",
                padding: "8px 14px",
                marginBottom: 8,
                borderRadius: 10,
                border: `1px solid ${selected.size ? "var(--lh-blue-line)" : "transparent"}`,
                background: selected.size ? "var(--lh-blue-wash)" : "transparent",
              }}
            >
              <label style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 13, color: "var(--lh-navy)", cursor: "pointer" }}>
                <input type="checkbox" checked={allOnPageSelected} onChange={(e) => toggleSelectPage(e.target.checked)} />
                Select this page
              </label>
              {total > rows.length && (
                <button type="button" style={linkButtonStyle} onClick={handleSelectAllMatching} disabled={busy === "select"}>
                  {busy === "select" ? "Selecting…" : `Select all ${total.toLocaleString()}${anyFilter ? " matching" : ""}`}
                </button>
              )}
              {selected.size > 0 && (
                <>
                  <span style={{ fontSize: 13, fontWeight: 700, color: "var(--lh-navy)" }}>{selected.size.toLocaleString()} selected</span>
                  <button type="button" style={linkButtonStyle} onClick={() => setSelected(new Set())}>
                    Clear selection
                  </button>
                  <button
                    type="button"
                    onClick={handleDeleteSelected}
                    disabled={deleting}
                    style={{ ...primaryButtonStyle, background: "#B42318", marginLeft: "auto", padding: "7px 12px" }}
                  >
                    <Trash2 size={14} /> {deleting ? "Deleting…" : `Delete ${selected.size.toLocaleString()}`}
                  </button>
                </>
              )}
            </div>
          )}

          <div style={{ ...cardStyle, padding: 0, overflow: "hidden" }}>
            {rows.map((c, i) => (
              <ContactRow
                key={c.id}
                contact={c}
                first={i === 0}
                checked={selected.has(c.id)}
                onCheck={(on) => toggleSelected(c.id, on)}
              />
            ))}
            {rows.length === 0 && !loadError && (
              <div style={{ padding: "28px 18px", textAlign: "center", ...mutedStyle, fontSize: 14 }}>
                {anyFilter ? (
                  "No contacts match these filters."
                ) : (
                  <>
                    No contacts yet. <Link href="/contacts/import" style={{ color: "var(--lh-teal)", fontWeight: 600 }}>Import your list</Link> or{" "}
                    <Link href="/contacts/new" style={{ color: "var(--lh-teal)", fontWeight: 600 }}>add one</Link>.
                  </>
                )}
              </div>
            )}
          </div>

          {totalPages > 1 && <Pager filters={filters} currentPage={currentPage} totalPages={totalPages} />}
        </section>
      </div>
    </div>
  );
}

function GroupLink({ label, href, active }) {
  return (
    <Link
      href={href}
      style={{
        flex: 1,
        display: "block",
        padding: "6px 8px",
        borderRadius: 7,
        fontSize: 13.5,
        fontWeight: active ? 700 : 500,
        color: "var(--lh-navy)",
        background: active ? "var(--lh-teal-soft)" : "transparent",
        textDecoration: "none",
        overflow: "hidden",
        textOverflow: "ellipsis",
        whiteSpace: "nowrap",
      }}
    >
      {label}
    </Link>
  );
}

function PlaceInput({ value, onCommit }) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  return (
    <input
      id="place-filter"
      value={draft}
      onChange={(e) => setDraft(e.target.value)}
      onBlur={() => draft !== value && onCommit(draft)}
      onKeyDown={(e) => e.key === "Enter" && onCommit(draft)}
      placeholder="Sioux City or 51106"
      style={inputStyle}
    />
  );
}

// First / Previous / numbered pages / Next / Last, plus a "Go to page" box
// for jumping straight to any page.
function Pager({ filters, currentPage, totalPages, compact = false }) {
  const router = useRouter();
  const [goTo, setGoTo] = useState("");
  const jump = (e) => {
    e.preventDefault();
    const n = Math.min(totalPages, Math.max(1, parseInt(goTo, 10) || 0));
    if (!n) return;
    setGoTo("");
    router.push(hrefFor(filters, n));
  };
  return (
    <nav
      aria-label="Pages"
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 6,
        flexWrap: "wrap",
        marginTop: compact ? 0 : 20,
      }}
    >
      <PageLink href={hrefFor(filters, 1)} enabled={currentPage > 1} label="First page">
        <ChevronsLeft size={15} />
        {!compact && " First"}
      </PageLink>
      <PageLink href={hrefFor(filters, currentPage - 1)} enabled={currentPage > 1} label="Previous page">
        <ChevronLeft size={15} />
        {!compact && " Previous"}
      </PageLink>
      {pageWindow(currentPage, totalPages).map((p, i) =>
        p === "…" ? (
          <span key={`gap-${i}`} style={{ ...mutedStyle, padding: "0 2px" }}>
            …
          </span>
        ) : (
          <PageLink key={p} href={hrefFor(filters, p)} enabled current={p === currentPage} label={`Page ${p}`}>
            {p}
          </PageLink>
        )
      )}
      <PageLink href={hrefFor(filters, currentPage + 1)} enabled={currentPage < totalPages} label="Next page">
        {!compact && "Next "}
        <ChevronRight size={15} />
      </PageLink>
      <PageLink href={hrefFor(filters, totalPages)} enabled={currentPage < totalPages} label="Last page">
        {!compact && "Last "}
        <ChevronsRight size={15} />
      </PageLink>
      {!compact && (
        <form onSubmit={jump} style={{ display: "flex", alignItems: "center", gap: 6, marginLeft: 8 }}>
          <label htmlFor="go-to-page" style={mutedStyle}>
            Go to page
          </label>
          <input
            id="go-to-page"
            type="number"
            min={1}
            max={totalPages}
            value={goTo}
            onChange={(e) => setGoTo(e.target.value)}
            placeholder={String(currentPage)}
            style={{ ...inputStyle, width: 64, padding: "6px 8px" }}
          />
          <span style={mutedStyle}>of {totalPages}</span>
          <button type="submit" style={{ ...secondaryButtonStyle, padding: "6px 10px" }}>
            Go
          </button>
        </form>
      )}
    </nav>
  );
}

function PageLink({ href, enabled, current = false, label, children }) {
  return (
    <Link
      href={enabled ? href : "#"}
      aria-disabled={!enabled}
      aria-label={label}
      aria-current={current ? "page" : undefined}
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        gap: 4,
        minWidth: 34,
        padding: "7px 10px",
        borderRadius: 8,
        border: `1px solid ${current ? "var(--lh-navy)" : "var(--lh-line)"}`,
        background: current ? "var(--lh-navy)" : "white",
        fontSize: 13,
        fontWeight: 600,
        color: current ? "white" : enabled ? "var(--lh-navy-soft)" : "var(--lh-slate-light)",
        textDecoration: "none",
        pointerEvents: enabled ? "auto" : "none",
        opacity: enabled ? 1 : 0.5,
      }}
    >
      {children}
    </Link>
  );
}

function ContactRow({ contact: c, first, checked, onCheck }) {
  const place = [c.city, c.state].filter(Boolean).join(", ");
  const tags = c.tags || [];
  return (
    <div
      style={{
        display: "flex",
        alignItems: "stretch",
        borderTop: first ? "none" : "1px solid var(--lh-line)",
        background: checked ? "var(--lh-blue-wash)" : undefined,
      }}
    >
      <label style={{ display: "flex", alignItems: "flex-start", padding: "15px 0 13px 16px", cursor: "pointer" }}>
        <input type="checkbox" checked={checked} onChange={(e) => onCheck(e.target.checked)} aria-label={`Select ${fullName(c) || "contact"}`} />
      </label>
      <Link href={`/contacts/${c.id}`} className="lh-contact-row" style={{ flex: 1, minWidth: 0 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontSize: 14.5, fontWeight: 600, color: "var(--lh-navy)" }}>{fullName(c) || "Unnamed"}</div>
        <div style={{ ...mutedStyle, marginTop: 2, display: "flex", flexWrap: "wrap", columnGap: 24, rowGap: 2 }}>
          {c.phone && <span style={{ whiteSpace: "nowrap" }}>{formatPhone(c.phone)}</span>}
          {c.email && <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap", maxWidth: "100%" }}>{c.email}</span>}
          {!c.phone && !c.email && <span>No phone or email</span>}
        </div>
        {tags.length > 0 && (
          <div style={{ display: "flex", gap: 4, flexWrap: "wrap", marginTop: 6 }}>
            {tags.slice(0, 6).map((t) => (
              <span key={t.id} style={tagChipStyle(t.type)}>
                {t.name}
              </span>
            ))}
            {tags.length > 6 && <span style={mutedStyle}>+{tags.length - 6}</span>}
          </div>
        )}
      </div>
      <div style={{ textAlign: "right", flexShrink: 0 }}>
        {place && <div style={{ fontSize: 13, color: "var(--lh-navy-soft)" }}>{place}</div>}
        <div style={{ ...mutedStyle, marginTop: 2 }}>
          {c.last_contacted_at ? `Last contacted ${formatDate(c.last_contacted_at)}` : "Not contacted yet"}
        </div>
        {c.closing_date && <div style={{ ...mutedStyle, marginTop: 2 }}>Closed {formatDate(c.closing_date)}</div>}
      </div>
      </Link>
    </div>
  );
}
