"""Derived metrics, multi-year summaries and plain-language signals.

Every function here is pure: numbers in, numbers out. That is what makes the
finance testable without touching the network.
"""

from __future__ import annotations


def ratio(numerator: float | None, denominator: float | None) -> float | None:
    if numerator is None or denominator in (None, 0):
        return None
    return numerator / denominator


def growth(current: float | None, previous: float | None) -> float | None:
    """Year-over-year growth. Undefined when the base is missing, zero or negative."""
    if current is None or previous is None or previous <= 0:
        return None
    return current / previous - 1


def cagr(first: float | None, last: float | None, years: int) -> float | None:
    if first is None or last is None or first <= 0 or last <= 0 or years <= 0:
        return None
    return (last / first) ** (1 / years) - 1


def total_debt(row: dict) -> float | None:
    """Long-term debt (current plus noncurrent) plus short-term borrowings or commercial paper."""
    if row.get("long_term_debt_total") is not None:
        long_term = row["long_term_debt_total"]
    elif row.get("long_term_debt_noncurrent") is not None or row.get("long_term_debt_current") is not None:
        long_term = (row.get("long_term_debt_noncurrent") or 0) + (row.get("long_term_debt_current") or 0)
    else:
        long_term = None
    short_term = row.get("short_term_debt")
    if long_term is None and short_term is None:
        return None
    return (long_term or 0) + (short_term or 0)


# For banks, operating cash flow mixes in lending and deposit flows, and "cash" is
# mostly reserves. Free cash flow and net debt mean nothing there, so we blank them.
BANK_UNDEFINED = ("free_cash_flow", "fcf_margin", "total_debt", "net_debt", "net_debt_to_ebitda", "cash_conversion")


def derive(rows: list[dict], bank: bool = False) -> list[dict]:
    """Add derived metrics to each fiscal-year row (rows must be oldest first)."""
    out = []
    previous = None
    for row in rows:
        r = dict(row)
        revenue = r.get("revenue")
        gross = r.get("gross_profit")
        if gross is None and revenue is not None and r.get("cost_of_revenue") is not None:
            gross = revenue - r["cost_of_revenue"]
        r["gross_profit"] = gross
        r["gross_margin"] = ratio(gross, revenue)
        r["operating_margin"] = ratio(r.get("operating_income"), revenue)
        r["net_margin"] = ratio(r.get("net_income"), revenue)

        ocf, capex = r.get("operating_cash_flow"), r.get("capex")
        r["free_cash_flow"] = ocf - (capex or 0) if ocf is not None else None
        r["fcf_margin"] = ratio(r["free_cash_flow"], revenue)

        op, dna = r.get("operating_income"), r.get("dna")
        r["ebitda"] = op + dna if op is not None and dna is not None else None

        r["total_debt"] = total_debt(r)
        r["net_debt"] = r["total_debt"] - r["cash"] if r["total_debt"] is not None and r.get("cash") is not None else None
        r["net_debt_to_ebitda"] = ratio(r["net_debt"], r["ebitda"]) if (r["ebitda"] or 0) > 0 else None

        bb, dv = r.get("buybacks"), r.get("dividends")
        r["shareholder_returns"] = (bb or 0) + (dv or 0) if (bb is not None or dv is not None) else None

        r["rnd_intensity"] = ratio(r.get("rnd"), revenue)
        r["sbc_intensity"] = ratio(r.get("sbc"), revenue)
        r["cash_conversion"] = ratio(r["free_cash_flow"], r.get("net_income")) if (r.get("net_income") or 0) > 0 else None

        equity = r.get("equity")
        prior_equity = previous.get("equity") if previous else None
        average_equity = (equity + prior_equity) / 2 if equity is not None and prior_equity is not None else equity
        r["roe"] = ratio(r.get("net_income"), average_equity) if (average_equity or 0) > 0 else None

        r["revenue_growth"] = growth(revenue, previous.get("revenue") if previous else None)
        r["share_change"] = growth(r.get("diluted_shares"), previous.get("diluted_shares") if previous else None)
        if bank:
            r.update({key: None for key in BANK_UNDEFINED})
        out.append(r)
        previous = r
    return out


