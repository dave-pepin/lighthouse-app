"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Upload, Download } from "lucide-react";
import { csvToImportRows, toCsv } from "@/lib/contacts";
import { runAction } from "@/lib/runAction";
import { importContactsChunk, finishImport } from "../actions";
import { cardStyle, primaryButtonStyle, secondaryButtonStyle, mutedStyle, errorStyle, labelStyle } from "../ui";

const CHUNK = 200;
const MAX_BYTES = 10 * 1024 * 1024;
const PREVIEW_FIELDS = ["first_name", "last_name", "phone", "email", "city", "closing_date", "tags"];
const FIELD_LABELS = {
  first_name: "First name", last_name: "Last name", phone: "Phone", phone_2: "Second phone", email: "Email",
  email_2: "Second email", street: "Street", city: "City", state: "State", zip: "ZIP", closing_date: "Closing date",
  anniversary_date: "Anniversary", birthday: "Birthday", spouse_name: "Spouse", kids: "Kids", tags: "Tags",
  interest_tags: "Tag types", notes: "Notes", last_contacted: "Last contacted",
};

export default function ImportClient() {
  const router = useRouter();
  const [fileName, setFileName] = useState("");
  const [parsed, setParsed] = useState(null);
  const [error, setError] = useState("");
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);

  const handleFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    setError("");
    setResult(null);
    setParsed(null);
    if (!file) return;
    if (file.size > MAX_BYTES) {
      setError("That file is over 10 MB. Split it into smaller files.");
      return;
    }
    const text = await file.text();
    const data = csvToImportRows(text);
    if (!data.mapping.some((m) => m.field === "first_name" || m.field === "last_name")) {
      setError("Couldn't find a first_name or last_name column in that file.");
      return;
    }
    if (data.rows.length === 0) {
      setError("That file has no rows under its header.");
      return;
    }
    setFileName(file.name);
    setParsed(data);
  };

  const handleImport = async () => {
    const rows = parsed.rows;
    const totals = { added: 0, merged: 0, skipped: [] };
    setError("");
    setProgress({ done: 0, total: rows.length });
    try {
      for (let i = 0; i < rows.length; i += CHUNK) {
        const r = await runAction(importContactsChunk(rows.slice(i, i + CHUNK)));
        totals.added += r.added;
        totals.merged += r.merged;
        totals.skipped.push(...(r.skipped || []));
        setProgress({ done: Math.min(i + CHUNK, rows.length), total: rows.length });
      }
      await runAction(finishImport());
      setResult(totals);
      setParsed(null);
      router.refresh();
    } catch (err) {
      setError(`${err.message} ${totals.added + totals.merged} rows were saved before it stopped.`);
    }
    setProgress(null);
  };

  const downloadSkipped = () => {
    const byRow = new Map(result.skipped.map((s) => [s.row, s.reason]));
    const csv = toCsv([...byRow.entries()].map(([row, reason]) => ({ row, reason })), [
      { label: "row in file", value: (r) => r.row },
      { label: "reason", value: (r) => r.reason },
    ]);
    const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = "skipped-rows.csv";
    a.click();
    URL.revokeObjectURL(url);
  };

  if (result) {
    return (
      <div style={cardStyle}>
        <div style={{ fontSize: 16, fontWeight: 700, color: "var(--lh-navy)", marginBottom: 8 }}>Import finished</div>
        <ul style={{ margin: "0 0 14px", paddingLeft: 18, fontSize: 14, color: "var(--lh-navy)", lineHeight: 1.7 }}>
          <li>{result.added.toLocaleString()} new contacts added</li>
          <li>{result.merged.toLocaleString()} merged into contacts you already had</li>
          <li>{result.skipped.length.toLocaleString()} rows skipped</li>
        </ul>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
          <Link href="/contacts" style={primaryButtonStyle}>
            Go to contacts
          </Link>
          {result.skipped.length > 0 && (
            <button type="button" onClick={downloadSkipped} style={secondaryButtonStyle}>
              <Download size={14} /> Download skipped rows
            </button>
          )}
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
      <div style={cardStyle}>
        <label style={{ ...secondaryButtonStyle, display: "inline-flex" }}>
          <Upload size={14} /> Choose a CSV file
          <input type="file" accept=".csv,text/csv" onChange={handleFile} style={{ display: "none" }} disabled={!!progress} />
        </label>
        {fileName && <span style={{ ...mutedStyle, marginLeft: 10 }}>{fileName}</span>}
        {error && <div style={errorStyle}>{error}</div>}
      </div>

      {parsed && (
        <>
          <div style={cardStyle}>
            <div style={{ ...labelStyle, marginBottom: 8 }}>Columns</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {parsed.mapping.map((m, i) => (
                <span
                  key={i}
                  style={{
                    fontSize: 12,
                    borderRadius: 6,
                    padding: "3px 8px",
                    background: m.field ? "var(--lh-teal-soft)" : "#F2F4F7",
                    color: m.field ? "var(--lh-teal)" : "var(--lh-slate)",
                  }}
                >
                  {m.header} {m.field ? `→ ${FIELD_LABELS[m.field]}` : "(not imported)"}
                </span>
              ))}
            </div>
          </div>

          <div style={{ ...cardStyle, overflowX: "auto" }}>
            <div style={{ ...labelStyle, marginBottom: 8 }}>
              First {Math.min(10, parsed.rows.length)} of {parsed.rows.length.toLocaleString()} rows
            </div>
            <table style={{ borderCollapse: "collapse", fontSize: 12.5, width: "100%" }}>
              <thead>
                <tr>
                  {PREVIEW_FIELDS.map((f) => (
                    <th key={f} style={{ textAlign: "left", padding: "4px 8px", color: "var(--lh-slate)", borderBottom: "1px solid var(--lh-line)", whiteSpace: "nowrap" }}>
                      {FIELD_LABELS[f]}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {parsed.rows.slice(0, 10).map((r) => (
                  <tr key={r._row}>
                    {PREVIEW_FIELDS.map((f) => (
                      <td key={f} style={{ padding: "4px 8px", borderBottom: "1px solid var(--lh-line)", color: "var(--lh-navy)", maxWidth: 220, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                        {r[f] || ""}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div style={{ display: "flex", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
            <button type="button" onClick={handleImport} style={primaryButtonStyle} disabled={!!progress}>
              {progress ? `Importing… ${progress.done.toLocaleString()} of ${progress.total.toLocaleString()}` : `Import ${parsed.rows.length.toLocaleString()} rows`}
            </button>
            {progress && <span style={mutedStyle}>Keep this page open until it finishes.</span>}
          </div>
        </>
      )}
    </div>
  );
}
