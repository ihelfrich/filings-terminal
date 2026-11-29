// Filings Terminal: a static front end over site/data/*.json, built by pipeline/build.py.

const $ = (sel, root = document) => root.querySelector(sel);
const main = $("#main");
const tip = $("#tip");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches;
const cache = new Map();
let index = [];

// ---------- formatting ----------
const money = (v) => {
  if (v == null) return "–";
  const a = Math.abs(v), s = v < 0 ? "−" : "";
  if (a >= 1e12) return `${s}$${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(a >= 1e11 ? 0 : 1)}B`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(0)}M`;
  return `${s}$${a.toLocaleString()}`;
};
const pct = (v, digits = 1) => (v == null ? "–" : `${(v * 100).toFixed(digits)}%`);
const signedPct = (v) => (v == null ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(1)}%`);
const times = (v) => (v == null ? "–" : `${v.toFixed(1)}×`);
const count = (v) => (v == null ? "–" : v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : `${(v / 1e6).toFixed(0)}M`);
const usd = (v) => (v == null ? "–" : `$${v.toFixed(2)}`);
const filingUrl = (cik, accn) => `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replaceAll("-", "")}/${accn}-index.htm`;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const titleCase = (name) => (name && name === name.toUpperCase() ? name.toLowerCase().replace(/\b([a-z])/g, (m) => m.toUpperCase()).replace(/\b(Inc|Co|Corp|Llc|Plc)\b/g, (m) => m) : name);

// ---------- metric catalogue ----------
const METRICS = {
  revenue: { label: "Revenue", fmt: money, kind: "bar" },
  net_income: { label: "Net income", fmt: money, kind: "bar" },
  free_cash_flow: { label: "Free cash flow", fmt: money, kind: "bar", note: "Operating cash flow minus capital expenditure." },
  payout: { label: "Payouts vs cash", fmt: money, kind: "pair", note: "Buybacks plus dividends (blue) against free cash flow (amber). Blue above amber means the company returned more than it generated that year." },
  operating_margin: { label: "Operating margin", fmt: pct, kind: "line" },
  gross_margin: { label: "Gross margin", fmt: pct, kind: "line" },
  net_margin: { label: "Net margin", fmt: pct, kind: "line" },
  fcf_margin: { label: "FCF margin", fmt: pct, kind: "line" },
  roe: { label: "Return on equity", fmt: pct, kind: "line", note: "Net income over average shareholders' equity." },
  net_debt: { label: "Net debt", fmt: money, kind: "bar", note: "Total debt minus cash and equivalents. Below zero means more cash than debt." },
  diluted_shares: { label: "Diluted shares", fmt: count, kind: "bar" },
  rnd: { label: "R&D spend", fmt: money, kind: "bar" },
};
const LEDGER = [
  ["Income statement", [["revenue", "Revenue", money], ["revenue_growth", "Growth", signedPct], ["gross_profit", "Gross profit", money], ["operating_income", "Operating income", money], ["net_income", "Net income", money], ["eps_diluted", "Diluted EPS", usd], ["rnd", "R&D", money], ["sbc", "Stock-based pay", money]]],
  ["Margins and returns", [["gross_margin", "Gross margin", pct], ["operating_margin", "Operating margin", pct], ["net_margin", "Net margin", pct], ["fcf_margin", "FCF margin", pct], ["roe", "Return on equity", pct]]],
  ["Cash flow", [["operating_cash_flow", "Operating cash flow", money], ["capex", "Capital expenditure", money], ["free_cash_flow", "Free cash flow", money], ["buybacks", "Buybacks", money], ["dividends", "Dividends", money]]],
  ["Balance sheet", [["cash", "Cash and equivalents", money], ["total_debt", "Total debt", money], ["net_debt", "Net debt", money], ["net_debt_to_ebitda", "Net debt / EBITDA", times], ["equity", "Shareholders' equity", money], ["diluted_shares", "Diluted shares", count]]],
];
// Derived values cite the filing of the line they are built from.
const SOURCE_OF = { gross_margin: "revenue", operating_margin: "operating_income", net_margin: "net_income", fcf_margin: "operating_cash_flow", free_cash_flow: "operating_cash_flow", roe: "net_income", revenue_growth: "revenue", net_debt: "cash", total_debt: "cash", net_debt_to_ebitda: "operating_income" };