def summarize(rows: list[dict]) -> dict:
    latest = rows[-1] if rows else {}
    revenues = [r.get("revenue") for r in rows]
    span = min(5, len(rows) - 1)
    return {
        "latest_fy": latest.get("fy"),
        "revenue": latest.get("revenue"),
        "revenue_growth": latest.get("revenue_growth"),
        "revenue_cagr_5y": cagr(revenues[-1 - span], revenues[-1], span) if span > 0 else None,
        "operating_margin": latest.get("operating_margin"),
        "fcf_margin": latest.get("fcf_margin"),
        "net_debt_to_ebitda": latest.get("net_debt_to_ebitda"),
        "roe": latest.get("roe"),
        "revenue_series": revenues,
    }


def signals(rows: list[dict]) -> list[dict]:
    """Plain-language observations a careful analyst would check first.

    These are prompts for questions, not verdicts. Each says what triggered it.
    """
    out: list[dict] = []
    if len(rows) < 2:
        return out
    latest = rows[-1]
    recent = rows[-5:]

    paired = [(r["shareholder_returns"], r["free_cash_flow"]) for r in recent
              if r.get("shareholder_returns") is not None and r.get("free_cash_flow") is not None]
    over = sum(1 for returned, fcf in paired if returned > fcf)
    if len(paired) >= 3 and over >= 3:
        out.append({"kind": "watch", "title": "Pays out more than it generates",
                    "detail": f"Buybacks and dividends exceeded free cash flow in {over} of the last {len(paired)} years."})

    lev = latest.get("net_debt_to_ebitda")
    if lev is not None and lev > 3:
        out.append({"kind": "watch", "title": "Heavily levered",
                    "detail": f"Net debt is {lev:.1f} times EBITDA in fiscal {latest['fy']}."})
    elif latest.get("net_debt") is not None and latest["net_debt"] < 0:
        out.append({"kind": "good", "title": "More cash than debt",
                    "detail": f"Net cash of {-latest['net_debt'] / 1e9:,.1f} billion dollars at fiscal {latest['fy']} year-end."})

    conversion = latest.get("cash_conversion")
    if conversion is not None and conversion < 0.5:
        out.append({"kind": "watch", "title": "Profits are not turning into cash",
                    "detail": f"Free cash flow was {conversion:.0%} of net income in fiscal {latest['fy']}."})

    if len(rows) >= 4:
        then, now = rows[-4].get("operating_margin"), latest.get("operating_margin")
        if then is not None and now is not None and now - then < -0.05:
            out.append({"kind": "watch", "title": "Margins are shrinking",
                        "detail": f"Operating margin fell from {then:.1%} to {now:.1%} over three years."})
        if then is not None and now is not None and now - then > 0.05:
            out.append({"kind": "good", "title": "Margins are expanding",
                        "detail": f"Operating margin rose from {then:.1%} to {now:.1%} over three years."})

        growths = [r.get("revenue_growth") for r in rows[-3:]]
        if all(g is not None for g in growths) and growths[0] > growths[1] > growths[2]:
            out.append({"kind": "watch", "title": "Growth is slowing",
                        "detail": "Revenue growth declined in each of the last three years: "
                                  + ", ".join(f"{g:.1%}" for g in growths) + "."})

        changes = [r.get("share_change") for r in rows[-3:]]
        if all(c is not None for c in changes):
            avg = sum(changes) / 3
            if avg > 0.02:
                out.append({"kind": "watch", "title": "Shareholders are being diluted",
                            "detail": f"Diluted share count grew {avg:.1%} a year on average over three years."})
            elif avg < -0.02:
                out.append({"kind": "good", "title": "Share count is shrinking",
                            "detail": f"Diluted share count fell {-avg:.1%} a year on average over three years."})

    sbc = latest.get("sbc_intensity")
    if sbc is not None and sbc > 0.10:
        out.append({"kind": "watch", "title": "Heavy stock-based pay",
                    "detail": f"Stock-based compensation equaled {sbc:.1%} of revenue in fiscal {latest['fy']}."})
    return out
