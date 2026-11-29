// Filings Terminal: a static front end over site/data/*.json, built by pipeline/build.py.

const $ = (sel, root = document) => root.querySelector(sel);
const main = $("#main");
const tip = $("#tip");
const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)").matches || new URLSearchParams(location.search).has("still");
if (new URLSearchParams(location.search).has("still")) document.documentElement.classList.add("still"); // for screenshots: final state, no motion
const cache = new Map();
let index = [];

// ---------- formatting ----------
const money = (v) => {
  if (v == null || Number.isNaN(v)) return "–";
  const a = Math.abs(v), s = v < 0 ? "−" : "";
  if (a >= 1e12) return `${s}$${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(a >= 1e11 ? 0 : 1)}B`;
  if (a >= 1e6) return `${s}$${(a / 1e6).toFixed(0)}M`;
  return `${s}$${Math.round(a).toLocaleString()}`;
};
const pct = (v, d = 1) => (v == null ? "–" : `${(v * 100).toFixed(d)}%`);
const signedPct = (v) => (v == null ? "–" : `${v > 0 ? "+" : v < 0 ? "−" : ""}${Math.abs(v * 100).toFixed(1)}%`);
const times = (v) => (v == null ? "–" : `${v.toFixed(1)}×`);
const count = (v) => (v == null ? "–" : v >= 1e9 ? `${(v / 1e9).toFixed(2)}B` : `${(v / 1e6).toFixed(0)}M`);
const usd = (v) => (v == null ? "–" : `$${v.toFixed(2)}`);
const filingUrl = (cik, accn) => `https://www.sec.gov/Archives/edgar/data/${cik}/${accn.replaceAll("-", "")}/${accn}-index.htm`;
const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const KEEP_UPPER = new Set(["IBM", "UPS", "RTX", "MSCI", "CME", "KKR", "TPG", "AT&T", "S&P", "AMD", "CVS"]);
function niceName(raw) {
  if (!raw) return "";
  const name = raw.replace(/\s*\/[a-z]{2,3}\/?$/i, "").replace(/\s+(the)$/i, "").trim(); // EDGAR adds state tags like "/DE/"
  if (name !== name.toUpperCase()) return name;
  return name.split(/\s+/).map((w, i) => {
    if (KEEP_UPPER.has(w)) return w;
    if (w === "JPMORGAN") return "JPMorgan";
    const lower = w.toLowerCase();
    if (i && ["and", "of", "the"].includes(lower)) return lower;
    return lower.replace(/^[a-z]/, (m) => m.toUpperCase());
  }).join(" ");
}
const isMac = /Mac|iPhone|iPad/.test(navigator.platform);