// ---------- data ----------
async function loadIndex() {
  const res = await fetch("data/index.json");
  const data = await res.json();
  index = data.companies;
  $("#stamp").textContent = `Data refreshed ${data.generated.replace("T", " at ").replace("Z", " UTC")}.`;
}
async function loadCompany(ticker) {
  if (!cache.has(ticker)) {
    const res = await fetch(`data/${encodeURIComponent(ticker)}.json`);
    if (!res.ok) throw new Error(`No data for ${ticker}`);
    cache.set(ticker, await res.json());
  }
  return cache.get(ticker);
}
const seriesOf = (c, key) => c.years.map((y) => ({ x: y.fy, y: key === "payout" ? y.shareholder_returns : y[key], row: y }));

// ---------- tooltip ----------
function showTip(evt, html) {
  tip.innerHTML = html;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = evt.clientX + 14, y = evt.clientY - r.height - 12;
  if (x + r.width > innerWidth - 8) x = evt.clientX - r.width - 14;
  if (y < 8) y = evt.clientY + 16;
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}
const hideTip = () => (tip.hidden = true);

// ---------- charts ----------
const svgNS = "http://www.w3.org/2000/svg";
function el(name, attrs = {}, parent) {
  const node = document.createElementNS(svgNS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}
function niceTicks(min, max, n = 4) {
  if (min === max) { max = min + 1; }
  const step0 = (max - min) / n, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toPrecision(12));
  return out;
}

