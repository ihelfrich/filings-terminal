"""Fetch, clean and publish the data the website reads.

    uv run python -m pipeline.build            # every company in universe.txt
    uv run python -m pipeline.build BX AAPL    # just these

Writes site/data/<TICKER>.json for each company and site/data/index.json for
the screener. Raw SEC responses are cached in data/raw/ (not committed).
"""

from __future__ import annotations

import json
import sys
from datetime import datetime, timezone
from pathlib import Path

from .extract import annual_table
from .metrics import derive, signals, summarize
from .sec import SecClient

ROOT = Path(__file__).resolve().parent.parent
SITE_DATA = ROOT / "site" / "data"


OVERRIDES: dict[str, int] = {}


def read_universe(path: Path) -> list[tuple[str, str]]:
    """(ticker, sector) pairs; a comment line names the sector for the tickers below it.

    Write TICKER=CIK to pin a ticker to a specific SEC entity, for example when a
    company's history sits under an older entity after a reorganization.
    """
    pairs, sector = [], "Other"
    for line in path.read_text().splitlines():
        line = line.strip()
        if not line:
            continue
        if line.startswith("#"):
            label = line.lstrip("# ").strip()
            if not label.lower().startswith("one ticker"):
                sector = label
            continue
        for token in line.split():
            ticker, _, cik = token.partition("=")
            if cik:
                OVERRIDES[ticker.upper()] = int(cik)
            pairs.append((ticker.upper(), sector))
    return pairs


def filing_url(cik: int, accn: str) -> str:
    return f"https://www.sec.gov/Archives/edgar/data/{cik}/{accn.replace('-', '')}/{accn}-index.htm"


def _round(value):
    if isinstance(value, float):
        return round(value, 6) if abs(value) < 1000 else round(value)
    return value


def compact(row: dict) -> dict:
    return {key: (_round(val) if key != "sources" else val) for key, val in row.items()}


def latest_annual_filing(submissions: dict) -> dict | None:
    recent = submissions.get("filings", {}).get("recent", {})
    for form, accn, filed, period in zip(recent.get("form", []), recent.get("accessionNumber", []),
                                         recent.get("filingDate", []), recent.get("reportDate", [])):
        if form in ("10-K", "10-K/A"):
            return {"form": form, "accn": accn, "filed": filed, "period": period}
    return None


def build_company(client: SecClient, ticker: str, sector: str) -> dict | None:
    pinned = OVERRIDES.get(ticker)
    ciks = [pinned] if pinned else client.lookup_ciks(ticker)
    if not ciks:
        print(f"  {ticker}: no exact ticker match in EDGAR, skipped")
        return None
    best = None
    for cik in ciks:
        submissions = client.submissions(cik)
        if not pinned and ticker not in [t.upper() for t in submissions.get("tickers", [])]:
            continue
        rows = derive(annual_table(client.company_facts(cik)), bank=sector == "Banks")
        if best is None or len(rows) > len(best[2]):
            best = (cik, submissions, rows)
    if best is None:
        print(f"  {ticker}: no EDGAR entity lists this ticker, skipped")
        return None
    cik, submissions, rows = best
    if len(rows) < 3 or rows[-1].get("revenue") is None and rows[-1].get("net_income") is None:
        print(f"  {ticker}: too little annual data in us-gaap facts, skipped")
        return None
    latest = latest_annual_filing(submissions)
    return {
        "ticker": ticker,
        "cik": cik,
        "name": submissions.get("name"),
        "sector": sector,
        "industry": submissions.get("sicDescription"),
        "exchange": (submissions.get("exchanges") or [None])[0],
        "fiscal_year_end": submissions.get("fiscalYearEnd"),
        "latest_10k": {**latest, "url": filing_url(cik, latest["accn"])} if latest else None,
        "years": [compact(r) for r in rows],
        "summary": {k: _round(v) if not isinstance(v, list) else v for k, v in summarize(rows).items()},
        "signals": signals(rows),
    }


def main(argv: list[str]) -> int:
    universe = read_universe(ROOT / "universe.txt")
    if argv:
        wanted = {t.upper() for t in argv}
        universe = [(t, s) for t, s in universe if t in wanted] or [(t, "Other") for t in wanted]
    client = SecClient(ROOT / "data" / "raw")
    SITE_DATA.mkdir(parents=True, exist_ok=True)

    index_path = SITE_DATA / "index.json"
    existing = {c["ticker"]: c for c in json.loads(index_path.read_text())["companies"]} if index_path.exists() else {}
    failures = []
    for n, (ticker, sector) in enumerate(universe, 1):
        print(f"[{n}/{len(universe)}] {ticker}")
        try:
            company = build_company(client, ticker, sector)
        except Exception as error:  # keep going; report at the end
            failures.append(f"{ticker}: {error}")
            print(f"  {ticker}: failed ({error})")
            continue
        if company is None:
            failures.append(f"{ticker}: skipped")
            continue
        (SITE_DATA / f"{ticker}.json").write_text(json.dumps(company, separators=(",", ":")))
        existing[ticker] = {
            "ticker": ticker, "name": company["name"], "sector": sector, "industry": company["industry"],
            **company["summary"],
        }

    order = [t for t, _ in read_universe(ROOT / "universe.txt")]
    companies = sorted(existing.values(), key=lambda c: order.index(c["ticker"]) if c["ticker"] in order else 999)
    index_path.write_text(json.dumps({
        "generated": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%MZ"),
        "source": "SEC EDGAR XBRL company facts (data.sec.gov)",
        "companies": companies,
    }, separators=(",", ":")))
    print(f"\n{len(companies)} companies published to {SITE_DATA}")
    if failures:
        print("Not published:\n  " + "\n  ".join(failures))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