// ---------- metric catalogue ----------
const METRICS = {
  revenue: { label: "Revenue", fmt: money, kind: "bar" },
  net_income: { label: "Net income", fmt: money, kind: "bar" },
  free_cash_flow: { label: "Free cash flow", fmt: money, kind: "bar", note: "Operating cash flow minus capital expenditure." },
  payout: { label: "Payouts vs cash", fmt: money, kind: "pair", note: "Buybacks plus dividends (steel) against free cash flow (amber). Steel above amber means the company returned more than it generated that year." },
  operating_margin: { label: "Operating margin", fmt: pct, kind: "line" },
  gross_margin: { label: "Gross margin", fmt: pct, kind: "line" },
  net_margin: { label: "Net margin", fmt: pct, kind: "line" },
  fcf_margin: { label: "FCF margin", fmt: pct, kind: "line" },
  roe: { label: "ROE", fmt: pct, kind: "line", note: "Return on equity: net income over average shareholders' equity." },
  net_debt: { label: "Net debt", fmt: money, kind: "bar", note: "Total debt minus cash and equivalents. Below zero means more cash than debt." },
  diluted_shares: { label: "Shares", fmt: count, kind: "bar", note: "Weighted-average diluted shares outstanding." },
  rnd: { label: "R&D", fmt: money, kind: "bar" },
};
const LEDGER = [
  ["Income statement", [["revenue", "Revenue", money], ["revenue_growth", "Growth", signedPct], ["gross_profit", "Gross profit", money], ["operating_income", "Operating income", money], ["net_income", "Net income", money], ["eps_diluted", "Diluted EPS", usd], ["rnd", "R&D", money], ["sbc", "Stock-based pay", money]]],
  ["Margins and returns", [["gross_margin", "Gross margin", pct], ["operating_margin", "Operating margin", pct], ["net_margin", "Net margin", pct], ["fcf_margin", "FCF margin", pct], ["roe", "Return on equity", pct]]],
  ["Cash flow", [["operating_cash_flow", "Operating cash flow", money], ["capex", "Capital expenditure", money], ["free_cash_flow", "Free cash flow", money], ["buybacks", "Buybacks", money], ["dividends", "Dividends", money]]],
  ["Balance sheet", [["cash", "Cash and equivalents", money], ["total_debt", "Total debt", money], ["net_debt", "Net debt", money], ["net_debt_to_ebitda", "Net debt / EBITDA", times], ["equity", "Shareholders' equity", money], ["diluted_shares", "Diluted shares", count]]],
];
// Derived values cite the filing of the line they are built from.
const SOURCE_OF = { gross_margin: "revenue", operating_margin: "operating_income", net_margin: "net_income", fcf_margin: "operating_cash_flow", free_cash_flow: "operating_cash_flow", roe: "net_income", revenue_growth: "revenue", net_debt: "cash", total_debt: "cash", net_debt_to_ebitda: "operating_income", payout: "buybacks" };
// Colors come from the active theme's CSS tokens, so the charts always match the page.
let COLORS = {};
function readTheme() {
  const cs = getComputedStyle(document.documentElement);
  const v = (name) => cs.getPropertyValue(name).trim();
  COLORS = { amber: v("--s1"), steel: v("--s2"), loss: v("--neg"), mapNeg: v("--map-neg"), mapMid: v("--map-mid"), mapPos: v("--map-pos") };
}
readTheme();
const hexRgb = (h) => { const n = parseInt(h.replace("#", ""), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const inkOn = ([r, g, b]) => (0.2126 * r + 0.7152 * g + 0.0722 * b > 150 ? "#0E0E0C" : "#FFFFFF");

// ---------- data ----------
async function loadIndex() {
  const data = await (await fetch("data/index.json")).json();
  index = data.companies;
  $("#stamp").textContent = `Data refreshed ${data.generated.replace("T", " at ").replace("Z", " UTC")}.`;
}
async function loadCompany(ticker) {
  if (!cache.has(ticker)) {
    const res = await fetch(`data/${encodeURIComponent(ticker)}.json`);
    if (!res.ok) throw new Error(`We don't cover ${ticker} yet`);
    cache.set(ticker, await res.json());
  }
  return cache.get(ticker);
}
const seriesOf = (c, key) => c.years.map((y) => ({ x: y.fy, y: key === "payout" ? y.shareholder_returns : y[key], row: y }));

// ---------- tooltips ----------
function showTip(evt, html) {
  tip.innerHTML = html;
  tip.hidden = false;
  const r = tip.getBoundingClientRect();
  let x = evt.clientX + 14, y = evt.clientY - r.height - 12;
  if (x + r.width > innerWidth - 8) x = evt.clientX - r.width - 14;
  if (y < 64) y = evt.clientY + 18;
  tip.style.left = `${x}px`;
  tip.style.top = `${y}px`;
}
const hideTip = () => (tip.hidden = true);

// ---------- tiny SVG helpers ----------
const svgNS = "http://www.w3.org/2000/svg";
function el(name, attrs = {}, parent) {
  const node = document.createElementNS(svgNS, name);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, v);
  if (parent) parent.appendChild(node);
  return node;
}
function niceTicks(min, max, n = 4) {
  if (min === max) max = min + Math.abs(min || 1);
  const step0 = (max - min) / n, mag = 10 ** Math.floor(Math.log10(step0));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= step0);
  const lo = Math.floor(min / step) * step, hi = Math.ceil(max / step) * step;
  const out = [];
  for (let v = lo; v <= hi + step / 2; v += step) out.push(+v.toPrecision(12));
  return out;
}
let gradId = 0;
function sparkline(values, color = COLORS.amber, w = 84, h = 28) {
  const v = values.map((x, i) => [i, x]).filter(([, x]) => x != null);
  if (v.length < 2) return "";
  const lo = Math.min(...v.map(([, x]) => x)), hi = Math.max(...v.map(([, x]) => x));
  const P = v.map(([i, x]) => [(i / (values.length - 1)) * w, h - 2 - ((x - lo) / (hi - lo || 1)) * (h - 4)]);
  const line = P.map((p, i) => `${i ? "L" : "M"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join("");
  const id = `sg${gradId++}`;
  const last = P.at(-1);
  return `<svg viewBox="0 0 ${w} ${h}" aria-hidden="true"><defs><linearGradient id="${id}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${color}" stop-opacity=".35"/><stop offset="1" stop-color="${color}" stop-opacity="0"/></linearGradient></defs><path d="${line}L${last[0]},${h}L${P[0][0]},${h}Z" fill="url(#${id})"/><path d="${line}" fill="none" stroke="${color}" stroke-width="1.5" stroke-linejoin="round" stroke-linecap="round"/><circle cx="${last[0]}" cy="${last[1]}" r="2.2" fill="${color}"/></svg>`;
}

// ---------- the chart: morphs between metrics, crosshair readout ----------
const ease = (t) => 1 - (1 - t) ** 3;
class Chart {
  constructor(container) {
    this.el = container;
    this.prev = null; // previous pixel geometry, keyed for morphing
    this.raf = 0;
    this.readout = document.createElement("div");
    this.readout.className = "readout";
    this.readout.setAttribute("aria-hidden", "true");
  }
  /** series: [{name, colorName, kind:'bar'|'line', company, points:[{x, y, row}]}] */
  draw(series, fmt, { metricKey, company, morph = true } = {}) {
    cancelAnimationFrame(this.raf);
    const box = this.el;
    box.innerHTML = "";
    box.appendChild(this.readout);
    this.readout.classList.remove("on");
    const W = box.clientWidth || 800, H = box.clientHeight || 360;
    const m = { t: 22, r: 16, b: 26, l: 58 };
    const svg = el("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": `${series.map((s) => s.name).join(" and ")}, by fiscal year` }, box);
    const defs = el("defs", {}, svg);
    for (const [name, c] of Object.entries(COLORS)) {
      const g = el("linearGradient", { id: `bar-${name}`, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
      el("stop", { offset: 0, "stop-color": c, "stop-opacity": 1 }, g);
      el("stop", { offset: 1, "stop-color": c, "stop-opacity": 0.5 }, g);
      const a = el("linearGradient", { id: `area-${name}`, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
      el("stop", { offset: 0, "stop-color": c, "stop-opacity": 0.26 }, a);
      el("stop", { offset: 1, "stop-color": c, "stop-opacity": 0 }, a);
    }
    const xs = [...new Set(series.flatMap((s) => s.points.map((p) => p.x)))].sort((a, b) => a - b);
    const vals = series.flatMap((s) => s.points.map((p) => p.y)).filter((v) => v != null);
    if (!vals.length) {
      el("text", { x: W / 2, y: H / 2, "text-anchor": "middle", fill: "#8F9BB3", "font-size": 14 }, svg).textContent = "Not reported in this company's filings";
      this.prev = null;
      return;
    }
    const hasBars = series.some((s) => s.kind === "bar");
    const lo = Math.min(hasBars ? 0 : Infinity, ...vals), hi = Math.max(hasBars ? 0 : -Infinity, ...vals);
    const pad = hasBars ? 0 : (hi - lo) * 0.08;
    const ticks = niceTicks(lo - pad, hi + pad);
    const y0 = ticks[0], y1 = ticks.at(-1);
    const Y = (v) => m.t + (1 - (v - y0) / (y1 - y0)) * (H - m.t - m.b);
    const base = Y(Math.min(Math.max(0, y0), y1));
    const band = (W - m.l - m.r) / xs.length;
    const X = (x) => m.l + band * (xs.indexOf(x) + 0.5);

    const grid = el("g", { class: "grid" }, svg);
    for (const t of ticks) {
      el("line", { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t) }, grid);
      el("text", { x: m.l - 10, y: Y(t) + 4, "text-anchor": "end" }, grid).textContent = fmt(t);
    }
    if (y0 < 0 && y1 > 0) el("line", { class: "zero", x1: m.l, x2: W - m.r, y1: Y(0), y2: Y(0) }, svg);
    const hoverBand = el("rect", { class: "hover-band", x: 0, y: m.t - 8, width: band, height: H - m.t - m.b + 8, rx: 6, opacity: 0 }, svg);
    const axis = el("g", { class: "axis" }, svg);
    const labelEvery = Math.ceil(xs.length / Math.max(1, Math.floor((W - m.l) / 52)));
    const axisLabels = xs.map((x, i) => {
      const t = el("text", { x: X(x), y: H - 6, "text-anchor": "middle" }, axis);
      t.textContent = `FY${String(x).slice(2)}`;
      if (i % labelEvery && i !== xs.length - 1) t.setAttribute("opacity", 0);
      return t;
    });

    // Target geometry
    const bars = series.filter((s) => s.kind === "bar");
    const bw = Math.min(44, band * (bars.length > 1 ? 0.34 : 0.58));
    const targets = [];
    bars.forEach((s, si) => {
      const colorName = s.colorName || (si ? "steel" : "amber");
      s.points.forEach((p, i) => {
        if (p.y == null) return;
        const offset = bars.length > 1 ? (si - (bars.length - 1) / 2) * (bw + 4) : 0;
        const yv = Y(p.y);
        const rect = el("rect", { x: X(p.x) - bw / 2 + offset, width: bw, rx: 3, fill: `url(#bar-${p.y < 0 && bars.length === 1 ? "loss" : colorName})` }, svg);
        targets.push({ kind: "bar", node: rect, key: `b${si}:${p.x}`, i, top: Math.min(yv, base), h: Math.max(1.5, Math.abs(yv - base)) });
      });
    });
    series.filter((s) => s.kind === "line").forEach((s, si) => {
      const colorName = s.colorName || (si ? "steel" : "amber");
      const pts = s.points.filter((p) => p.y != null).map((p) => ({ x: X(p.x), y: Y(p.y), fx: p.x }));
      if (!pts.length) return;
      const area = el("path", { fill: `url(#area-${colorName})` }, svg);
      const path = el("path", { class: "line", stroke: COLORS[colorName] }, svg);
      const dots = pts.map((p) => el("circle", { class: "dot", cx: p.x, r: 3.5, fill: COLORS[colorName] }, svg));
      targets.push({ kind: "line", key: `l${si}`, area, path, dots, pts, bottom: H - m.b, i: 0 });
    });

    // Value label on the latest point of the first series
    const first = series[0], lastPt = first.points.filter((p) => p.y != null).at(-1);
    let endLabel = null;
    if (lastPt) {
      const below = lastPt.y < 0 && first.kind === "bar";
      endLabel = el("text", { class: "end-label", x: X(lastPt.x) + (bars.length > 1 ? -(bw + 4) / 2 : 0), y: below ? Y(lastPt.y) + 16 : Y(lastPt.y) - 9, "text-anchor": "middle", fill: COLORS[first.colorName || "amber"], opacity: 0 }, svg);
      endLabel.textContent = fmt(lastPt.y);
    }

    // Morph from the previous geometry, or grow from the baseline the first time
    const prev = morph ? this.prev : null;
    const animate = !reduceMotion;
    const start = performance.now(), dur = prev ? 650 : 900;
    const frame = (now) => {
      let done = true;
      for (const t of targets) {
        const delay = prev ? 0 : t.i * 45;
        const k = animate ? ease(Math.min(1, Math.max(0, (now - start - delay) / dur))) : 1;
        if (k < 1) done = false;
        if (t.kind === "bar") {
          const from = prev?.[t.key] || { top: base, h: 0 };
          t.node.setAttribute("y", from.top + (t.top - from.top) * k);
          t.node.setAttribute("height", Math.max(0, from.h + (t.h - from.h) * k));
        } else {
          const fromPts = prev?.[t.key];
          const cur = t.pts.map((p) => {
            const f = Array.isArray(fromPts) ? fromPts.find((q) => q.fx === p.fx) : null;
            const fy = f ? f.y : prev ? p.y : t.bottom;
            return { x: p.x, y: fy + (p.y - fy) * k };
          });
          const d = cur.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join("");
          t.path.setAttribute("d", d);
          t.area.setAttribute("d", `${d}L${cur.at(-1).x},${t.bottom}L${cur[0].x},${t.bottom}Z`);
          t.dots.forEach((dot, i) => dot.setAttribute("cy", cur[i].y));
        }
      }
      if (endLabel) endLabel.setAttribute("opacity", done ? 1 : 0);
      if (!done) this.raf = requestAnimationFrame(frame);
    };
    if (animate) this.raf = requestAnimationFrame(frame);
    else frame(start);

    this.prev = {};
    for (const t of targets) this.prev[t.key] = t.kind === "bar" ? { top: t.top, h: t.h } : t.pts;

    // Crosshair: one hit area per fiscal year
    const showYear = (x, i) => {
      hoverBand.setAttribute("x", X(x) - band / 2 + 3);
      hoverBand.setAttribute("width", band - 6);
      hoverBand.setAttribute("opacity", 1);
      axisLabels.forEach((t, j) => t.classList.toggle("on", j === i));
      const rows = series.map((s, si) => {
        const p = s.points.find((q) => q.x === x);
        const prevP = s.points.find((q) => q.x === x - 1);
        const g = fmt === money && p?.y != null && prevP?.y > 0 ? p.y / prevP.y - 1 : null;
        const color = COLORS[s.colorName || (si ? "steel" : "amber")];
        return `<div class="row"><span><i class="sw" style="background:${color}"></i>${esc(s.name)}</span><b>${fmt(p?.y)}</b></div>${g != null ? `<div class="row"><span></span><span style="color:${g >= 0 ? "var(--tip-ink)" : "var(--neg)"}">${signedPct(g)} on FY${String(x - 1).slice(2)}</span></div>` : ""}`;
      }).join("");
      const src = this.sourceFor(series, x, metricKey);
      this.readout.innerHTML = `<div class="yr">Fiscal ${x}</div>${rows}${src ? `<small>${esc(src.form)} filed ${esc(src.filed)} · click to open</small>` : ""}`;
      this.readout.classList.add("on");
      const rw = this.readout.offsetWidth;
      this.readout.style.left = `${Math.min(Math.max(X(x) - rw / 2, 0), W - rw)}px`;
    };
    const hideYear = () => {
      hoverBand.setAttribute("opacity", 0);
      axisLabels.forEach((t) => t.classList.remove("on"));
      this.readout.classList.remove("on");
    };
    xs.forEach((x, i) => {
      const hit = el("rect", { class: "hit", x: X(x) - band / 2, y: 0, width: band, height: H, tabindex: 0, role: "button", "aria-label": `Fiscal ${x}` }, svg);
      hit.addEventListener("mouseenter", () => showYear(x, i));
      hit.addEventListener("focus", () => showYear(x, i));
      hit.addEventListener("mouseleave", hideYear);
      hit.addEventListener("blur", hideYear);
      const open = () => {
        const src = this.sourceFor(series, x, metricKey);
        const co = series[0].company || company;
        if (src && co) window.open(filingUrl(co.cik, src.accn), "_blank", "noopener");
      };
      hit.addEventListener("click", open);
      hit.addEventListener("keydown", (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(); } });
    });
  }
  sourceFor(series, x, metricKey) {
    const p = series[0].points.find((q) => q.x === x);
    return p?.row?.sources?.[SOURCE_OF[metricKey] || metricKey] || p?.row?.sources?.revenue;
  }
}

