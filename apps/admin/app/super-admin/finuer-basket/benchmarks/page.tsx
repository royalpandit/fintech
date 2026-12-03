"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { Btn, Field, Panel, finuerBasketApi, inputStyle, tableStyle, tdStyle, thStyle } from "@/components/finuer-basket/admin-ui";
import { LoadingRows } from "@/components/loading-shimmer";

/*
 * Benchmarks are chosen from the feed, not typed.
 *
 * Two things used to be hand-entered here — a display name and nothing else —
 * and the ticker the comparison is actually fetched under was never asked for,
 * so every benchmark was saved with a null symbol and the index side of every
 * basket came back empty. Typing the ticker instead is no better: a wrong one
 * looks exactly like a right one until a basket shows an empty index column.
 * ^CNXMIDCAP and ^CRSMID both read like real Nifty tickers and neither exists.
 *
 * So the list comes from Yahoo's index search, the name and ticker come with it,
 * and each saved row shows its live level — which is the cheapest possible proof
 * that the ticker resolves to something.
 */
type Benchmark = {
  id: number;
  name: string;
  symbol: string | null;
  exchange: string | null;
  price: number | null;
  changePct: number | null;
};

type YahooIndex = { symbol: string; name: string; exchange: string; kind: "index" | "etf" };

