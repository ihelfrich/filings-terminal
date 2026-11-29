from pipeline.extract import annual_table, fiscal_year_label, is_annual


def fact(val, start, end, accn, filed, fy, form="10-K"):
    f = {"val": val, "end": end, "accn": accn, "filed": filed, "fy": fy, "fp": "FY", "form": form}
    if start:
        f["start"] = start
    return f


def facts(gaap):
    return {"facts": {"us-gaap": {tag: {"units": units} for tag, units in gaap.items()}}}


def test_prior_years_keyed_by_period_not_filing_year():
    # The FY2024 10-K also reports FY2023, and labels both fy=2024.
    data = facts({"Revenues": {"USD": [
        fact(100, "2023-01-01", "2023-12-31", "A-23", "2024-02-01", 2023),
        fact(100, "2023-01-01", "2023-12-31", "A-24", "2025-02-01", 2024),
        fact(120, "2024-01-01", "2024-12-31", "A-24", "2025-02-01", 2024),
    ]}})
    rows = annual_table(data)
    assert [(r["fy"], r["revenue"]) for r in rows] == [(2023, 100), (2024, 120)]


def test_restatement_keeps_latest_filed_value_and_its_source():
    data = facts({"Revenues": {"USD": [
        fact(100, "2023-01-01", "2023-12-31", "A-23", "2024-02-01", 2023),
        fact(97, "2023-01-01", "2023-12-31", "A-24", "2025-02-01", 2024),
    ]}})
    row = annual_table(data)[0]
    assert row["revenue"] == 97
    assert row["sources"]["revenue"]["accn"] == "A-24"


def test_tag_switch_is_resolved_year_by_year():
    data = facts({
        "Revenues": {"USD": [fact(50, "2017-01-01", "2017-12-31", "A-17", "2018-02-01", 2017)]},
        "RevenueFromContractWithCustomerExcludingAssessedTax": {"USD": [
            fact(60, "2018-01-01", "2018-12-31", "A-18", "2019-02-01", 2018)]},
    })
    rows = annual_table(data)
    assert [r["revenue"] for r in rows] == [50, 60]
    assert rows[1]["sources"]["revenue"]["tag"] == "RevenueFromContractWithCustomerExcludingAssessedTax"


def test_quarters_and_10q_are_excluded():
    assert not is_annual(fact(1, "2024-10-01", "2024-12-31", "Q", "2025-02-01", 2024))
    assert not is_annual(fact(1, "2024-01-01", "2024-12-31", "Q", "2025-02-01", 2024, form="10-Q"))
    assert is_annual(fact(1, "2023-12-31", "2024-12-28", "K", "2025-02-01", 2024))  # 52-week year


def test_balances_match_year_end_within_a_week():
    data = facts({
        "Revenues": {"USD": [fact(10, "2023-09-25", "2024-09-28", "K", "2024-11-01", 2024)]},
        "CashAndCashEquivalentsAtCarryingValue": {"USD": [fact(7, None, "2024-09-28", "K", "2024-11-01", 2024)]},
    })
    assert annual_table(data)[0]["cash"] == 7


def test_fiscal_year_label_for_early_january_ends():
    assert fiscal_year_label("2025-01-02") == 2024
    assert fiscal_year_label("2025-01-31") == 2025  # e.g. a retailer's fiscal 2025
    assert fiscal_year_label("2024-09-28") == 2024
