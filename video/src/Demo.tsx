import React from "react";
import {
  AbsoluteFill, Easing, Sequence, continueRender, delayRender, interpolate, spring, staticFile,
  useCurrentFrame, useVideoConfig,
} from "remotion";
import data from "./data.json";

// ---------- Ledger tokens (same as the site) ----------
const C = {
  bg: "#FBFBF8", bg2: "#F1F0EA", surface: "#FFFFFF", ink: "#0E0E0C", ink2: "#5E5D56", ink3: "#9C9A91",
  rule: "rgba(14,14,12,0.09)", ruleStrong: "rgba(14,14,12,0.2)", accent: "#D4F53C", neg: "#E03B2B",
  mapNeg: [240, 86, 63], mapMid: [228, 227, 220], mapPos: [203, 239, 46],
};
const DISPLAY = "'Bricolage Grotesque', sans-serif";
const SANS = "'Geist', sans-serif";

const fontHandle = delayRender("Loading fonts");
Promise.all([
  new FontFace("Bricolage Grotesque", `url(${staticFile("bricolage-grotesque-latin.woff2")})`, { weight: "200 800", stretch: "75% 100%" }).load(),
  new FontFace("Geist", `url(${staticFile("geist-latin.woff2")})`, { weight: "100 900" }).load(),
]).then((faces) => { faces.forEach((f) => document.fonts.add(f)); continueRender(fontHandle); });

// ---------- helpers ----------
type Year = { fy: number; revenue: number | null; net_margin: number | null; free_cash_flow: number | null; revenue_growth: number | null };
const BX = data.BX as unknown as { name: string; years: Year[]; latest10k: { accn: string; filed: string; url: string }; signals: { title: string; detail: string }[] };
const INDEX = data.index as { ticker: string; name: string; sector: string; revenue: number; revenue_growth: number | null }[];

const money = (v: number) => {
  const a = Math.abs(v), s = v < 0 ? "−" : "";
  if (a >= 1e12) return `${s}$${(a / 1e12).toFixed(2)}T`;
  if (a >= 1e9) return `${s}$${(a / 1e9).toFixed(a >= 1e11 ? 0 : 1)}B`;
  return `${s}$${(a / 1e6).toFixed(0)}M`;
};
const pct = (v: number) => `${(v * 100).toFixed(1)}%`;
const signed = (v: number | null) => (v == null ? "–" : `${v >= 0 ? "+" : "−"}${Math.abs(v * 100).toFixed(1)}%`);
const clamp = { extrapolateLeft: "clamp", extrapolateRight: "clamp" } as const;
const ease = Easing.bezier(0.2, 0.8, 0.2, 1);

const Paper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <AbsoluteFill style={{ background: `radial-gradient(rgba(14,14,12,0.07) 1.4px, transparent 1.6px) 0 0 / 26px 26px, ${C.bg}`, fontFamily: SANS, color: C.ink }}>
    {children}
  </AbsoluteFill>
);

/** A chartreuse highlighter stroke that sweeps under its text. */
const Highlight: React.FC<{ start: number; children: React.ReactNode; style?: React.CSSProperties }> = ({ start, children, style }) => {
  const f = useCurrentFrame();
  const w = interpolate(f, [start, start + 14], [0, 100], { ...clamp, easing: ease });
  return (
    <span style={{ position: "relative", display: "inline-block", ...style }}>
      <span style={{ position: "absolute", left: "-0.08em", right: "-0.08em", bottom: "0.06em", height: "0.62em", background: C.accent, transformOrigin: "left", transform: `scaleX(${w / 100})`, borderRadius: 4, zIndex: 0 }} />
      <span style={{ position: "relative" }}>{children}</span>
    </span>
  );
};

