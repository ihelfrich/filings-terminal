"""Turn the SEC's raw XBRL "company facts" into one clean row per fiscal year.

Three traps make this harder than it looks, and each has a test:

1. A 10-K reports the current year *and* prior years. The filing's own `fy`
   field labels all of them with the filing year, so we key every value by the
   period's end date instead.
2. Companies restate. The same period appears in several filings; we keep the
   most recently filed value and remember which filing it came from.
3. Companies switch XBRL tags over time (for example `Revenues` before 2018 and
   `RevenueFromContractWithCustomerExcludingAssessedTax` after). Each metric
   has an ordered list of tags, chosen year by year.
"""

from __future__ import annotations

from datetime import date

ANNUAL_FORMS = {"10-K", "10-K/A", "10-KT"}

# metric -> ordered candidate us-gaap tags. Flows cover a full fiscal year.
FLOW_TAGS: dict[str, list[str]] = {
    "revenue": [
        "Revenues",
        "RevenueFromContractWithCustomerExcludingAssessedTax",
        "RevenueFromContractWithCustomerIncludingAssessedTax",
        "SalesRevenueNet",
        "RevenuesNetOfInterestExpense",
    ],
    "cost_of_revenue": ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold"],
    "gross_profit": ["GrossProfit"],
    "operating_income": ["OperatingIncomeLoss"],
    "net_income": ["NetIncomeLoss", "ProfitLoss", "NetIncomeLossAvailableToCommonStockholdersBasic"],
    "rnd": ["ResearchAndDevelopmentExpense", "ResearchAndDevelopmentExpenseExcludingAcquiredInProcessCost"],
    "dna": [
        "DepreciationDepletionAndAmortization",
        "DepreciationAmortizationAndAccretionNet",
        "DepreciationAndAmortization",
        "Depreciation",
    ],
    "sbc": ["ShareBasedCompensation", "AllocatedShareBasedCompensationExpense"],
    "operating_cash_flow": [
        "NetCashProvidedByUsedInOperatingActivities",
        "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
    ],
    "capex": ["PaymentsToAcquirePropertyPlantAndEquipment", "PaymentsToAcquireProductiveAssets"],
    "buybacks": ["PaymentsForRepurchaseOfCommonStock", "PaymentsForRepurchaseOfEquity"],
    "dividends": ["PaymentsOfDividendsCommonStock", "PaymentsOfDividends", "PaymentsOfOrdinaryDividends"],
    "diluted_shares": ["WeightedAverageNumberOfDilutedSharesOutstanding"],
    "eps_diluted": ["EarningsPerShareDiluted"],
}

# Balances are measured on the last day of the fiscal year.
BALANCE_TAGS: dict[str, list[str]] = {
    "cash": [
        "CashAndCashEquivalentsAtCarryingValue",
        "CashCashEquivalentsRestrictedCashAndRestrictedCashEquivalents",
        "Cash",
    ],
    "long_term_debt_total": ["LongTermDebt", "LongTermDebtAndCapitalLeaseObligations"],
    "long_term_debt_noncurrent": ["LongTermDebtNoncurrent", "LongTermDebtAndCapitalLeaseObligationsNoncurrent"],
    "long_term_debt_current": ["LongTermDebtCurrent", "LongTermDebtAndCapitalLeaseObligationsCurrent"],
    "short_term_debt": ["ShortTermBorrowings", "CommercialPaper"],
    "equity": ["StockholdersEquity", "StockholdersEquityIncludingPortionAttributableToNoncontrollingInterest"],
    "assets": ["Assets"],
}

UNITS = {"diluted_shares": "shares", "eps_diluted": "USD/shares"}


def _parse(day: str) -> date:
    return date.fromisoformat(day)


def is_annual(fact: dict) -> bool:
    """A full-year flow: filed on an annual form and spanning 350 to 380 days (52/53-week years fit)."""
    if fact.get("form") not in ANNUAL_FORMS or "start" not in fact:
        return False
    days = (_parse(fact["end"]) - _parse(fact["start"])).days
    return 350 <= days <= 380


def fiscal_year_label(end: str) -> int:
    """Name a fiscal year by the calendar year it ends in.

    Years that end in the first week of January belong to the year before
    (a 52/53-week year ending January 2, 2025 is fiscal 2024).
    """
    d = _parse(end)
    if d.month == 1 and d.day <= 7:
        return d.year - 1
    return d.year


def _latest_by_end(facts: list[dict], keep) -> dict[str, dict]:
    """For each period end date, the most recently filed fact that passes `keep`."""
    chosen: dict[str, dict] = {}
    for fact in facts:
        if not keep(fact):
            continue
        current = chosen.get(fact["end"])
        if current is None or fact["filed"] > current["filed"]:
            chosen[fact["end"]] = fact
    return chosen


def _tag_series(gaap: dict, tag: str, unit: str, keep) -> dict[str, dict]:
    node = gaap.get(tag)
    if not node or unit not in node.get("units", {}):
        return {}
    return _latest_by_end(node["units"][unit], keep)


def _annual_balance(fact: dict) -> bool:
    return fact.get("form") in ANNUAL_FORMS and "start" not in fact


def _source(fact: dict, tag: str) -> dict:
    return {"tag": tag, "accn": fact["accn"], "form": fact["form"], "filed": fact["filed"]}


def fiscal_year_ends(gaap: dict) -> list[str]:
    """Every fiscal year-end date for which the company reported a full-year flow."""
    ends: set[str] = set()
    for tag in FLOW_TAGS["revenue"] + FLOW_TAGS["net_income"]:
        ends.update(_tag_series(gaap, tag, "USD", is_annual))
    # If a company changed fiscal year-end, keep only the latest end per label.
    by_label: dict[int, str] = {}
    for end in sorted(ends):
        by_label[fiscal_year_label(end)] = end
    return [by_label[label] for label in sorted(by_label)]


def _near(series: dict[str, dict], end: str, tolerance_days: int = 7) -> dict | None:
    if end in series:
        return series[end]
    target = _parse(end)
    for other, fact in series.items():
        if abs((_parse(other) - target).days) <= tolerance_days:
            return fact
    return None


def annual_table(companyfacts: dict, years: int = 10) -> list[dict]:
    """One dict per fiscal year (oldest first) with raw metrics and their sources."""
    gaap = companyfacts.get("facts", {}).get("us-gaap", {})
    ends = fiscal_year_ends(gaap)[-years:]

    flow_series = {
        metric: [(tag, _tag_series(gaap, tag, UNITS.get(metric, "USD"), is_annual)) for tag in tags]
        for metric, tags in FLOW_TAGS.items()
    }
    balance_series = {
        metric: [(tag, _tag_series(gaap, tag, "USD", _annual_balance)) for tag in tags]
        for metric, tags in BALANCE_TAGS.items()
    }

    rows = []
    for end in ends:
        row: dict = {"fy": fiscal_year_label(end), "end": end, "sources": {}}
        for metric, candidates in flow_series.items():
            row[metric] = None
            for tag, series in candidates:
                fact = series.get(end)
                if fact is not None:
                    row[metric] = fact["val"]
                    row["sources"][metric] = _source(fact, tag)
                    break
        for metric, candidates in balance_series.items():
            row[metric] = None
            for tag, series in candidates:
                fact = _near(series, end)
                if fact is not None:
                    row[metric] = fact["val"]
                    row["sources"][metric] = _source(fact, tag)
                    break
        rows.append(row)
    return rows
