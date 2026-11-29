"""A small, polite client for the SEC's free JSON APIs.

The SEC asks automated clients to identify themselves in the User-Agent header
and to stay under ten requests per second. Set SEC_USER_AGENT to something like
"Your Name your.email@example.com" before running; the default identifies the
project only.
"""

from __future__ import annotations

import json
import os
import time
import urllib.parse
import urllib.request
from pathlib import Path

DEFAULT_AGENT = "FilingsTerminal/0.1 (educational project)"
MIN_INTERVAL = 0.15  # seconds between requests: about 6.7 per second, under the SEC's 10


class SecClient:
    def __init__(self, cache_dir: Path, user_agent: str | None = None, max_age_hours: float = 20):
        self.cache_dir = cache_dir
        self.cache_dir.mkdir(parents=True, exist_ok=True)
        self.user_agent = user_agent or os.environ.get("SEC_USER_AGENT") or DEFAULT_AGENT
        self.max_age = max_age_hours * 3600
        self._last = 0.0

    def _get(self, url: str, cache_name: str) -> dict:
        path = self.cache_dir / cache_name
        if path.exists() and time.time() - path.stat().st_mtime < self.max_age:
            return json.loads(path.read_text())
        wait = MIN_INTERVAL - (time.monotonic() - self._last)
        if wait > 0:
            time.sleep(wait)
        request = urllib.request.Request(url, headers={"User-Agent": self.user_agent, "Accept-Encoding": "identity"})
        for attempt in range(4):
            try:
                with urllib.request.urlopen(request, timeout=60) as response:
                    body = response.read()
                break
            except urllib.error.HTTPError as error:
                if error.code in (429, 503) and attempt < 3:
                    time.sleep(2 ** attempt)
                    continue
                raise
        self._last = time.monotonic()
        path.write_bytes(body)
        return json.loads(body)

    def company_facts(self, cik: int) -> dict:
        return self._get(f"https://data.sec.gov/api/xbrl/companyfacts/CIK{cik:010d}.json", f"facts-{cik}.json")

    def submissions(self, cik: int) -> dict:
        return self._get(f"https://data.sec.gov/submissions/CIK{cik:010d}.json", f"submissions-{cik}.json")

    def lookup_ciks(self, ticker: str) -> list[int]:
        """Every EDGAR entity whose ticker list contains exactly this ticker.

        Usually one, but a company that reorganizes under a new holding company
        can briefly have two entities sharing a ticker.
        """
        query = urllib.parse.urlencode({"keysTyped": ticker})
        result = self._get(f"https://efts.sec.gov/LATEST/search-index?{query}", f"lookup-{ticker}.json")
        ciks = []
        for hit in result.get("hits", {}).get("hits", []):
            tickers = [t.strip().upper() for t in hit["_source"].get("tickers", "").split(",")]
            if ticker.upper() in tickers:
                ciks.append(int(hit["_id"]))
        return ciks