const Caption: React.FC<{ text: string; start?: number }> = ({ text, start = 8 }) => {
  const f = useCurrentFrame();
  const o = interpolate(f, [start, start + 10], [0, 1], clamp);
  const y = interpolate(f, [start, start + 14], [18, 0], { ...clamp, easing: ease });
  return (
    <div style={{ position: "absolute", right: 96, top: 38, opacity: o, transform: `translateY(${y}px)`, zIndex: 20 }}>
      <div style={{ background: C.ink, color: C.bg, fontFamily: DISPLAY, fontWeight: 700, fontStretch: "88%", letterSpacing: "-0.02em", fontSize: 34, padding: "12px 22px", borderRadius: 10 }}>{text}</div>
    </div>
  );
};

const Brand: React.FC<{ size?: number }> = ({ size = 34 }) => (
  <div style={{ display: "flex", alignItems: "center", gap: size * 0.4, fontFamily: DISPLAY, fontWeight: 700, fontSize: size, letterSpacing: "-0.02em" }}>
    <svg width={size * 1.15} height={size * 1.15} viewBox="0 0 32 32" style={{ background: C.accent, borderRadius: size * 0.22 }}>
      <path d="M7 23V14M13 23V9M19 23V16M25 23V11" stroke={C.ink} strokeWidth={3} strokeLinecap="round" fill="none" />
    </svg>
    Filings Terminal
  </div>
);

// ---------- scene 1: title ----------
const Title: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: f, fps, config: { damping: 18 } });
  const sub = interpolate(f, [30, 44], [0, 1], clamp);
  return (
    <Paper>
      <AbsoluteFill style={{ justifyContent: "center", paddingLeft: 140 }}>
        <div style={{ transform: `translateY(${(1 - s) * 40}px)`, opacity: s }}><Brand size={30} /></div>
        <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontStretch: "86%", letterSpacing: "-0.045em", fontSize: 168, lineHeight: 0.92, marginTop: 36, opacity: s, transform: `translateY(${(1 - s) * 60}px)` }}>
          Ten years of<br /><Highlight start={18}>SEC filings.</Highlight>
        </div>
        <div style={{ marginTop: 44, fontSize: 38, color: C.ink2, opacity: sub, maxWidth: 1200, lineHeight: 1.35 }}>
          102 companies, cleaned into one table. Every number traced to the 10-K it came from.
        </div>
      </AbsoluteFill>
    </Paper>
  );
};

// ---------- scene 2: command palette ----------
const PALETTE_HITS = ["BX", "BLK"].map((t) => INDEX.find((c) => c.ticker === t)!);
const Palette: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const pop = spring({ frame: f - 4, fps, config: { damping: 16 } });
  const query = "black".slice(0, Math.max(0, Math.floor((f - 22) / 5)));
  const showHits = query.length >= 3;
  const pressed = f >= 92;
  const sparkFor = (t: string) => {
    const co = (data as Record<string, any>)[t];
    return co ? co.years.map((y: Year) => y.revenue) : null;
  };
  return (
    <Paper>
      <AbsoluteFill style={{ padding: "46px 96px" }}><Brand size={30} /></AbsoluteFill>
      <AbsoluteFill style={{ background: "rgba(251,251,248,0.55)", backdropFilter: "blur(6px)" }} />
      <AbsoluteFill style={{ alignItems: "center", paddingTop: 210 }}>
        <div style={{ width: 1080, background: C.surface, border: `1.5px solid ${C.ruleStrong}`, borderRadius: 22, boxShadow: "0 40px 100px rgba(0,0,0,0.18)", overflow: "hidden", opacity: pop, transform: `translateY(${(1 - pop) * -24}px) scale(${0.97 + pop * 0.03})` }}>
          <div style={{ display: "flex", alignItems: "center", gap: 22, padding: "34px 40px", borderBottom: `1.5px solid ${C.rule}`, fontFamily: DISPLAY, fontWeight: 700, fontSize: 58, letterSpacing: "-0.02em" }}>
            <svg width="40" height="40" viewBox="0 0 24 24" fill="none" stroke={C.ink2} strokeWidth="2.2"><circle cx="11" cy="11" r="7" /><path d="m20 20-3.5-3.5" /></svg>
            <span>{query}<span style={{ opacity: Math.floor(f / 8) % 2 ? 0 : 1, fontWeight: 300 }}>|</span></span>
            {!query && <span style={{ color: C.ink3, marginLeft: -24 }}>Ticker, company or sector</span>}
          </div>
          <div style={{ padding: 14, minHeight: 230 }}>
            {(showHits ? PALETTE_HITS : []).map((c, i) => {
              const sel = i === 0;
              const o = interpolate(f, [47 + i * 4, 55 + i * 4], [0, 1], clamp);
              const spark = sparkFor(c.ticker);
              return (
                <div key={c.ticker} style={{ display: "grid", gridTemplateColumns: "140px 1fr 190px 150px", alignItems: "center", gap: 24, padding: "22px 26px", borderRadius: 14, background: sel ? (pressed ? C.ink : "rgba(212,245,60,0.45)") : "transparent", color: sel && pressed ? C.bg : C.ink, opacity: o, fontSize: 30 }}>
                  <b style={{ fontFamily: DISPLAY, fontSize: 36 }}>{c.ticker}</b>
                  <span>{c.name.replace(/\s*\/[a-z]{2,3}\/?$/i, "")}<br /><span style={{ fontSize: 22, color: sel && pressed ? C.ink3 : C.ink2 }}>{c.sector} · {money(c.revenue)}</span></span>
                  {spark ? <Spark values={spark} w={190} h={52} color={sel && pressed ? C.accent : C.ink} /> : <span />}
                  <span style={{ textAlign: "right", fontWeight: 650 }}>{signed(c.revenue_growth)}</span>
                </div>
              );
            })}
          </div>
        </div>
      </AbsoluteFill>
      <Caption text="Press ⌘K. Type a name." start={10} />
    </Paper>
  );
};