const fmtLevel = (n: number | null) =>
  n == null ? "—" : n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export default function BenchmarksAdminPage() {
  const [rows, setRows] = useState<Benchmark[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const [query, setQuery] = useState("");
  const [results, setResults] = useState<YahooIndex[]>([]);
  const [searching, setSearching] = useState(false);
  const [searched, setSearched] = useState(false);
  const [adding, setAdding] = useState<string | null>(null);

  const [editId, setEditId] = useState<number | null>(null);
  const [editName, setEditName] = useState("");

  const searchSeq = useRef(0);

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

  /*
   * Debounced, and the stale reply is dropped.
   *
   * Typing "nifty" is five requests, and they do not come back in order — the
   * one-letter search can land after the five-letter one and replace a good
   * list with a broad one. The sequence number is what makes the last request
   * the one that wins, rather than the last response.
   */
  useEffect(() => {
    const q = query.trim();
    if (q.length < 2) {
      setResults([]);
      setSearched(false);
      return;
    }

    const seq = ++searchSeq.current;
    setSearching(true);
    const timer = setTimeout(async () => {
      try {
        const r = await finuerBasketApi(`/api/v1/admin/benchmarks/search?q=${encodeURIComponent(q)}`);
        const j = await r.json();
        if (seq !== searchSeq.current) return;
        setResults(j.ok ? j.data : []);
        setSearched(true);
      } finally {
        if (seq === searchSeq.current) setSearching(false);
      }
    }, 350);

    return () => clearTimeout(timer);
  }, [query]);

  async function add(index: YahooIndex) {
    setError("");
    setAdding(index.symbol);
    try {
      const r = await finuerBasketApi("/api/v1/admin/benchmarks", {
        method: "POST",
        body: JSON.stringify({ name: index.name, symbol: index.symbol, exchange: index.exchange || "NSE" }),
      });
      const j = await r.json();
      if (!j.ok) {
        setError(j.error || "Could not add this index");
        return;
      }
      setQuery("");
      setResults([]);
      setSearched(false);
      loadBenchmarks();
    } finally {
      setAdding(null);
    }
  }

  async function rename(e: FormEvent) {
    e.preventDefault();
    if (editId == null || !editName.trim()) return;
    const r = await finuerBasketApi(`/api/v1/admin/benchmarks/${editId}`, {
      method: "PUT",
      body: JSON.stringify({ name: editName }),
    });
    const j = await r.json();
    if (!j.ok) {
      setError(j.error || "Rename failed");
      return;
    }
    setEditId(null);
    setEditName("");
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
    <div style={{ display: "grid", gap: 16, gridTemplateColumns: "1fr 360px" }}>
      <Panel title="Benchmarks">
        {loading ? (
          <LoadingRows />
        ) : rows.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: "var(--text-muted)" }}>
            No benchmarks yet. Search for an index on the right — Nifty 50, Sensex, S&amp;P 500 —
            and add it.
          </p>
        ) : (
          <table style={tableStyle}>
            <thead>
              <tr>
                {["Benchmark", "Ticker", "Level now", "Actions"].map((h) => (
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
                      <span style={{ color: "#ef4444", fontSize: 12 }}>no ticker</span>
                    )}
                  </td>
                  <td style={tdStyle}>
                    {/* A saved ticker that the feed does not recognise shows
                        here as "not priced", rather than going quiet and
                        surfacing as an empty column on every basket using it. */}
                    {row.price == null ? (
                      <span style={{ color: "#ef4444", fontSize: 12 }}>not priced</span>
                    ) : (
                      <span>
                        {fmtLevel(row.price)}
                        {row.changePct != null ? (
                          <span
                            style={{
                              marginLeft: 6,
                              fontSize: 12,
                              color: row.changePct >= 0 ? "#16a34a" : "#dc2626",
                            }}
                          >
                            {row.changePct >= 0 ? "+" : ""}
                            {row.changePct.toFixed(2)}%
                          </span>
                        ) : null}
                      </span>
                    )}
                  </td>
                  <td style={tdStyle}>
                    <div style={{ display: "flex", gap: 8 }}>
                      <Btn
                        variant="ghost"
                        onClick={() => {
                          setEditId(row.id);
                          setEditName(row.name);
                        }}
                      >
                        Rename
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

        {editId != null ? (
          <form onSubmit={rename} style={{ marginTop: 14, display: "flex", gap: 8, alignItems: "flex-end" }}>
            <div style={{ flex: 1 }}>
              <Field label="Display name">
                <input style={inputStyle} value={editName} onChange={(e) => setEditName(e.target.value)} />
              </Field>
            </div>
            <Btn type="submit">Save</Btn>
            <Btn variant="ghost" onClick={() => setEditId(null)}>
              Cancel
            </Btn>
          </form>
        ) : null}

        {error ? <p style={{ color: "#ef4444", fontSize: 12, marginTop: 10 }}>{error}</p> : null}
      </Panel>

      <Panel title="Add from Yahoo">
        <Field label="Search indices">
          <input
            style={inputStyle}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="nifty, sensex, s&p 500…"
          />
        </Field>
        <p style={{ margin: "-6px 0 12px", fontSize: 11, color: "var(--text-muted)", lineHeight: 1.55 }}>
          Results come from Yahoo, so the name and the ticker are the feed&apos;s own — indices
          first, then Indian ETFs, for a theme with no index of its own. Each basket is compared against its benchmark from the basket&apos;s creation date,
          recalculated after every close.
        </p>

        {searching ? (
          <p style={{ margin: 0, fontSize: 12, color: "var(--text-muted)" }}>Searching…</p>
        ) : searched && results.length === 0 ? (
          <p style={{ margin: 0, fontSize: 12, color: "var(--text-muted)" }}>
            No indices matched. Yahoo lists Bank Nifty as &quot;NIFTY BANK&quot; — try the index&apos;s
            own name.
          </p>
        ) : (
          <div style={{ display: "grid", gap: 8 }}>
            {results.map((r) => (
              <div
                key={r.symbol}
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  gap: 10,
                  padding: "8px 10px",
                  border: "1px solid var(--border)",
                  borderRadius: 8,
                }}
              >
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontSize: 13, fontWeight: 600 }}>{r.name}</div>
                  <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                    <code>{r.symbol}</code>
                    {r.exchange ? ` · ${r.exchange}` : ""}
                    {/* An index and a fund tracking it are different series —
                        the fund carries a fee — so which one is being added is
                        said rather than left to the ticker. */}
                    {r.kind === "etf" ? " · ETF" : ""}
                  </div>
                </div>
                <Btn onClick={() => add(r)} disabled={adding === r.symbol}>
                  {adding === r.symbol ? "Adding…" : "Add"}
                </Btn>
              </div>
            ))}
          </div>
        )}
      </Panel>
    </div>
  );
}