function countUp(node, target, fmt) {
  if (reduceMotion || target == null) { node.textContent = fmt(target); return; }
  const start = performance.now(), dur = 1000;
  const step = (t) => {
    const k = Math.min(1, (t - start) / dur);
    node.textContent = fmt(target * ease(k));
    if (k < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}
function segmented(keys, active, onPick, labelOf = (k) => METRICS[k].label) {
  const wrap = document.createElement("div");
  wrap.className = "seg";
  wrap.setAttribute("role", "group");
  for (const key of keys) {
    const b = document.createElement("button");
    b.type = "button";
    b.textContent = labelOf(key);
    b.setAttribute("aria-pressed", key === active);
    b.onclick = () => { wrap.querySelectorAll("button").forEach((c) => c.setAttribute("aria-pressed", c === b)); onPick(key); };
    wrap.appendChild(b);
  }
  return wrap;
}

// ---------- views ----------
let resizeHandler = null;
function companySeries(c, key) {
  if (key === "payout") {
    return [
      { name: "Free cash flow", kind: "bar", colorName: "amber", points: seriesOf(c, "free_cash_flow") },
      { name: "Buybacks and dividends", kind: "bar", colorName: "steel", points: seriesOf(c, "payout") },
    ];
  }
  return [{ name: METRICS[key].label, kind: METRICS[key].kind, points: seriesOf(c, key) }];
}
function monthName(mmdd) {
  return mmdd ? new Date(2000, +mmdd.slice(0, 2) - 1, 1).toLocaleString("en-US", { month: "long" }) : "–";
}

function renderCompany(c) {
  const latest = c.years.at(-1), prior = c.years.at(-2) || {};
  const bank = c.sector === "Banks";
  const marginKey = latest.operating_margin != null ? "operating_margin" : "net_margin";
  const cashKey = bank || latest.free_cash_flow == null ? "net_income" : "free_cash_flow";
  const fy = (y) => `FY${String(y).slice(2)}`;
  const kpis = [
    ["Revenue", latest.revenue, money, latest.revenue_growth, "revenue"],
    [METRICS[marginKey].label, latest[marginKey], pct, latest[marginKey] != null && prior[marginKey] != null ? latest[marginKey] - prior[marginKey] : null, marginKey, true],
    [METRICS[cashKey].label, latest[cashKey], money, latest[cashKey] != null && prior[cashKey] > 0 ? latest[cashKey] / prior[cashKey] - 1 : null, cashKey],
    ["Revenue growth a year", c.summary.revenue_cagr_5y, pct, null, null],
  ];
  const tenK = c.latest_10k;
  main.innerHTML = `
    <section class="company-head">
      <div>
        <h1>${esc(niceName(c.name))}</h1>
        <p class="meta"><span class="pill tk">${esc(c.ticker)}</span>${c.exchange ? `<span class="pill">${esc(c.exchange)}</span>` : ""}<span class="pill">${esc(c.sector)}</span><span>${esc(c.industry || "")}</span></p>
      </div>
      ${tenK ? `<p class="filing-link">Fiscal year ends in ${monthName(c.fiscal_year_end)}<br>Latest <a href="${tenK.url}" target="_blank" rel="noopener">${esc(tenK.form)}, filed ${esc(tenK.filed)}</a></p>` : ""}
    </section>
    <section class="kpis" aria-label="Fiscal ${latest.fy} at a glance">
      ${kpis.map(([label, , , delta, key, isPoints]) => `
        <div class="kpi"><h2>${label}, ${key ? fy(latest.fy) : `${fy(latest.fy - 5)}–${String(latest.fy).slice(2)}`}</h2><div class="v">–</div>
        <div class="d">${delta == null ? (key ? "&nbsp;" : "Compound annual rate") : `<span class="${delta >= 0 ? "up" : "down"}">${isPoints ? `${delta >= 0 ? "+" : "−"}${Math.abs(delta * 100).toFixed(1)} pts` : signedPct(delta)}</span> on prior year`}</div>
        ${sparkline(key ? c.years.map((y) => y[key]) : c.summary.revenue_series)}</div>`).join("")}
    </section>
    <section class="chart-block">
      <div>
        <div class="chart-top"><div id="seg"></div></div>
        <div class="chart" id="chart"></div>
        <p class="chart-note" id="note"></p>
      </div>
      <aside class="signals"><h2>What stands out</h2>${c.signals.length
        ? `<ul>${c.signals.map((s) => `<li class="${s.kind}"><b>${esc(s.title)}</b><span>${esc(s.detail)}</span></li>`).join("")}</ul>`
        : `<p class="none">Nothing unusual in the checks we run: payouts against cash flow, leverage, cash conversion, margin trend, growth trend, dilution and stock-based pay.</p>`}
        ${bank ? `<p class="bank-note">For banks, free cash flow and net debt are left blank: deposits and loans run through those lines, so the usual definitions mislead.</p>` : ""}
      </aside>
    </section>
    <div class="ledger-head"><h2 class="section-title">The ledger</h2><p>Every cell links to the filing it came from.</p></div>
    <div class="ledger-wrap">${ledger(c)}</div>`;
  main.querySelectorAll(".kpi .v").forEach((node, i) => countUp(node, kpis[i][1], kpis[i][2]));
  const keys = Object.keys(METRICS).filter((key) => key === "payout" ? !bank && c.years.some((y) => y.shareholder_returns != null) : c.years.some((y) => y[key] != null));
  let active = "revenue";
  const chart = new Chart($("#chart"));
  const render = (morph) => {
    chart.draw(companySeries(c, active), METRICS[active].fmt, { company: c, metricKey: active, morph });
    $("#note").textContent = METRICS[active].note || "Hover a year to read it; click to open that year's filing on sec.gov.";
  };
  $("#seg").appendChild(segmented(keys, active, (key) => { active = key; render(true); }));
  render(false);
  resizeHandler = () => render(false);
  document.title = `${c.ticker} · ${niceName(c.name)} · Filings Terminal`;
}
function ledger(c) {
  const years = c.years;
  const head = `<thead><tr><th scope="col">Fiscal year</th>${years.map((y) => `<th scope="col">${y.fy}</th>`).join("")}</tr></thead>`;
  const body = LEDGER.map(([group, rows]) => {
    const live = rows.filter(([key]) => years.some((y) => y[key] != null));
    if (!live.length) return "";
    return `<tr class="group"><th colspan="${years.length + 1}">${group}</th></tr>` + live.map(([key, label, fmt], i) => `<tr${Math.floor(i / 3) % 2 === 0 ? ' class="band"' : ""}><th scope="row">${label}</th>${years.map((y) => {
      const v = y[key];
      if (v == null) return `<td class="na">–</td>`;
      const src = y.sources?.[SOURCE_OF[key] || key];
      return src ? `<td><a href="${filingUrl(c.cik, src.accn)}" target="_blank" rel="noopener" title="${esc(src.tag)}, ${esc(src.form)} filed ${esc(src.filed)}">${fmt(v)}</a></td>` : `<td>${fmt(v)}</td>`;
    }).join("")}</tr>`).join("");
  }).join("");
  return `<table class="ledger">${head}<tbody>${body}</tbody></table>`;
}

function renderCompare(ca, cb) {
  const opts = (sel) => index.map((c) => `<option value="${c.ticker}"${c.ticker === sel ? " selected" : ""}>${c.ticker}</option>`).join("");
  const rows = [["Latest fiscal year", (c) => c.summary.latest_fy], ["Revenue", (c) => money(c.summary.revenue)], ["Revenue growth", (c) => signedPct(c.summary.revenue_growth)], ["5-year revenue CAGR", (c) => pct(c.summary.revenue_cagr_5y)], ["Operating margin", (c) => pct(c.summary.operating_margin)], ["FCF margin", (c) => pct(c.summary.fcf_margin)], ["Net debt / EBITDA", (c) => times(c.summary.net_debt_to_ebitda)], ["Return on equity", (c) => pct(c.summary.roe)], ["Signals", (c) => c.signals.map((s) => s.title).join("; ") || "None"]];
  main.innerHTML = `
    <div class="compare-pick">
      <span><i class="swatch" style="background:${COLORS.amber}"></i><select id="ca" aria-label="First company">${opts(ca.ticker)}</select></span>
      <span class="vs">against</span>
      <span><i class="swatch" style="background:${COLORS.steel}"></i><select id="cb" aria-label="Second company">${opts(cb.ticker)}</select></span>
    </div>
    <div class="chart-top"><div id="seg"></div></div>
    <div class="chart" id="chart"></div>
    <p class="chart-note">Each line follows its own company's fiscal years. Hover a year to compare; click to open the first company's filing.</p>
    <table class="versus"><thead><tr><th></th><th>${esc(niceName(ca.name))}</th><th>${esc(niceName(cb.name))}</th></tr></thead><tbody>
      ${rows.map(([label, f]) => `<tr><th>${label}</th><td>${f(ca)}</td><td>${f(cb)}</td></tr>`).join("")}
    </tbody></table>`;
  const go = () => { location.hash = `#/compare/${$("#ca").value}/${$("#cb").value}`; };
  $("#ca").onchange = go;
  $("#cb").onchange = go;
  const has = (c, k) => c.years.some((y) => y[k] != null);
  const keys = Object.keys(METRICS).filter((k) => k !== "payout" && (has(ca, k) || has(cb, k)));
  let active = ["operating_margin", "net_margin", "revenue"].find((k) => has(ca, k) && has(cb, k)) || keys[0];
  const chart = new Chart($("#chart"));
  const render = (morph) => chart.draw([
    { name: ca.ticker, kind: "line", colorName: "amber", company: ca, points: seriesOf(ca, active) },
    { name: cb.ticker, kind: "line", colorName: "steel", company: cb, points: seriesOf(cb, active) },
  ], METRICS[active].fmt, { metricKey: active, morph });
  $("#seg").appendChild(segmented(keys, active, (k) => { active = k; render(true); }));
  render(false);
  resizeHandler = () => render(false);
  document.title = `${ca.ticker} vs ${cb.ticker} · Filings Terminal`;
}

// ---------- market map (squarified treemap) and table ----------
function squarify(items, x, y, w, h) {
  const out = [];
  const total = items.reduce((s, d) => s + d.value, 0);
  if (!total || w <= 0 || h <= 0) return out;
  const scale = (w * h) / total;
  let rest = items.map((d) => ({ d, a: d.value * scale }));
  const worst = (row, side) => {
    const s = row.reduce((t, r) => t + r.a, 0), mx = Math.max(...row.map((r) => r.a)), mn = Math.min(...row.map((r) => r.a));
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  while (rest.length) {
    const side = Math.min(w, h);
    const row = [rest[0]];
    let i = 1;
    while (i < rest.length && worst([...row, rest[i]], side) <= worst(row, side)) row.push(rest[i++]);
    const s = row.reduce((t, r) => t + r.a, 0);
    if (w >= h) {
      const cw = s / h;
      let cy = y;
      for (const r of row) { const rh = r.a / cw; out.push({ d: r.d, x, y: cy, w: cw, h: rh }); cy += rh; }
      x += cw; w -= cw;
    } else {
      const rh = s / w;
      let cx = x;
      for (const r of row) { const rw = r.a / rh; out.push({ d: r.d, x: cx, y, w: rw, h: rh }); cx += rw; }
      y += rh; h -= rh;
    }
    rest = rest.slice(row.length);
  }
  return out;
}
function growthColor(g) {
  const neutral = hexRgb(COLORS.mapMid), gain = hexRgb(COLORS.mapPos), loss = hexRgb(COLORS.mapNeg);
  if (g == null) return neutral;
  const mix = (a, b, t) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return g >= 0 ? mix(neutral, gain, Math.min(1, g / 0.25)) : mix(neutral, loss, Math.min(1, -g / 0.15));
}
const SCREEN_COLS = [
  ["ticker", "Ticker", (c) => `<span class="tk">${c.ticker}</span>`],
  ["name", "Company", (c) => `<span class="nm">${esc(niceName(c.name))}</span>`],
  ["revenue", "Revenue", (c) => money(c.revenue)],
  ["revenue_growth", "Growth", (c) => `<span class="${c.revenue_growth >= 0 ? "up" : "down"}">${signedPct(c.revenue_growth)}</span>`],
  ["revenue_cagr_5y", "5-yr CAGR", (c) => pct(c.revenue_cagr_5y)],
  ["operating_margin", "Op. margin", (c) => pct(c.operating_margin)],
  ["fcf_margin", "FCF margin", (c) => pct(c.fcf_margin)],
  ["net_debt_to_ebitda", "Net debt / EBITDA", (c) => times(c.net_debt_to_ebitda)],
  ["roe", "ROE", (c) => pct(c.roe)],
  ["spark", "10 yrs", (c) => sparkline(c.revenue_series, COLORS.amber, 84, 22)],
];
const screenState = { mode: "map", sector: "All", sortKey: "revenue", dir: -1 };
function renderScreener() {
  const s = screenState;
  const sectors = ["All", ...new Set(index.map((c) => c.sector))];
  main.innerHTML = `
    <div class="screener-head"><div><h1>The market, by filing</h1><p>${index.length} companies. Each tile is sized by its latest annual revenue and colored by how fast that revenue grew. Pick a tile to open the company.</p></div></div>
    <div class="toolbar"><div id="mode"></div>${s.mode === "map" ? `<div class="legend-scale"><span>Shrinking</span><i></i><span>Growing 25% or more</span></div>` : ""}</div>
    <div class="toolbar"><div id="sectors"></div></div>
    <div id="body"></div>`;
  $("#mode").appendChild(segmented(["map", "table"], s.mode, (k) => { s.mode = k; renderScreener(); }, (k) => (k === "map" ? "Map" : "Table")));
  $("#sectors").appendChild(segmented(sectors, s.sector, (k) => { s.sector = k; renderScreener(); }, (k) => k));
  const rows = index.filter((c) => s.sector === "All" || c.sector === s.sector);
  if (s.mode === "map") drawMap($("#body"), rows, true);
  else drawTable($("#body"), rows);
  resizeHandler = s.mode === "map" ? () => drawMap($("#body"), rows, false) : null;
  document.title = "Market · Filings Terminal";
}
function drawMap(body, rows, enter) {
  body.innerHTML = `<div class="map${enter ? " enter" : ""}" id="map"></div>`;
  const map = $("#map");
  const W = map.clientWidth, H = map.clientHeight;
  const bySector = new Map();
  for (const c of rows) {
    if (!(c.revenue > 0)) continue;
    if (!bySector.has(c.sector)) bySector.set(c.sector, []);
    bySector.get(c.sector).push(c);
  }
  const groups = [...bySector].map(([sector, cs]) => ({ sector, value: cs.reduce((t, c) => t + c.revenue, 0), cs })).sort((a, b) => b.value - a.value);
  let html = "", n = 0;
  for (const g of squarify(groups, 0, 0, W, H)) {
    const items = g.d.cs.map((c) => ({ c, value: c.revenue })).sort((a, b) => b.value - a.value);
    const labelled = groups.length > 1 && g.w > 110 && g.h > 60;
    const inset = labelled ? 18 : 0; // a strip for the sector name, so it never covers a ticker
    if (labelled) html += `<span class="sector-label" style="left:${g.x}px;top:${g.y}px;width:${g.w}px">${esc(g.d.sector)}</span>`;
    for (const t of squarify(items, g.x, g.y + inset, g.w, g.h - inset)) {
      const c = t.d.c;
      const fs = Math.max(10, Math.min(30, Math.sqrt(t.w * t.h) / 7));
      const size = t.w < 34 || t.h < 20 ? "tiny" : t.w < 80 || t.h < 52 ? "small" : "";
      html += `<a class="tile ${size}" href="#/${c.ticker}" data-t="${c.ticker}" style="left:${t.x}px;top:${t.y}px;width:${t.w}px;height:${t.h}px;background:rgb(${growthColor(c.revenue_growth).join(",")});color:${inkOn(growthColor(c.revenue_growth))};--fs:${fs}px;--i:${n++}">${t.w > 22 && t.h > 14 ? `<b>${c.ticker}</b>` : ""}<span class="g">${signedPct(c.revenue_growth)}</span><span>${money(c.revenue)}</span></a>`;
    }
  }
  map.innerHTML = html;
  map.querySelectorAll(".tile").forEach((a) => {
    const c = index.find((x) => x.ticker === a.dataset.t);
    const info = `<b>${esc(niceName(c.name))}</b>Revenue ${money(c.revenue)}, ${signedPct(c.revenue_growth)} on prior year<br>Operating margin ${pct(c.operating_margin)} · FCF margin ${pct(c.fcf_margin)}<small>${esc(c.sector)} · fiscal ${c.latest_fy}</small>`;
    a.addEventListener("mousemove", (e) => showTip(e, info));
    a.addEventListener("mouseleave", hideTip);
    a.setAttribute("aria-label", `${c.ticker}, ${niceName(c.name)}: revenue ${money(c.revenue)}, ${signedPct(c.revenue_growth)}`);
  });
}
function drawTable(body, rows) {
  const s = screenState;
  const sorted = rows.slice().sort((x, y) => {
    const a = x[s.sortKey], b = y[s.sortKey];
    if (a == null) return 1;
    if (b == null) return -1;
    return (typeof a === "string" ? a.localeCompare(b) : a - b) * s.dir;
  });
  body.innerHTML = `<div class="screen-wrap"><table class="screen"><thead><tr>${SCREEN_COLS.map(([k, label]) => k === "spark" ? `<th>${label}</th>` : `<th${k === s.sortKey ? ` aria-sort="${s.dir < 0 ? "descending" : "ascending"}"` : ""}><button data-k="${k}">${label}${k === s.sortKey ? (s.dir < 0 ? " ↓" : " ↑") : ""}</button></th>`).join("")}</tr></thead>
    <tbody>${sorted.map((c) => `<tr data-t="${c.ticker}" tabindex="0">${SCREEN_COLS.map(([, , f]) => `<td>${f(c)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  body.querySelectorAll("thead button").forEach((b) => (b.onclick = () => {
    const k = b.dataset.k;
    s.dir = k === s.sortKey ? -s.dir : (k === "name" || k === "ticker" ? 1 : -1);
    s.sortKey = k;
    drawTable(body, rows);
  }));
  body.querySelectorAll("tbody tr").forEach((tr) => {
    const open = () => (location.hash = `#/${tr.dataset.t}`);
    tr.onclick = open;
    tr.onkeydown = (e) => e.key === "Enter" && open();
  });
}

// ---------- ticker tape ----------
function buildTape() {
  const items = index.filter((c) => c.revenue_growth != null).map((c) =>
    `<a href="#/${c.ticker}" tabindex="-1"><b>${c.ticker}</b>${money(c.revenue)}<span class="${c.revenue_growth >= 0 ? "up" : "down"}">${signedPct(c.revenue_growth)}</span></a>`).join("");
  $("#tape").innerHTML = items + items;
}

// ---------- command palette ----------
const ACTIONS = [
  { label: "Market map", hint: "Every company, sized by revenue", go: "#/screener", key: "MAP" },
  { label: "Compare Blackstone and KKR", hint: "Side by side", go: "#/compare/BX/KKR", key: "VS" },
];
function setupPalette() {
  const pal = $("#palette"), input = $("#q"), list = $("#results");
  let hits = [], cur = 0, lastFocus = null;
  $("#mod-k").textContent = isMac ? "⌘K" : "Ctrl K";
  const search = () => {
    const q = input.value.trim().toLowerCase();
    if (!q) {
      const featured = ["BX", "KKR", "APO", "NVDA", "AAPL", "JPM"].map((t) => index.find((c) => c.ticker === t)).filter(Boolean);
      hits = [...ACTIONS.map((a) => ({ action: a })), ...featured.map((c) => ({ c }))];
    } else {
      hits = index.map((c) => {
        const t = c.ticker.toLowerCase(), n = (c.name || "").toLowerCase(), s = c.sector.toLowerCase();
        const score = t === q ? 0 : t.startsWith(q) ? 1 : n.startsWith(q) ? 2 : n.includes(q) ? 3 : s.includes(q) ? 4 : 9;
        return [score, c];
      }).filter(([sc]) => sc < 9).sort((a, b) => a[0] - b[0] || b[1].revenue - a[1].revenue).slice(0, 9).map(([, c]) => ({ c }));
    }
    cur = 0;
    paint();
  };
  const paint = () => {
    list.innerHTML = hits.map((h, i) => h.action
      ? `<li class="action" role="option" id="o${i}" aria-selected="${i === cur}"><span class="t">${h.action.key}</span><span class="n">${esc(h.action.label)}<small>${esc(h.action.hint)}</small></span></li>`
      : `<li role="option" id="o${i}" aria-selected="${i === cur}"><span class="t">${h.c.ticker}</span><span class="n">${esc(niceName(h.c.name))}<small>${esc(h.c.sector)} · ${money(h.c.revenue)}</small></span>${sparkline(h.c.revenue_series, COLORS.amber, 84, 24)}<span class="g ${h.c.revenue_growth >= 0 ? "up" : "down"}">${signedPct(h.c.revenue_growth)}</span></li>`).join("")
      || `<li class="action"><span class="t">–</span><span class="n">No company matches. Try a ticker like BX or a sector like banks.</span></li>`;
    input.setAttribute("aria-activedescendant", hits.length ? `o${cur}` : "");
    list.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest" });
  };
  const open = () => {
    lastFocus = document.activeElement;
    pal.hidden = false;
    input.value = "";
    search();
    input.focus();
  };
  const close = () => { pal.hidden = true; lastFocus?.focus?.(); };
  const pick = (h) => { if (!h) return; close(); location.hash = h.action ? h.action.go : `#/${h.c.ticker}`; };
  input.addEventListener("input", search);
  input.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown") { cur = Math.min(cur + 1, hits.length - 1); paint(); e.preventDefault(); }
    else if (e.key === "ArrowUp") { cur = Math.max(cur - 1, 0); paint(); e.preventDefault(); }
    else if (e.key === "Enter") pick(hits[cur]);
    else if (e.key === "Escape") close();
    else if (e.key === "Tab") e.preventDefault();
  });
  list.addEventListener("click", (e) => { const li = e.target.closest("li[id]"); if (li) pick(hits[+li.id.slice(1)]); });
  list.addEventListener("mousemove", (e) => { const li = e.target.closest("li[id]"); if (li && +li.id.slice(1) !== cur) { cur = +li.id.slice(1); paint(); } });
  pal.addEventListener("mousedown", (e) => { if (e.target === pal) close(); });
  $(".open-palette").addEventListener("click", open);
  addEventListener("keydown", (e) => {
    const typing = /INPUT|SELECT|TEXTAREA/.test(document.activeElement.tagName);
    if ((e.key.toLowerCase() === "k" && (e.metaKey || e.ctrlKey)) || (e.key === "/" && !typing)) { e.preventDefault(); if (pal.hidden) open(); else close(); }
  });
}

// ---------- routing ----------
let resizeTimer = 0;
addEventListener("resize", () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(() => resizeHandler?.(), 140); });