const Spark: React.FC<{ values: (number | null)[]; w: number; h: number; color: string }> = ({ values, w, h, color }) => {
  const v = values.map((x, i) => [i, x] as const).filter(([, x]) => x != null) as [number, number][];
  const lo = Math.min(...v.map(([, x]) => x)), hi = Math.max(...v.map(([, x]) => x));
  const pts = v.map(([i, x]) => `${(i / (values.length - 1)) * w},${h - 3 - ((x - lo) / (hi - lo || 1)) * (h - 6)}`).join(" ");
  return <svg width={w} height={h}><polyline points={pts} fill="none" stroke={color} strokeWidth={2.4} strokeLinejoin="round" /></svg>;
};

// ---------- scene 3: the company page ----------
const W3 = 1150, H3 = 470, M = { t: 30, b: 44, l: 96, r: 10 };
const Company: React.FC = () => {
  const f = useCurrentFrame();
  const years = BX.years;
  const latest = years[years.length - 1];
  const head = interpolate(f, [0, 16], [0, 1], { ...clamp, easing: ease });
  // metric switch to net margin at frame 205
  const morph = interpolate(f, [205, 240], [0, 1], { ...clamp, easing: ease });
  const revMax = 30e9, nmLo = 0, nmHi = 0.5;
  const yRev = (v: number) => M.t + (1 - v / revMax) * (H3 - M.t - M.b);
  const yNm = (v: number) => M.t + (1 - (v - nmLo) / (nmHi - nmLo)) * (H3 - M.t - M.b);
  const base = H3 - M.b;
  const band = (W3 - M.l - M.r) / years.length;
  const X = (i: number) => M.l + band * (i + 0.5);
  const bw = band * 0.58;
  // crosshair sweep frames 120–195
  const sweep = interpolate(f, [118, 196], [0, years.length - 1], clamp);
  const hoverIdx = f >= 118 && f < 205 ? Math.round(sweep) : -1;
  const kpis = [
    ["Revenue, FY25", money(latest.revenue! * interpolate(f, [10, 40], [0, 1], { ...clamp, easing: ease })), `${signed(latest.revenue_growth)} on prior year`],
    ["Net margin, FY25", pct(latest.net_margin! * interpolate(f, [12, 42], [0, 1], { ...clamp, easing: ease })), "−0.1 pts on prior year"],
    ["Free cash flow, FY25", money(latest.free_cash_flow! * interpolate(f, [14, 44], [0, 1], { ...clamp, easing: ease })), "+33.0% on prior year"],
  ];
  const linePts = years.map((y, i) => [X(i), yNm(y.net_margin ?? 0)] as const);
  const lineLen = interpolate(f, [222, 262], [0, 1], clamp);
  const chip = f >= 200 ? "Net margin" : "Revenue";
  return (
    <Paper>
      <div style={{ position: "absolute", left: 96, top: 46 }}><Brand size={30} /></div>
      <div style={{ position: "absolute", left: 96, top: 128, opacity: head, transform: `translateY(${(1 - head) * 30}px)` }}>
        <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontStretch: "86%", letterSpacing: "-0.045em", fontSize: 132, lineHeight: 0.92 }}>Blackstone Inc.</div>
        <div style={{ display: "flex", gap: 12, marginTop: 20, fontSize: 24, alignItems: "center" }}>
          <span style={{ background: C.accent, borderRadius: 999, padding: "4px 16px", fontWeight: 700 }}>BX</span>
          <span style={{ border: `1.5px solid ${C.ruleStrong}`, borderRadius: 999, padding: "3px 14px" }}>NYSE</span>
          <span style={{ border: `1.5px solid ${C.ruleStrong}`, borderRadius: 999, padding: "3px 14px" }}>Alternative asset managers</span>
        </div>
      </div>
      <div style={{ position: "absolute", left: 96, top: 370, width: 1728, display: "grid", gridTemplateColumns: "repeat(3, 1fr)", borderTop: `1.5px solid ${C.rule}`, borderBottom: `1.5px solid ${C.rule}` }}>
        {kpis.map(([label, v, d], i) => (
          <div key={label} style={{ padding: "20px 0 18px", paddingLeft: i ? 30 : 0, borderLeft: i ? `1.5px solid ${C.rule}` : "none" }}>
            <div style={{ fontSize: 22, color: C.ink2 }}>{label}</div>
            <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 64, letterSpacing: "-0.035em", lineHeight: 1.05 }}>{v}</div>
            <div style={{ fontSize: 21, color: C.ink2 }}>{d}</div>
          </div>
        ))}
      </div>
      <div style={{ position: "absolute", left: 96, top: 560, display: "flex", gap: 4, padding: 5, background: C.bg2, borderRadius: 999, fontSize: 22 }}>
        {["Revenue", "Net income", "Free cash flow", "Payouts vs cash", "Net margin"].map((c) => (
          <span key={c} style={{ padding: "8px 18px", borderRadius: 999, background: c === chip ? C.accent : "transparent", fontWeight: c === chip ? 650 : 400, color: c === chip ? C.ink : C.ink2 }}>{c}</span>
        ))}
      </div>
      <svg style={{ position: "absolute", left: 60, top: 600 }} width={W3} height={H3}>
        <defs><linearGradient id="bar" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor={C.ink} /><stop offset="1" stopColor={C.ink} stopOpacity={0.55} /></linearGradient></defs>
        {(morph < 1 ? [0, 10e9, 20e9, 30e9] : []).map((t) => (
          <g key={t} opacity={1 - morph}><line x1={M.l} x2={W3 - M.r} y1={yRev(t)} y2={yRev(t)} stroke={C.rule} /><text x={M.l - 14} y={yRev(t) + 7} textAnchor="end" fontSize={19} fill={C.ink3}>{money(t)}</text></g>
        ))}
        {(morph > 0 ? [0, 0.1, 0.2, 0.3, 0.4, 0.5] : []).map((t) => (
          <g key={t} opacity={morph}><line x1={M.l} x2={W3 - M.r} y1={yNm(t)} y2={yNm(t)} stroke={C.rule} /><text x={M.l - 14} y={yNm(t) + 7} textAnchor="end" fontSize={19} fill={C.ink3}>{pct(t)}</text></g>
        ))}
        {hoverIdx >= 0 && <rect x={X(hoverIdx) - band / 2 + 4} y={M.t - 10} width={band - 8} height={H3 - M.t - M.b + 10} rx={8} fill="rgba(14,14,12,0.05)" />}
        {years.map((y, i) => {
          const grow = interpolate(f, [16 + i * 4, 42 + i * 4], [0, 1], { ...clamp, easing: ease });
          const top = yRev(y.revenue ?? 0);
          const h = (base - top) * grow;
          // morph: bars collapse into the net margin points
          const targetY = yNm(y.net_margin ?? 0);
          const ry = (base - h) + (targetY - (base - h)) * morph;
          const rh = h * (1 - morph) + 0 * morph;
          return <rect key={y.fy} x={X(i) - bw / 2 + (bw / 2 - 6) * morph} y={ry} width={bw - (bw - 12) * morph} height={Math.max(rh, morph * 12)} rx={3 + 3 * morph} fill="url(#bar)" />;
        })}
        {morph > 0.6 && (
          <>
            <path d={`M${linePts.map(([x, y]) => `${x},${y}`).join(" L")} L${linePts[linePts.length - 1][0]},${base} L${linePts[0][0]},${base} Z`} fill="rgba(212,245,60,0.35)" opacity={lineLen} />
            <polyline points={linePts.map(([x, y]) => `${x},${y}`).join(" ")} fill="none" stroke={C.ink} strokeWidth={4} strokeLinejoin="round" pathLength={1} strokeDasharray={1} strokeDashoffset={1 - lineLen} />
          </>
        )}
        {years.map((y, i) => (
          <text key={y.fy} x={X(i)} y={H3 - 10} textAnchor="middle" fontSize={19} fontWeight={i === hoverIdx ? 700 : 500} fill={i === hoverIdx ? C.ink : C.ink3}>FY{String(y.fy).slice(2)}</text>
        ))}
        {f > 62 && f < 118 && <text x={X(years.length - 1)} y={yRev(latest.revenue!) - 14} textAnchor="middle" fontSize={22} fontWeight={700}>{money(latest.revenue!)}</text>}
      </svg>
      {hoverIdx >= 0 && (() => {
        const y = years[hoverIdx], prev = years[hoverIdx - 1];
        const g = prev?.revenue ? y.revenue! / prev.revenue - 1 : null;
        return (
          <div style={{ position: "absolute", left: 60 + X(hoverIdx) - 130, top: 600, width: 260, background: C.ink, color: C.bg, borderRadius: 12, padding: "14px 18px", fontSize: 19, boxShadow: "0 18px 40px rgba(0,0,0,0.25)" }}>
            <div style={{ color: C.ink3, fontWeight: 600 }}>Fiscal {y.fy}</div>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline" }}><span>Revenue</span><b style={{ fontFamily: DISPLAY, fontSize: 32 }}>{money(y.revenue!)}</b></div>
            {g != null && <div style={{ textAlign: "right", color: g >= 0 ? C.accent : "#FF8A7A" }}>{signed(g)} on FY{String(y.fy - 1).slice(2)}</div>}
            <div style={{ color: C.ink3, fontSize: 16, marginTop: 4 }}>10-K · click to open on sec.gov</div>
          </div>
        );
      })()}
      <div style={{ position: "absolute", left: 1300, top: 600, width: 524 }}>
        <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 40, letterSpacing: "-0.02em", marginBottom: 14 }}>What stands out</div>
        {BX.signals.map((s, i) => {
          const o = interpolate(f, [60 + i * 10, 74 + i * 10], [0, 1], clamp);
          return (
            <div key={s.title} style={{ borderTop: `1.5px solid ${C.rule}`, padding: "18px 0 18px 30px", position: "relative", opacity: o, transform: `translateX(${(1 - o) * 20}px)` }}>
              <span style={{ position: "absolute", left: 0, top: 28, width: 13, height: 13, borderRadius: "50%", background: C.neg }} />
              <div style={{ fontWeight: 650, fontSize: 25 }}>{s.title}</div>
              <div style={{ color: C.ink2, fontSize: 20, lineHeight: 1.4 }}>{s.detail}</div>
            </div>
          );
        })}
      </div>
      <Sequence from={0} durationInFrames={200} layout="none"><Caption text="Ten years from the 10-Ks, in one view." start={24} /></Sequence>
      <Sequence from={200} layout="none"><Caption text="Switch metrics and the chart morphs." start={6} /></Sequence>
    </Paper>
  );
};

