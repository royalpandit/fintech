-- The benchmark list, stocked with every index the price feed actually carries.
--
-- The catalogue had two rows: "Nifty 50" and a leftover "Test" with no ticker.
-- Picking a benchmark for a Solar basket or a Banking basket meant searching and
-- adding one first, every time.
--
-- Every ticker below was resolved against the feed before being written here;
-- none is inferred from its name. Several could not have been guessed — NIFTY
-- MIDCAP 150 is NIFTYMIDCAP150.NS, Financial Services is
-- NIFTY_FIN_SERVICE.NS, Bankex is BSE-BANK.BO — and several plausible-looking
-- ones do not exist at all (^CNXOILGAS, ^CNXSMALLCAP, ^CNX_NIFTY).
--
-- MCX's own iCOMDEX indices are absent for that reason: neither ^MCX nor
-- MCXCOMDEX.NS resolves to anything. A commodity basket is benchmarked here
-- against the commodity itself — gold, silver, copper, crude — or against one
-- of the two broad commodity indices, which do resolve. MCX.NS is the
-- exchange's own share, not an index, so it is a holding rather than a
-- benchmark.
--
-- Existing rows keep their id (anything already pointing at one still does) and
-- have their ticker corrected: "Nifty 50" was saved as NIFTY, which only
-- resolved through a hard-coded alias.
--
-- Run:  npm run db:benchmark-catalogue

INSERT INTO "finuer_benchmarks" ("name", "symbol", "exchange", "created_at", "updated_at")
VALUES
  -- Broad market
  ('Nifty 50',                  '^NSEI',                'NSE', now(), now()),
  ('Nifty Next 50',             '^NSMIDCP',             'NSE', now(), now()),
  ('Nifty 100',                 '^CNX100',              'NSE', now(), now()),
  ('Nifty 500',                 '^CRSLDX',              'NSE', now(), now()),
  ('Nifty Midcap 50',           '^NSEMDCP50',           'NSE', now(), now()),
  ('Nifty Midcap 100',          'NIFTY_MIDCAP_100.NS',  'NSE', now(), now()),
  ('Nifty Midcap 150',          'NIFTYMIDCAP150.NS',    'NSE', now(), now()),
  ('Nifty Smallcap 250',        'NIFTYSMLCAP250.NS',    'NSE', now(), now()),
  ('Sensex',                    '^BSESN',               'BSE', now(), now()),
  ('Sensex 50',                 'SNSX50.BO',            'BSE', now(), now()),
  ('BSE Bankex',                'BSE-BANK.BO',          'BSE', now(), now()),

  -- Sectoral
  ('Nifty Bank',                '^NSEBANK',             'NSE', now(), now()),
  ('Nifty Private Bank',        'NIFTY_PVT_BANK.NS',    'NSE', now(), now()),
  ('Nifty PSU Bank',            '^CNXPSUBANK',          'NSE', now(), now()),
  ('Nifty Financial Services',  'NIFTY_FIN_SERVICE.NS', 'NSE', now(), now()),
  ('Nifty IT',                  '^CNXIT',               'NSE', now(), now()),
  ('Nifty Pharma',              '^CNXPHARMA',           'NSE', now(), now()),
  ('Nifty Healthcare',          'NIFTY_HEALTHCARE.NS',  'NSE', now(), now()),
  ('Nifty Auto',                '^CNXAUTO',             'NSE', now(), now()),
  ('Nifty FMCG',                '^CNXFMCG',             'NSE', now(), now()),
  ('Nifty Consumer Durables',   'NIFTY_CONSR_DURBL.NS', 'NSE', now(), now()),
  ('Nifty Metal',               '^CNXMETAL',            'NSE', now(), now()),
  ('Nifty Energy',              '^CNXENERGY',           'NSE', now(), now()),
  ('Nifty Oil & Gas',           'NIFTY_OIL_AND_GAS.NS', 'NSE', now(), now()),
  ('Nifty Realty',              '^CNXREALTY',           'NSE', now(), now()),
  ('Nifty Infrastructure',      '^CNXINFRA',            'NSE', now(), now()),
  ('Nifty Media',               '^CNXMEDIA',            'NSE', now(), now()),
  ('Nifty PSE',                 '^CNXPSE',              'NSE', now(), now()),
  ('Nifty Services Sector',     '^CNXSERVICE',          'NSE', now(), now()),
  ('Nifty Commodities',         '^CNXCMDT',             'NSE', now(), now()),

  -- Commodities, for a commodity basket
  ('Gold (COMEX futures)',      'GC=F',                 'NSE', now(), now()),
  ('Silver (COMEX futures)',    'SI=F',                 'NSE', now(), now()),
  ('Copper (COMEX futures)',    'HG=F',                 'NSE', now(), now()),
  ('Crude Oil WTI (futures)',   'CL=F',                 'NSE', now(), now()),
  ('Brent Crude (futures)',     'BZ=F',                 'NSE', now(), now()),
  ('Natural Gas (futures)',     'NG=F',                 'NSE', now(), now()),
  ('Dow Jones Commodity Index', '^DJCI',                'NSE', now(), now()),
  ('S&P GSCI Commodity Index',  '^SPGSCI',              'NSE', now(), now()),

  -- Global
  ('S&P 500',                   '^GSPC',                'NSE', now(), now()),
  ('Nasdaq 100',                '^NDX',                 'NSE', now(), now()),
  ('Nasdaq Composite',          '^IXIC',                'NSE', now(), now())
ON CONFLICT ("name") DO UPDATE
  SET "symbol" = EXCLUDED."symbol",
      "updated_at" = now();
