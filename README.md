# Filings Terminal

![Blackstone in Filings Terminal](docs/company.png)

**[Watch the 30-second demo](docs/demo.mp4)** · **[Open the live site](https://ihelfrich.github.io/filings-terminal/)**

Ten years of financials for about a hundred large companies, pulled straight from what they report to the SEC, cleaned into one consistent table and published as a fast static website. Every number links back to the 10-K it came from.

Press ⌘K (Ctrl K on Windows) and type a ticker, and revenue, margins, cash flow and debt for the last decade animate in; switch metrics and the chart morphs from one to the next. A market map shows all hundred companies at once, sized by revenue and colored by growth. A short list of signals flags what a careful analyst would ask about first: a company paying out more than it generates, profits that are not turning into cash, shrinking margins, dilution. Two companies can be put side by side, and a screener sorts all hundred by any metric.

## Run it

You need [uv](https://docs.astral.sh/uv/) and Python 3.12 or newer.

```bash
uv sync
uv run pytest                          # 14 tests on the finance and the data cleaning
python3 -m http.server 8766 --directory site
```

Open http://localhost:8766. The data in `site/data/` is already built, so the site works without fetching anything.

To rebuild the data yourself, tell the SEC who you are (it asks every automated client to), then run the pipeline:

```bash
export SEC_USER_AGENT="Your Name your.email@example.com"
uv run python -m pipeline.build            # all companies in universe.txt, takes a few minutes
uv run python -m pipeline.build NVDA KO    # just these
```

## How it works

```
data.sec.gov  ──►  pipeline/sec.py      polite client: identifies itself, stays under 10 requests a second, caches
                   pipeline/extract.py  raw XBRL facts ──► one row per fiscal year, with the filing each number came from
                   pipeline/metrics.py  margins, free cash flow, net debt, ROE, growth, and the plain-language signals
                   pipeline/build.py    writes site/data/<TICKER>.json and site/data/index.json
site/          ──►  index.html, style.css, app.js: no framework, hand-drawn SVG charts, a squarified treemap, runs on GitHub Pages
```

The SEC's servers refuse requests made from inside a web page, so the pipeline does the fetching ahead of time and the site only reads the JSON it produced. A GitHub Actions workflow reruns the pipeline every Monday and commits whatever changed.

## Where the data is tricky

Most of the work in a project like this is in the cleaning, and each of these traps has a test in `tests/test_extract.py`:

- **Prior years carry the wrong label.** A 10-K reports the current year and the two before it, and the SEC tags all three with the filing's fiscal year. The pipeline keys every value by the period's actual end date instead.
- **Companies restate.** The same year can appear in three different filings with different numbers. The pipeline keeps the most recently filed value and remembers which filing it was.
- **Tags change over time.** Apple's revenue is `Revenues` in some years and `RevenueFromContractWithCustomerExcludingAssessedTax` in others. Each metric has an ordered list of tags, resolved year by year.
- **Fifty-two-week years.** A fiscal year ending January 2 belongs to the year before.
- **Banks are different.** Deposits and loans run through a bank's cash flow statement, so free cash flow and net debt are left blank for banks rather than shown and misread.
- **Companies reorganize.** Exxon moved its ticker to a new holding company in 2026, while ten years of filings stay under the old entity. `universe.txt` can pin a ticker to a specific SEC entity (`XOM=34088`).

Spot checks against published figures: Apple fiscal 2024 revenue of $391,035 million and net income of $93,736 million, Microsoft fiscal 2024 revenue of $245,122 million, Nvidia fiscal 2025 revenue of $130,497 million, Walmart fiscal 2025 revenue of $680,985 million and JPMorgan 2024 net income of $58,471 million all match exactly.

## The demo video

`video/` holds the [Remotion](https://www.remotion.dev) project that renders `docs/demo.mp4` from the same data and design tokens as the site. Run `npm install` there, then `npm run studio` to edit it live or `npm run render` to export. Remotion is free for individuals and small teams; check its license before using it at a larger company.

## Ideas for what to build next

- Add quarterly data (the same company facts include 10-Q periods) and a trailing-twelve-month view.
- Add market prices so the screener can show valuation: price to earnings, EV/EBITDA, free cash flow yield.
- Store everything in SQLite or DuckDB and let users write their own screens.
- Read the text of the 10-K, not just the numbers: pull the risk factors section and show what changed from last year.
- A "Deal Studio" tab: take a company's actual cash flows and run a simple leveraged buyout on them.

Typefaces: Bricolage Grotesque and Geist, both under the SIL Open Font License, served from `site/fonts/`.

Not investment advice. Data is as reported by the companies to the SEC.