// ---------- scene 4: market map ----------
type Rect = { d: any; x: number; y: number; w: number; h: number };
function squarify(items: { value: number }[], x: number, y: number, w: number, h: number): Rect[] {
  const out: Rect[] = [];
  const total = items.reduce((s, d) => s + d.value, 0);
  if (!total) return out;
  const scale = (w * h) / total;
  let rest = items.map((d) => ({ d, a: d.value * scale }));
  const worst = (row: { a: number }[], side: number) => {
    const s = row.reduce((t, r) => t + r.a, 0), mx = Math.max(...row.map((r) => r.a)), mn = Math.min(...row.map((r) => r.a));
    return Math.max((side * side * mx) / (s * s), (s * s) / (side * side * mn));
  };
  while (rest.length) {
    const side = Math.min(w, h);
    const row = [rest[0]];
    let i = 1;
    while (i < rest.length && worst([...row, rest[i]], side) <= worst(row, side)) row.push(rest[i++]);
    const s = row.reduce((t, r) => t + r.a, 0);
    if (w >= h) { const cw = s / h; let cy = y; for (const r of row) { const rh = r.a / cw; out.push({ d: r.d, x, y: cy, w: cw, h: rh }); cy += rh; } x += cw; w -= cw; }
    else { const rh = s / w; let cx = x; for (const r of row) { const rw = r.a / rh; out.push({ d: r.d, x: cx, y, w: rw, h: rh }); cx += rw; } y += rh; h -= rh; }
    rest = rest.slice(row.length);
  }
  return out;
}
const growthColor = (g: number | null) => {
  if (g == null) return C.mapMid;
  const mix = (a: number[], b: number[], t: number) => a.map((v, i) => Math.round(v + (b[i] - v) * t));
  return g >= 0 ? mix(C.mapMid, C.mapPos, Math.min(1, g / 0.25)) : mix(C.mapMid, C.mapNeg, Math.min(1, -g / 0.15));
};
const MAP = (() => {
  const W = 1728, H = 780;
  const bySector = new Map<string, typeof INDEX>();
  for (const c of INDEX) if (c.revenue > 0) { if (!bySector.has(c.sector)) bySector.set(c.sector, []); bySector.get(c.sector)!.push(c); }
  const groups = [...bySector].map(([sector, cs]) => ({ sector, value: cs.reduce((t, c) => t + c.revenue, 0), cs })).sort((a, b) => b.value - a.value);
  const tiles: (Rect & { order: number })[] = [], labels: Rect[] = [];
  let order = 0;
  for (const g of squarify(groups, 0, 0, W, H)) {
    labels.push(g);
    const items = g.d.cs.map((c: any) => ({ c, value: c.revenue })).sort((a: any, b: any) => b.value - a.value);
    for (const t of squarify(items, g.x, g.y + 26, g.w, g.h - 26)) tiles.push({ ...t, order: order++ });
  }
  return { tiles, labels };
})();
const Market: React.FC = () => {
  const f = useCurrentFrame();
  const zoom = interpolate(f, [70, 210], [1, 1.35], { ...clamp, easing: Easing.inOut(Easing.cubic) });
  // push toward the financials corner, where Blackstone sits
  const bx = MAP.tiles.find((t) => t.d.c.ticker === "BX")!;
  const fx = bx.x + bx.w / 2, fy = bx.y + bx.h / 2;
  const head = interpolate(f, [0, 14], [0, 1], { ...clamp, easing: ease });
  return (
    <Paper>
      <div style={{ position: "absolute", left: 96, top: 46 }}><Brand size={30} /></div>
      <div style={{ position: "absolute", left: 96, top: 118, fontFamily: DISPLAY, fontWeight: 800, fontStretch: "86%", letterSpacing: "-0.045em", fontSize: 96, opacity: head * interpolate(f, [70, 100], [1, 0], clamp) }}>The market, by filing</div>
      <div style={{ position: "absolute", left: 96, top: 250, width: 1728, height: 780, overflow: "hidden", borderRadius: 14 }}>
        <div style={{ position: "absolute", inset: 0, transformOrigin: `${fx}px ${fy}px`, transform: `scale(${zoom})` }}>
          {MAP.labels.map((g) => (
            <div key={g.d.sector} style={{ position: "absolute", left: g.x, top: g.y, width: g.w, height: 26, fontSize: 16, fontWeight: 600, color: C.ink2, padding: "3px 8px", overflow: "hidden", whiteSpace: "nowrap", background: C.bg }}>{g.d.sector}</div>
          ))}
          {MAP.tiles.map((t) => {
            const c = t.d.c;
            const k = interpolate(f, [4 + t.order * 0.45, 18 + t.order * 0.45], [0, 1], { ...clamp, easing: ease });
            const rgb = growthColor(c.revenue_growth);
            const fs = Math.max(13, Math.min(46, Math.sqrt(t.w * t.h) / 7));
            const hot = c.ticker === "BX" && f > 150;
            return (
              <div key={c.ticker} style={{ position: "absolute", left: t.x, top: t.y, width: t.w, height: t.h, background: `rgb(${rgb.join(",")})`, border: `2px solid ${C.bg}`, padding: "8px 10px", overflow: "hidden", opacity: k, transform: `scale(${0.9 + 0.1 * k})`, outline: hot ? `4px solid ${C.ink}` : "none", outlineOffset: -4, zIndex: hot ? 2 : 1 }}>
                {t.w > 30 && t.h > 20 && <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: fs, lineHeight: 1 }}>{c.ticker}</div>}
                {t.w > 90 && t.h > 60 && <div style={{ fontSize: Math.max(14, fs * 0.42), fontWeight: 650, marginTop: 4 }}>{signed(c.revenue_growth)}</div>}
              </div>
            );
          })}
        </div>
      </div>
      <Caption text="102 companies. Sized by revenue, colored by growth." start={20} />
    </Paper>
  );
};

