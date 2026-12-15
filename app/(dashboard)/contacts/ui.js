// Shared inline styles for the Contacts screens, matching the rest of the
// dashboard (plain inline styles + the --lh-* design tokens in globals.css).

export const pageStyle = { maxWidth: 1040, margin: "0 auto", padding: "36px 32px 60px" };

export const cardStyle = {
  background: "var(--lh-paper)",
  border: "1px solid var(--lh-line)",
  borderRadius: 12,
  padding: "16px 18px",
};

// The areas a person fills in (tags, notes, the edit form) sit in rounded
// boxes with a thin blue line, so they stand apart from read-only details.
export const inputAreaStyle = {
  background: "var(--lh-blue-wash)",
  border: "1px solid var(--lh-blue-line)",
  borderRadius: 14,
  padding: "16px 18px",
};

// A smaller box inside an input area (one tag group, the add-a-tag row).
export const inputGroupStyle = {
  background: "white",
  border: "1px solid var(--lh-blue-line)",
  borderRadius: 10,
  padding: "10px 12px",
};

export const labelStyle = {
  fontSize: 12,
  fontWeight: 600,
  color: "var(--lh-navy)",
  marginBottom: 4,
  display: "block",
};

export const inputStyle = {
  width: "100%",
  border: "1px solid var(--lh-blue-line)",
  borderRadius: 8,
  padding: "9px 11px",
  fontSize: 13.5,
  fontFamily: "inherit",
  color: "var(--lh-navy)",
  background: "white",
  boxSizing: "border-box",
};

export const primaryButtonStyle = {
  display: "inline-flex",
  alignItems: "center",
  gap: 6,
  background: "var(--lh-navy)",
  color: "white",
  border: "none",
  borderRadius: 8,
  padding: "9px 14px",
  fontSize: 13.5,
  fontWeight: 600,
  cursor: "pointer",
  textDecoration: "none",
  whiteSpace: "nowrap",
};

export const secondaryButtonStyle = {
  ...primaryButtonStyle,
  background: "white",
  color: "var(--lh-navy)",
  border: "1px solid var(--lh-line)",
};

export const linkButtonStyle = {
  background: "none",
  border: "none",
  padding: 0,
  color: "var(--lh-teal)",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
  fontFamily: "inherit",
};

export const mutedStyle = { fontSize: 12.5, color: "var(--lh-slate)" };

export const errorStyle = { fontSize: 12.5, color: "#B42318", marginTop: 6 };

const TAG_COLORS = {
  sport: { background: "#E8F1FB", color: "#1D4E89", border: "#C7DCF3" },
  team: { background: "#FDF3E1", color: "#8A5A00", border: "#F3DDAF" },
  activity: { background: "var(--lh-teal-soft)", color: "var(--lh-teal)", border: "#BFE0DC" },
  none: { background: "#F2F4F7", color: "var(--lh-navy-soft)", border: "var(--lh-line)" },
};

export function tagChipStyle(type, active = false) {
  const c = TAG_COLORS[type] || TAG_COLORS.none;
  return {
    display: "inline-flex",
    alignItems: "center",
    gap: 4,
    background: active ? "var(--lh-navy)" : c.background,
    color: active ? "white" : c.color,
    border: `1px solid ${active ? "var(--lh-navy)" : c.border}`,
    borderRadius: 999,
    padding: "2px 9px",
    fontSize: 12,
    fontWeight: 600,
    lineHeight: 1.6,
    whiteSpace: "nowrap",
  };
}

export const TAG_TYPE_LABELS = { sport: "Sport", team: "Team", activity: "Activity" };
