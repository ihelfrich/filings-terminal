import math

from pipeline.metrics import cagr, derive, growth, signals, total_debt


def base(**kw):
    row = {"fy": 2024, "end": "2024-12-31", "sources": {}}
    for key in ["revenue", "cost_of_revenue", "gross_profit", "operating_income", "net_income", "dna", "sbc",
                "operating_cash_flow", "capex", "buybacks", "dividends", "diluted_shares", "rnd", "cash",
                "long_term_debt_total", "long_term_debt_noncurrent", "long_term_debt_current",
                "short_term_debt", "equity", "assets"]:
        row[key] = None
    row.update(kw)
    return row


def test_free_cash_flow_margins_and_ebitda():
    r = derive([base(revenue=1000, cost_of_revenue=600, operating_income=200, net_income=150, dna=50,
                     operating_cash_flow=260, capex=60)])[0]
    assert r["gross_profit"] == 400 and r["gross_margin"] == 0.4
    assert r["free_cash_flow"] == 200 and r["fcf_margin"] == 0.2
    assert r["ebitda"] == 250
    assert math.isclose(r["cash_conversion"], 200 / 150)


def test_total_debt_prefers_reported_total_and_adds_short_term():
    assert total_debt(base(long_term_debt_total=100, long_term_debt_current=10, short_term_debt=5)) == 105
    assert total_debt(base(long_term_debt_noncurrent=90, long_term_debt_current=10)) == 100
    assert total_debt(base()) is None


def test_net_debt_to_ebitda():
    r = derive([base(operating_income=80, dna=20, long_term_debt_total=500, cash=200)])[0]
    assert r["net_debt"] == 300 and r["net_debt_to_ebitda"] == 3.0


def test_roe_uses_average_equity():
    rows = derive([base(equity=100, net_income=10), base(fy=2025, equity=300, net_income=40)])
    assert rows[1]["roe"] == 40 / 200


def test_growth_and_cagr_against_hand_calculation():
    assert math.isclose(growth(110, 100), 0.10)
    assert growth(5, 0) is None and growth(5, -3) is None
    # 100 -> 161.051 over 5 years is exactly 10% a year
    assert math.isclose(cagr(100, 161.051, 5), 0.10, rel_tol=1e-9)


def test_signals_fire_on_payouts_and_dilution():
    rows = [base(fy=2020 + i, revenue=100 + i, operating_cash_flow=50, capex=10, buybacks=30, dividends=20,
                 diluted_shares=100 * 1.05 ** i, operating_income=20, net_income=15) for i in range(5)]
    titles = {s["title"] for s in signals(derive(rows))}
    assert "Pays out more than it generates" in titles
    assert "Shareholders are being diluted" in titles


def test_signals_quiet_for_a_steady_company():
    rows = [base(fy=2020 + i, revenue=100 * 1.05 ** i, operating_cash_flow=30, capex=5, buybacks=5, dividends=5,
                 diluted_shares=100, operating_income=20 * 1.05 ** i, net_income=15, cash=10, long_term_debt_total=5,
                 dna=5) for i in range(5)]
    kinds = {s["kind"] for s in signals(derive(rows))}
    assert "watch" not in kinds


def test_bank_rows_blank_free_cash_flow_and_net_debt():
    r = derive([base(revenue=100, operating_cash_flow=-500, capex=1, cash=900, long_term_debt_total=50)], bank=True)[0]
    assert r["free_cash_flow"] is None and r["net_debt"] is None
    assert not any(s["title"] == "Profits are not turning into cash" for s in signals([r, r]))