/** series: [{name, color, kind:'bar'|'line', points:[{x, y, row}]}] */
function drawChart(container, series, fmt, { company, metricKey, animate = true } = {}) {
  container.innerHTML = "";
  const W = container.clientWidth || 800, H = container.clientHeight || 400;
  const m = { t: 16, r: 12, b: 28, l: 64 };
  const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": series.map((s) => s.name).join(" and ") }, container);
  if (animate && !reduceMotion) svg.classList.add("animate");
  const xs = [...new Set(series.flatMap((s) => s.points.map((p) => p.x)))].sort((a, b) => a - b);
  const vals = series.flatMap((s) => s.points.map((p) => p.y)).filter((v) => v != null);
  if (!vals.length) {
    el("text", { x: W / 2, y: H / 2, "text-anchor": "middle", fill: "#94A0B8" }, svg).textContent = "Not reported in this company's filings";
    return;
  }
  const hasBars = series.some((s) => s.kind === "bar");
  const ticks = niceTicks(Math.min(hasBars ? 0 : Infinity, ...vals), Math.max(hasBars ? 0 : -Infinity, ...vals));
  const y0 = ticks[0], y1 = ticks.at(-1);
  const Y = (v) => m.t + (1 - (v - y0) / (y1 - y0)) * (H - m.t - m.b);
  const band = (W - m.l - m.r) / xs.length;
  const X = (x) => m.l + band * (xs.indexOf(x) + 0.5);

  const grid = el("g", { class: "grid" }, svg);
  for (const t of ticks) {
    el("line", { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t) }, grid);
    el("text", { x: m.l - 10, y: Y(t) + 4, "text-anchor": "end" }, grid).textContent = fmt(t);
  }
  if (y0 < 0 && y1 > 0) el("line", { class: "zero", x1: m.l, x2: W - m.r, y1: Y(0), y2: Y(0) }, svg);
  const axis = el("g", { class: "axis" }, svg);
  const every = Math.ceil(xs.length / Math.max(1, Math.floor((W - m.l) / 56)));
  xs.forEach((x, i) => { if (i % every === 0 || i === xs.length - 1) el("text", { x: X(x), y: H - 8, "text-anchor": "middle" }, axis).textContent = `FY${String(x).slice(2)}`; });

  const bars = series.filter((s) => s.kind === "bar");
  const bw = Math.min(46, band * (bars.length > 1 ? 0.36 : 0.62));
  bars.forEach((s, si) => {
    s.points.forEach((p, i) => {
      if (p.y == null) return;
      const offset = bars.length > 1 ? (si - (bars.length - 1) / 2) * (bw + 3) : 0;
      const top = Math.min(Y(p.y), Y(Math.max(0, y0))), h = Math.max(1, Math.abs(Y(p.y) - Y(Math.max(0, y0))));
      const rect = el("rect", { class: `bar${p.y < 0 ? " neg" : ""}${si ? " b2" : ""}`, x: X(p.x) - bw / 2 + offset, y: top, width: bw, height: h, rx: 2, tabindex: 0, style: `--i:${i}` }, svg);
      if (s.color) rect.style.fill = s.color;
      wire(rect, p, s, fmt, company, metricKey);
    });
  });
  series.filter((s) => s.kind === "line").forEach((s) => {
    const pts = s.points.filter((p) => p.y != null);
    if (!pts.length) return;
    const d = pts.map((p, i) => `${i ? "L" : "M"}${X(p.x).toFixed(1)},${Y(p.y).toFixed(1)}`).join("");
    const path = el("path", { class: "line", d, stroke: s.color || "#E9A23B" }, svg);
    path.style.setProperty("--len", Math.ceil(path.getTotalLength?.() || 2000));
    pts.forEach((p, i) => {
      const dot = el("circle", { class: "dot", cx: X(p.x), cy: Y(p.y), r: 4.5, fill: s.color || "#E9A23B", tabindex: 0, style: `--i:${i}` }, svg);
      wire(dot, p, s, fmt, s.company || company, metricKey);
    });
  });
  if (series.length > 1) {
    const lg = el("g", { class: "legend" }, svg);
    let lx = m.l;
    series.forEach((s) => {
      el("rect", { x: lx, y: 0, width: 10, height: 10, rx: 2, fill: s.color || "#E9A23B" }, lg);
      const t = el("text", { x: lx + 15, y: 9 }, lg);
      t.textContent = s.name;
      lx += 26 + s.name.length * 7;
    });
  }
}
function wire(node, p, s, fmt, company, metricKey) {
  const srcKey = SOURCE_OF[metricKey] || (metricKey === "payout" ? (s.name.startsWith("Free") ? "operating_cash_flow" : "buybacks") : metricKey);
  const src = p.row?.sources?.[srcKey];
  const html = `<b>${fmt(p.y)}</b>${esc(s.name)}, fiscal ${p.x}${src ? `<small>${esc(src.form)} filed ${esc(src.filed)} · click to open</small>` : ""}`;
  node.addEventListener("mousemove", (e) => showTip(e, html));
  node.addEventListener("mouseleave", hideTip);
  node.addEventListener("focus", () => { const r = node.getBoundingClientRect(); showTip({ clientX: r.right, clientY: r.top }, html); });
  node.addEventListener("blur", hideTip);
  const open = () => src && company && window.open(filingUrl(company.cik, src.accn), "_blank", "noopener");
  node.addEventListener("click", open);
  node.addEventListener("keydown", (e) => { if (e.key === "Enter") open(); });
}
function sparkline(values, color = "#E9A23B", w = 100, h = 28) {
  const v = values.map((x, i) => [i, x]).filter(([, x]) => x != null);
  if (v.length < 2) return "";
  const lo = Math.min(...v.map(([, x]) => x)), hi = Math.max(...v.map(([, x]) => x)) || 1;
  const pts = v.map(([i, x]) => `${(i / (values.length - 1)) * w},${h - ((x - lo) / (hi - lo || 1)) * h}`).join(" ");
  return `<svg viewBox="0 0 ${w} ${h}" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${color}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}
function countUp(node, target, fmt) {
  if (reduceMotion || target == null) { node.textContent = fmt(target); return; }
  const start = performance.now(), dur = 900;
  const step = (t) => {
    const k = Math.min(1, (t - start) / dur), e = 1 - (1 - k) ** 3;
    node.textContent = fmt(target * e);
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

// ---------- views ----------
function chipBar(keys, active, onPick) {
  const wrap = document.createElement("div");
  wrap.className = "chips";
  wrap.setAttribute("role", "group");
  wrap.setAttribute("aria-label", "Metric");
  for (const key of keys) {
    const b = document.createElement("button");
    b.className = "chip";
    b.textContent = METRICS[key].label;
    b.setAttribute("aria-pressed", key === active);
    b.onclick = () => { wrap.querySelectorAll(".chip").forEach((c) => c.setAttribute("aria-pressed", c === b)); onPick(key); };
    wrap.appendChild(b);
  }
  return wrap;
}
function companySeries(c, key) {
  if (key === "payout") {
    return [
      { name: "Free cash flow", kind: "bar", color: "#E9A23B", points: seriesOf(c, "free_cash_flow") },
      { name: "Buybacks and dividends", kind: "bar", color: "#7E93B8", points: seriesOf(c, "payout") },
    ];
  }
  return [{ name: METRICS[key].label, kind: METRICS[key].kind, points: seriesOf(c, key) }];
}

async function viewCompany(ticker) {
  const c = await loadCompany(ticker);
  const latest = c.years.at(-1), prior = c.years.at(-2) || {};
  const bank = c.sector === "Banks";
  const marginKey = latest.operating_margin != null ? "operating_margin" : "net_margin";
  const cashKey = bank || latest.free_cash_flow == null ? "net_income" : "free_cash_flow";
  const k = [
    ["Revenue", latest.revenue, money, latest.revenue_growth, "revenue"],
    [METRICS[marginKey].label, latest[marginKey], pct, latest[marginKey] != null && prior[marginKey] != null ? latest[marginKey] - prior[marginKey] : null, marginKey, true],
    [METRICS[cashKey].label, latest[cashKey], money, latest[cashKey] != null && prior[cashKey] > 0 ? latest[cashKey] / prior[cashKey] - 1 : null, cashKey],
    ["Revenue growth, 5-year CAGR", c.summary.revenue_cagr_5y, pct, null, null],
  ];
  const tenK = c.latest_10k;
  main.innerHTML = `
    <section class="company-head">
      <div>
        <h1>${esc(titleCase(c.name))}</h1>
        <p class="meta"><strong>${esc(c.ticker)}</strong>${esc(c.exchange || "")} · ${esc(c.industry || c.sector)} · fiscal year ends ${monthName(c.fiscal_year_end)}</p>
      </div>
      ${tenK ? `<p class="filing-link">Latest annual report<br><a href="${tenK.url}" target="_blank" rel="noopener">${esc(tenK.form)} filed ${esc(tenK.filed)}</a></p>` : ""}
    </section>
    <section class="kpis" aria-label="Fiscal ${latest.fy} at a glance">
      ${k.map(([label, , , delta, key, isPoints]) => `
        <div class="kpi"><h2>${label}${label.includes("CAGR") ? "" : `, FY${latest.fy}`}</h2><div class="v">–</div>
        <div class="d">${delta == null ? "&nbsp;" : `<span class="${delta >= 0 ? "up" : "down"}">${isPoints ? `${delta >= 0 ? "+" : "−"}${Math.abs(delta * 100).toFixed(1)} pts` : signedPct(delta)}</span> vs FY${prior.fy}`}</div>
        ${sparkline(key ? c.years.map((y) => y[key]) : c.summary.revenue_series)}</div>`).join("")}
    </section>
    <section class="chart-block">
      <div><div id="chips"></div><div class="chart" id="chart"></div><p class="chart-note" id="note"></p></div>
      <aside class="signals"><h2>What stands out</h2>${c.signals.length
        ? `<ul>${c.signals.map((s) => `<li class="${s.kind}"><b>${esc(s.title)}</b><span>${esc(s.detail)}</span></li>`).join("")}</ul>`
        : `<p class="none">Nothing unusual in the checks we run: payouts against cash flow, leverage, cash conversion, margin trend, growth trend, dilution and stock-based pay.</p>`}
        ${bank ? `<p class="chart-note">For banks, free cash flow and net debt are left blank: deposits and loans run through those lines, so the usual definitions mislead.</p>` : ""}
      </aside>
    </section>
    <h2 class="section-title">The ledger</h2>
    <div class="ledger-wrap">${ledger(c)}</div>`;
  main.querySelectorAll(".kpi .v").forEach((node, i) => countUp(node, k[i][1], k[i][2]));
  const keys = Object.keys(METRICS).filter((key) => key === "payout" ? !bank && c.years.some((y) => y.shareholder_returns != null) : c.years.some((y) => y[key] != null));
  let active = "revenue";
  const render = (animate) => {
    drawChart($("#chart"), companySeries(c, active), METRICS[active].fmt, { company: c, metricKey: active, animate });
    $("#note").textContent = METRICS[active].note || "Hover a bar for the filing it came from. Click to open it on sec.gov.";
  };
  $("#chips").appendChild(chipBar(keys, active, (key) => { active = key; render(true); }));
  render(true);
  onResize(() => render(false));
  document.title = `${c.ticker} · Filings Terminal`;
}
function monthName(mmdd) {
  if (!mmdd) return "–";
  return new Date(2000, +mmdd.slice(0, 2) - 1, 1).toLocaleString("en-US", { month: "long" });
}
function ledger(c) {
  const years = c.years;
  const head = `<thead><tr><th scope="col">Fiscal year</th>${years.map((y) => `<th scope="col">${y.fy}</th>`).join("")}</tr></thead>`;
  const body = LEDGER.map(([group, rows]) => {
    const live = rows.filter(([key]) => years.some((y) => y[key] != null));
    if (!live.length) return "";
    return `<tr class="group"><th colspan="${years.length + 1}">${group}</th></tr>` + live.map(([key, label, fmt]) => `<tr><th scope="row">${label}</th>${years.map((y) => {
      const v = y[key];
      if (v == null) return `<td class="na">–</td>`;
      const src = y.sources?.[SOURCE_OF[key] || key];
      return src ? `<td><a href="${filingUrl(c.cik, src.accn)}" target="_blank" rel="noopener" title="${esc(src.tag)} · ${esc(src.form)} filed ${esc(src.filed)}">${fmt(v)}</a></td>` : `<td>${fmt(v)}</td>`;
    }).join("")}</tr>`).join("");
  }).join("");
  return `<table class="ledger">${head}<tbody>${body}</tbody></table>`;
}

async function viewCompare(a, b) {
  const [ca, cb] = await Promise.all([loadCompany(a), loadCompany(b)]);
  const opts = (sel) => index.map((c) => `<option value="${c.ticker}"${c.ticker === sel ? " selected" : ""}>${c.ticker}</option>`).join("");
  main.innerHTML = `
    <div class="compare-pick">
      <span><span class="swatch" style="background:#E9A23B"></span><select id="ca" aria-label="First company">${opts(a)}</select></span>
      <span class="vs">against</span>
      <span><span class="swatch" style="background:#7E93B8"></span><select id="cb" aria-label="Second company">${opts(b)}</select></span>
    </div>
    <div id="chips"></div><div class="chart" id="chart"></div><p class="chart-note">Lines show each company's own fiscal years. Hover a point for its source.</p>
    <table class="versus"><thead><tr><th></th><th>${esc(titleCase(ca.name))}</th><th>${esc(titleCase(cb.name))}</th></tr></thead><tbody>
      ${[["Latest fiscal year", (c) => c.summary.latest_fy], ["Revenue", (c) => money(c.summary.revenue)], ["Revenue growth", (c) => signedPct(c.summary.revenue_growth)], ["5-year revenue CAGR", (c) => pct(c.summary.revenue_cagr_5y)], ["Operating margin", (c) => pct(c.summary.operating_margin)], ["FCF margin", (c) => pct(c.summary.fcf_margin)], ["Net debt / EBITDA", (c) => times(c.summary.net_debt_to_ebitda)], ["Return on equity", (c) => pct(c.summary.roe)], ["Signals", (c) => c.signals.map((s) => s.title).join("; ") || "None"]]
        .map(([label, f]) => `<tr><th>${label}</th><td>${f(ca)}</td><td>${f(cb)}</td></tr>`).join("")}
    </tbody></table>`;
  const go = () => { location.hash = `#/compare/${$("#ca").value}/${$("#cb").value}`; };
  $("#ca").onchange = go;
  $("#cb").onchange = go;
  const both = (k) => [ca, cb].every((c) => c.years.some((y) => y[k] != null));
  const keys = Object.keys(METRICS).filter((k) => k !== "payout" && [ca, cb].some((c) => c.years.some((y) => y[k] != null)));
  let active = ["operating_margin", "net_margin", "revenue"].find(both) || keys[0];
  const render = (animate) => drawChart($("#chart"), [
    { name: ca.ticker, kind: "line", color: "#E9A23B", company: ca, points: seriesOf(ca, active) },
    { name: cb.ticker, kind: "line", color: "#7E93B8", company: cb, points: seriesOf(cb, active) },
  ], METRICS[active].fmt, { metricKey: active, animate });
  $("#chips").appendChild(chipBar(keys, active, (k) => { active = k; render(true); }));
  render(true);
  onResize(() => render(false));
  document.title = `${a} vs ${b} · Filings Terminal`;
}

