// Alt paneldeki küçük SVG grafikler.
import { L, fmt1 } from "../core/i18n.js";
import { ALARM } from "../core/evaluate.js";

const W = 280, H = 72;
const line = pts => pts.map(([x, y], i) => `${i ? "L" : "M"}${x.toFixed(1)},${y.toFixed(1)}`).join("");
const Txt = ({ x, anchor, size = 9, children }) => <text x={x} y={H - 2} fontSize={size} fill="var(--muted)" textAnchor={anchor}>{children}</text>;
const Frame = ({ label, children }) => <svg className="spark-svg" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label}>{children}</svg>;

// Yağış çubukları ve sel indeksi
export function FloodChart({ flood }) {
  if (!flood || !flood.ser.length) return <p className="hint">{L("48 saatlik yağış verisi yok.", "No 48-hour rain data.")}</p>;
  const s = flood.ser, bw = W / s.length, mx = Math.max(10, ...s.map(x => x.p));
  const yP = v => H - 14 - (v / mx) * (H - 22), yF = v => H - 14 - (v / 100) * (H - 22);
  return (
    <Frame label={L("48 saatlik yağış ve sel indeksi", "48-hour rain and flood index")}>
      {s.map((x, i) => <rect key={i} x={i * bw + 0.5} y={yP(x.p)} width={Math.max(1.2, bw - 1)} height={H - 14 - yP(x.p)} rx="1" fill={x.p >= 10 ? "#6d28d9" : x.p >= 2 ? "#2563eb" : "#93c5fd"} />)}
      <line x1="0" x2={W} y1={yF(ALARM)} y2={yF(ALARM)} stroke="var(--warn)" strokeDasharray="3 3" strokeWidth="1" />
      <path d={line(s.map((x, i) => [i * bw + bw / 2, yF(x.fi)]))} fill="none" stroke="var(--err)" strokeWidth="1.8" />
      <Txt x={2}>{L("Şimdi", "Now")}</Txt><Txt x={W / 2} anchor="middle">+24 {L("sa", "h")}</Txt><Txt x={W - 2} anchor="end">+{s.length - 1} {L("sa · en çok", "h · peak")} {fmt1(flood.pk.p)} mm</Txt>
    </Frame>
  );
}

// Saatlik sıcaklık veya hamle; "base" kesikli eşik çizgisidir
export function LineChart({ values, unit, label, pick, line: base }) {
  const v = values.filter(x => x != null);
  if (v.length < 2) return null;
  const mn = Math.min(...v, base), mx = Math.max(...v, base), top = pick === "min" ? Math.min(...v) : Math.max(...v);
  const x = i => (i / (v.length - 1)) * W, y = t => H - 16 - ((t - mn) / (mx - mn || 1)) * (H - 24);
  return (
    <Frame label={label}>
      <line x1="0" x2={W} y1={y(base)} y2={y(base)} stroke="var(--muted)" strokeDasharray="3 3" />
      <path d={line(v.map((t, i) => [x(i), y(t)]))} fill="none" stroke="var(--accent)" strokeWidth="2" />
      <circle cx={x(v.indexOf(top))} cy={y(top)} r="3.2" fill="var(--err)" />
      <Txt x={2} size={10}>{L("Şimdi", "Now")}</Txt><Txt x={W / 2} size={10} anchor="middle">{label}: {fmt1(top)}{unit}</Txt><Txt x={W - 2} size={10} anchor="end">+{v.length - 1} {L("sa", "h")}</Txt>
    </Frame>
  );
}