let firstRoute = true;
async function route() {
  hideTip();
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean).map((p) => decodeURIComponent(p).toUpperCase());
  const view = parts[0] === "SCREENER" ? "screener" : parts[0] === "COMPARE" ? "compare" : "company";
  document.querySelectorAll(".views a").forEach((a) => (a.dataset.view === view ? a.setAttribute("aria-current", "page") : a.removeAttribute("aria-current")));
  let paint;
  try {
    if (view === "screener") paint = () => renderScreener();
    else if (view === "compare") {
      const [ca, cb] = await Promise.all([loadCompany(parts[1] || "BX"), loadCompany(parts[2] || "KKR")]);
      paint = () => renderCompare(ca, cb);
    } else {
      const c = await loadCompany(parts[0] || "BX");
      paint = () => renderCompany(c);
    }
  } catch (err) {
    paint = () => { main.innerHTML = `<p class="empty">${esc(err.message)}. Press ${isMac ? "⌘K" : "Ctrl K"} to search, or open the <a href="#/screener">market map</a> to see every company we cover.</p>`; };
  }
  resizeHandler = null;
  let painted = false;
  const swap = () => { if (painted) return; painted = true; paint(); scrollTo({ top: 0 }); };
  if (!firstRoute && document.startViewTransition && !reduceMotion && document.visibilityState === "visible") {
    const vt = document.startViewTransition(swap);
    // If the browser skips the transition (a hidden tab, say), still render the page.
    vt.ready.catch(() => {});
    vt.finished.catch(() => {}).finally(swap);
  } else swap();
  firstRoute = false;
}

await loadIndex();
buildTape();
setupPalette();
addEventListener("hashchange", route);
route();