const SCREEN_COLS = [
  ["ticker", "Ticker", (c) => `<span class="tk">${c.ticker}</span>`],
  ["name", "Company", (c) => `<span class="nm">${esc(titleCase(c.name))}</span>`],
  ["revenue", "Revenue", (c) => money(c.revenue)],
  ["revenue_growth", "Growth", (c) => `<span class="${c.revenue_growth >= 0 ? "up" : "down"}">${signedPct(c.revenue_growth)}</span>`],
  ["revenue_cagr_5y", "5-yr CAGR", (c) => pct(c.revenue_cagr_5y)],
  ["operating_margin", "Op. margin", (c) => pct(c.operating_margin)],
  ["fcf_margin", "FCF margin", (c) => pct(c.fcf_margin)],
  ["net_debt_to_ebitda", "Net debt / EBITDA", (c) => times(c.net_debt_to_ebitda)],
  ["roe", "ROE", (c) => pct(c.roe)],
  ["spark", "10 yrs", (c) => sparkline(c.revenue_series, "#E9A23B", 90, 22)],
];
function viewScreener(sector = "All", sortKey = "revenue", dir = -1) {
  const sectors = ["All", ...new Set(index.map((c) => c.sector))];
  const rows = index.filter((c) => sector === "All" || c.sector === sector).sort((x, y) => {
    const a = x[sortKey], b = y[sortKey];
    if (a == null) return 1;
    if (b == null) return -1;
    return (typeof a === "string" ? a.localeCompare(b) : a - b) * dir;
  });
  main.innerHTML = `
    <div class="screener-head"><div><h1>Screener</h1><p>${index.length} companies, each company's latest fiscal year. Sort by any column; pick a row to open the company.</p></div></div>
    <div class="sectors chips" role="group" aria-label="Sector">${sectors.map((s) => `<button class="chip" aria-pressed="${s === sector}" data-s="${esc(s)}">${esc(s)}</button>`).join("")}</div>
    <div class="screen-wrap"><table class="screen"><thead><tr>${SCREEN_COLS.map(([k, label]) => k === "spark" ? `<th>${label}</th>` : `<th${k === sortKey ? ` aria-sort="${dir < 0 ? "descending" : "ascending"}"` : ""}><button data-k="${k}">${label}${k === sortKey ? (dir < 0 ? " ↓" : " ↑") : ""}</button></th>`).join("")}</tr></thead>
    <tbody>${rows.map((c) => `<tr data-t="${c.ticker}" tabindex="0">${SCREEN_COLS.map(([, , f]) => `<td>${f(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  main.querySelectorAll(".sectors .chip").forEach((b) => (b.onclick = () => viewScreener(b.dataset.s, sortKey, dir)));
  main.querySelectorAll("thead button").forEach((b) => (b.onclick = () => viewScreener(sector, b.dataset.k, b.dataset.k === sortKey ? -dir : (b.dataset.k === "name" || b.dataset.k === "ticker" ? 1 : -1))));
  main.querySelectorAll("tbody tr").forEach((tr) => {
    const open = () => (location.hash = `#/${tr.dataset.t}`);
    tr.onclick = open;
    tr.onkeydown = (e) => e.key === "Enter" && open();
  });
  document.title = "Screener · Filings Terminal";
}