// ---------- scene 5: provenance ----------
const Provenance: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const card = spring({ frame: f - 26, fps, config: { damping: 15 } });
  const years = BX.years.slice(-5);
  const rows: [string, (y: Year) => string][] = [["Revenue", (y) => money(y.revenue!)], ["Growth", (y) => signed(y.revenue_growth)], ["Net margin", (y) => pct(y.net_margin!)], ["Free cash flow", (y) => money(y.free_cash_flow!)]];
  return (
    <Paper>
      <div style={{ position: "absolute", left: 96, top: 46 }}><Brand size={30} /></div>
      <div style={{ position: "absolute", left: 96, top: 150, width: 1150, background: C.surface, border: `1.5px solid ${C.rule}`, borderRadius: 14, paddingLeft: 46, backgroundImage: `radial-gradient(circle at 23px 23px, ${C.bg} 7px, ${C.ruleStrong} 7.6px, transparent 8.4px), linear-gradient(90deg, ${C.bg2} 0 46px, transparent 46px)`, backgroundSize: "46px 46px, auto", backgroundRepeat: "repeat-y, no-repeat" }}>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 30 }}>
          <thead><tr><th style={{ textAlign: "left", padding: "18px 22px", color: C.ink2, fontWeight: 600, fontSize: 24 }}>Fiscal year</th>{years.map((y) => <th key={y.fy} style={{ textAlign: "right", padding: "18px 22px", color: C.ink2, fontWeight: 600, fontSize: 24 }}>{y.fy}</th>)}</tr></thead>
          <tbody>
            {rows.map(([label, fmt], r) => (
              <tr key={label} style={{ background: r < 3 ? "rgba(212,245,60,0.2)" : "transparent" }}>
                <th style={{ textAlign: "left", padding: "16px 22px", fontWeight: 500, color: C.ink2 }}>{label}</th>
                {years.map((y, i) => (
                  <td key={y.fy} style={{ textAlign: "right", padding: "16px 22px" }}>
                    {r === 0 && i === years.length - 1 ? <Highlight start={14}><b>{fmt(y)}</b></Highlight> : fmt(y)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div style={{ position: "absolute", left: 640, top: 560, width: 1180, background: C.ink, color: C.bg, borderRadius: 18, padding: "30px 36px", boxShadow: "0 30px 80px rgba(0,0,0,0.3)", opacity: card, transform: `translateY(${(1 - card) * 40}px)` }}>
        <div style={{ color: C.accent, fontWeight: 650, fontSize: 24 }}>Source</div>
        <div style={{ fontFamily: DISPLAY, fontWeight: 700, fontSize: 52, letterSpacing: "-0.02em", margin: "6px 0 10px" }}>Blackstone 10-K, filed {BX.latest10k.filed}</div>
        <div style={{ fontSize: 22, color: C.ink3, wordBreak: "break-all" }}>sec.gov/Archives/edgar/data/1393818/{BX.latest10k.accn.replace(/-/g, "")}</div>
        <div style={{ fontSize: 22, color: C.ink3, marginTop: 10 }}>XBRL tag: Revenues · as last reported</div>
      </div>
      <Caption text="Click any number to open the filing it came from." start={10} />
    </Paper>
  );
};

// ---------- scene 6: end card ----------
const End: React.FC = () => {
  const f = useCurrentFrame();
  const { fps } = useVideoConfig();
  const s = spring({ frame: f, fps, config: { damping: 18 } });
  const sub = interpolate(f, [26, 40], [0, 1], clamp);
  return (
    <AbsoluteFill style={{ background: C.ink, color: C.bg, fontFamily: SANS, justifyContent: "center", paddingLeft: 140 }}>
      <div style={{ opacity: s, transform: `translateY(${(1 - s) * 40}px)`, display: "flex", alignItems: "center", gap: 20, fontFamily: DISPLAY, fontWeight: 700, fontSize: 40 }}>
        <svg width={52} height={52} viewBox="0 0 32 32" style={{ background: C.accent, borderRadius: 11 }}><path d="M7 23V14M13 23V9M19 23V16M25 23V11" stroke={C.ink} strokeWidth={3} strokeLinecap="round" fill="none" /></svg>
        Filings Terminal
      </div>
      <div style={{ fontFamily: DISPLAY, fontWeight: 800, fontStretch: "86%", letterSpacing: "-0.04em", fontSize: 104, marginTop: 40, opacity: s }}>
        <span style={{ color: C.accent }}>ihelfrich.github.io</span>/filings-terminal
      </div>
      <div style={{ fontSize: 34, color: C.ink3, marginTop: 36, opacity: sub }}>Python · SEC XBRL API · plain JavaScript · open source</div>
    </AbsoluteFill>
  );
};

// ---------- timeline: 30 seconds ----------
const Fade: React.FC<{ dur: number; children: React.ReactNode }> = ({ dur, children }) => {
  const f = useCurrentFrame();
  const o = interpolate(f, [0, 8, dur - 8, dur], [0, 1, 1, 0], clamp);
  return <AbsoluteFill style={{ opacity: o }}>{children}</AbsoluteFill>;
};
const SCENES: [number, number, React.FC][] = [
  [0, 80, Title], [80, 125, Palette], [205, 300, Company], [505, 205, Market], [710, 100, Provenance], [810, 90, End],
];
export const Demo: React.FC = () => (
  <AbsoluteFill style={{ background: C.bg }}>
    {SCENES.map(([from, dur, Scene]) => (
      <Sequence key={from} from={from} durationInFrames={dur}>
        <Fade dur={dur}><Scene /></Fade>
      </Sequence>
    ))}
  </AbsoluteFill>
);
