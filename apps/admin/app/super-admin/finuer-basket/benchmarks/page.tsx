"use client";

import { FormEvent, useEffect, useState } from "react";
import { Btn, Field, Panel, finuerBasketApi, inputStyle, tableStyle, tdStyle, thStyle } from "@/components/finuer-basket/admin-ui";
import { LoadingRows } from "@/components/loading-shimmer";

/*
 * Benchmarks are their own list now.
 *
 * Each one used to belong to a market, so this page opened with a market picker
 * and filtered itself by one, and adding "Nifty 50" for a second market meant
 * adding it twice. A benchmark is an index — it does not belong to a category of
 * basket. What it does need is the ticker its daily series is fetched under,
 * which this form never asked for: every benchmark was saved with a null symbol,
 * and a benchmark with no symbol produces no comparison at all.
 */
type Benchmark = {
  id: number;
  name: string;
  symbol: string | null;
  exchange: string | null;
};

export default function BenchmarksAdminPage() {
  const [rows, setRows] = useState<Benchmark[]>([]);
  const [name, setName] = useState("");
  const [symbol, setSymbol] = useState("");
  const [editId, setEditId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);

  async function loadBenchmarks() {
    setLoading(true);
    const r = await finuerBasketApi("/api/v1/admin/benchmarks");
    const j = await r.json();
    if (j.ok) setRows(j.data);
    setLoading(false);
  }

  useEffect(() => {
    loadBenchmarks();
  }, []);

  function resetForm() {
    setName("");
    setSymbol("");
    setEditId(null);
    setError("");
  }

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim()) {
      setError("Name is required");
      return;
    }
    if (!symbol.trim()) {
      setError("Ticker is required — without it this benchmark cannot be priced");
      return;
    }
    const r = await finuerBasketApi(
      editId ? `/api/v1/admin/benchmarks/${editId}` : "/api/v1/admin/benchmarks",
      {
        method: editId ? "PUT" : "POST",
        body: JSON.stringify({ name, symbol }),
      },
    );
    const j = await r.json();
    if (!j.ok) {
      setError(j.error || "Failed");
      return;
    }
    resetForm();
    loadBenchmarks();
  }

  async function remove(id: number) {
    if (
      !confirm(
        "Delete this benchmark?\n\nBaskets using it keep their holdings and history — they simply stop being compared against an index until a new one is chosen.",
      )
    ) {
      return;
    }
    const r = await finuerBasketApi(`/api/v1/admin/benchmarks/${id}`, { method: "DELETE" });
    const j = await r.json();
    if (!j.ok) alert(j.error || "Delete failed");
    else loadBenchmarks();
  }

  return (
    <div style={{ display: "grid", gap: 16, gridTemplateColumns: "1fr 320px" }}>
      <Panel title="Benchmarks">
        {loading ? (
          <LoadingRows />
        ) : (
          <table style={tableStyle}>
            <thead>
              <tr>
                {["Benchmark", "Ticker", "Actions"].map((h) => (
                  <th key={h} style={thStyle}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td style={tdStyle}>{row.name}</td>
                  <td style={tdStyle}>
                    {row.symbol ? (
                      <code>{row.symbol}</code>
                    ) : (
                      // Visible rather than blank: this is the one field that
                      // decides whether the comparison can be computed.
                      <span style={{ color: "#ef4444", fontSize: 12 }}>no ticker — not priced</span>
                    )}
                  </td>
                  <td style={tdStyle}>
                    <div style={{ display: "flex", gap: 8 }}>
                      <Btn
                        variant="ghost"
                        onClick={() => {
                          setEditId(row.id);
                          setName(row.name);
                          setSymbol(row.symbol ?? "");
                        }}
                      >
                        Edit
                      </Btn>
                      <Btn variant="danger" onClick={() => remove(row.id)}>
                        Delete
                      </Btn>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Panel>

      <Panel title={editId ? "Edit Benchmark" : "Add Benchmark"}>
        <form onSubmit={onSubmit}>
          <Field label="Benchmark Name *">
            <input style={inputStyle} value={name} onChange={(e) => setName(e.target.value)} placeholder="Nifty 50" />
          </Field>
          <Field label="Index Ticker *">
            <input
              style={inputStyle}
              value={symbol}
              onChange={(e) => setSymbol(e.target.value)}
              placeholder="^NSEI"
            />
          </Field>
          <p style={{ margin: "-6px 0 12px", fontSize: 11, color: "var(--text-muted)", lineHeight: 1.55 }}>
            The index this basket is measured against, day by day, from each
            basket&apos;s creation date. Verified tickers:{" "}
            <code>^NSEI</code> Nifty 50 · <code>^NSEBANK</code> Nifty Bank ·{" "}
            <code>^BSESN</code> Sensex · <code>^NSMIDCP</code> Nifty Next 50 ·{" "}
            <code>^NSEMDCP50</code> Nifty Midcap 50 · <code>^GSPC</code> S&amp;P 500 ·{" "}
            <code>^NDX</code> Nasdaq 100.
          </p>
          {error ? <p style={{ color: "#ef4444", fontSize: 12 }}>{error}</p> : null}
          <div style={{ display: "flex", gap: 8 }}>
            <Btn type="submit">{editId ? "Update" : "Add Benchmark"}</Btn>
            {editId ? <Btn variant="ghost" onClick={resetForm}>Cancel</Btn> : null}
          </div>
        </form>
      </Panel>
    </div>
  );
}