// ---------- search ----------
function setupSearch() {
  const input = $("#q"), list = $("#results");
  let hits = [], cur = 0;
  const close = () => { list.hidden = true; input.setAttribute("aria-expanded", "false"); };
  const paint = () => {
    list.innerHTML = hits.map((c, i) => `<li role="option" id="r${i}" aria-selected="${i === cur}" data-t="${c.ticker}"><span class="t">${c.ticker}</span><span>${esc(titleCase(c.name))}</span><span class="s">${esc(c.sector)}</span></li>`).join("");
    input.setAttribute("aria-activedescendant", hits.length ? `r${cur}` : "");
  };
  const pick = (t) => { input.value = ""; close(); input.blur(); location.hash = `#/${t}`; };
  input.addEventListener("input", () => {
    const q = input.value.trim().toLowerCase();
    if (!q) return close();
    hits = index.map((c) => {
      const t = c.ticker.toLowerCase(), n = (c.name || "").toLowerCase();
      const score = t === q ? 0 : t.startsWith(q) ? 1 : n.startsWith(q) ? 2 : n.includes(q) ? 3 : 9;
      return [score, c];
    }).filter(([s]) => s < 9).sort((a, b) => a[0] - b[0]).slice(0, 8).map(([, c]) => c);
    cur = 0;
    list.hidden = !hits.length;
    input.setAttribute("aria-expanded", String(!!hits.length));
    paint();
  });
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { cur = Math.min(cur + 1, hits.length - 1); paint(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { cur = Math.max(cur - 1, 0); paint(); e.preventDefault(); }
    else if (e.key === "Enter" && hits[cur]) pick(hits[cur].ticker);
    else if (e.key === "Escape") { close(); input.blur(); }
  });
  list.addEventListener("mousedown", (e) => { const li = e.target.closest("li"); if (li) pick(li.dataset.t); });
  input.addEventListener("blur", () => setTimeout(close, 120));
  addEventListener("keydown", (e) => {
    if (e.key === "/" && document.activeElement !== input && !/INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName)) { e.preventDefault(); input.focus(); }
  });
}

// ---------- routing ----------
let resizeHandler = null, resizeTimer = 0;
function onResize(fn) { resizeHandler = fn; }
addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => resizeHandler?.(), 150); });

async function route() {
  hideTip();
  resizeHandler = null;
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map((p) => decodeURIComponent(p).toUpperCase());
  const view = parts[0] === "SCREENER" ? "screener" : parts[0] === "COMPARE" ? "compare" : "company";
  document.querySelectorAll(".views a").forEach((a) => a.toggleAttribute("aria-current", a.dataset.view === view) || a.dataset.view === view && a.setAttribute("aria-current", "page"));
  try {
    if (view === "screener") viewScreener();
    else if (view === "compare") await viewCompare(parts[1] || "AAPL", parts[2] || "MSFT");
    else await viewCompany(parts[0] || "BX");
  } catch (err) {
    main.innerHTML = `<p class="empty">${esc(err.message)}. Try the search box, or open the <a href="#/screener">screener</a> to see every company we cover.</p>`;
  }
  scrollTo({ top: 0 });
}

await loadIndex();
setupSearch();
addEventListener("hashchange", route);
route();
