import { resolveMarketExchange } from "@/lib/angelone-shared";

const cases: [string, Parameters<typeof resolveMarketExchange>[0], string][] = [
  ["RELIANCE (search: EQUITY)", { exchange: "NSE", symboltoken: "2885", tradingSymbol: "RELIANCE", instrumentType: "EQUITY" }, "NSE"],
  ["RELIANCE (no type)",        { exchange: "NSE", symboltoken: "2885", tradingSymbol: "RELIANCE" }, "NSE"],
  ["ACE (no type)",             { exchange: "NSE", symboltoken: "0", tradingSymbol: "ACE" }, "NSE"],
  ["RELIANCE on BSE",           { exchange: "BSE", symboltoken: "500325", tradingSymbol: "RELIANCE", instrumentType: "EQUITY" }, "BSE"],
  ["TCS (EQ legacy)",           { exchange: "NSE", symboltoken: "11536", tradingSymbol: "TCS", instrumentType: "EQ" }, "NSE"],
  ["option, hyphenated",        { exchange: "NSE", symboltoken: "1", tradingSymbol: "RELIANCE-26Dec2026-1300-CE" }, "NFO"],
  ["option, run together",      { exchange: "NSE", symboltoken: "1", tradingSymbol: "RELIANCE25AUG1300CE" }, "NFO"],
  ["option, spaced",            { exchange: "NSE", symboltoken: "1", tradingSymbol: "NIFTY 26DEC26 26000 PE" }, "NFO"],
  ["option by type",            { exchange: "NSE", symboltoken: "1", tradingSymbol: "WHATEVER", instrumentType: "OPTSTK" }, "NFO"],
  ["SENSEX option → BFO",       { exchange: "NSE", symboltoken: "1", tradingSymbol: "SENSEX-26Dec2026-84000-CE" }, "BFO"],
  ["future, hyphenated",        { exchange: "NSE", symboltoken: "1", tradingSymbol: "RELIANCE-Sep2026-FUT" }, "NFO"],
  ["future, run together",      { exchange: "NSE", symboltoken: "1", tradingSymbol: "RELIANCE25AUGFUT" }, "NFO"],
  ["NIFTY 50 index",            { exchange: "IDX_I", symboltoken: "13", tradingSymbol: "NIFTY 50", instrumentType: "INDEX" }, "IDX_I"],
  ["SENSEX index",              { exchange: "IDX_I", symboltoken: "51", tradingSymbol: "SENSEX", instrumentType: "INDEX" }, "IDX_I"],
  ["MCX gold",                  { exchange: "MCX", symboltoken: "1", tradingSymbol: "GOLD" }, "MCX"],
  ["ETF (EQUITY)",              { exchange: "NSE", symboltoken: "1", tradingSymbol: "NIFTYBEES", instrumentType: "EQUITY" }, "NSE"],
];

let bad = 0;
for (const [label, input, want] of cases) {
  const got = resolveMarketExchange(input);
  const ok = got === want;
  if (!ok) bad++;
  console.log(`${ok ? "ok  " : "FAIL"}  ${label.padEnd(26)} → ${got}${ok ? "" : `  (expected ${want})`}`);
}
console.log(bad === 0 ? "\nall pass" : `\n${bad} failing`);
process.exitCode = bad === 0 ? 0 : 1;
