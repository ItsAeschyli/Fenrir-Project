// Birkaç yerde kullanılan küçük parçalar ve simgeler.
import { LOGO, LOGO_W, LOGO_H } from "./logo.js";
import { riskClass } from "../engine/engine.js";

const Svg = ({ size = 16, w = 2, children }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={w} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{children}</svg>
);
export const Icon = {
  logo: () => <svg viewBox={`-8 -8 ${LOGO_W + 16} ${LOGO_H + 16}`} fill="currentColor" stroke="currentColor" strokeWidth="10" strokeLinejoin="round" fillRule="evenodd" aria-hidden="true"><path d={LOGO} /></svg>,
  palette: () => <Svg size={17}>
    {[[13.5, 6.5], [17.5, 10.5], [8.5, 7.5], [6.5, 12.5]].map(([x, y]) => <circle key={x} cx={x} cy={y} r=".5" fill="currentColor" />)}
    <path d="M12 2C6.5 2 2 6.5 2 12s4.5 10 10 10c.926 0 1.648-.746 1.648-1.688 0-.437-.18-.835-.437-1.125-.29-.289-.438-.652-.438-1.125a1.64 1.64 0 0 1 1.668-1.668h1.996c3.051 0 5.555-2.503 5.555-5.554C21.965 6.012 17.461 2 12 2z" />
  </Svg>,
  refresh: () => <Svg size={15} w={2.2}><path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" /><path d="M3 3v5h5" /><path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" /><path d="M16 16h5v5" /></Svg>,
  map: () => <Svg><polygon points="3 6 9 3 15 6 21 3 21 18 15 21 9 18 3 21" /><line x1="9" y1="3" x2="9" y2="18" /><line x1="15" y1="6" x2="15" y2="21" /></Svg>,
  user: () => <Svg><path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2" /><circle cx="12" cy="7" r="4" /></Svg>,
  bars: () => <Svg><path d="M18 20V10M12 20V4M6 20v-6" /></Svg>,
  check: () => <Svg><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.7 2.7L16 9.5" /></Svg>,
  sliders: () => <Svg><path d="M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6" /></Svg>,
  menu: () => <Svg size={19} w={2.2}><path d="M3 6h18M3 12h18M3 18h18" /></Svg>,
  search: () => <Svg size={17} w={2.2}><circle cx="11" cy="11" r="8" /><path d="m21 21-4.35-4.35" /></Svg>,
  gps: () => <Svg size={14} w={2.2}><circle cx="12" cy="12" r="3" /><path d="M12 2v4m0 12v4M2 12h4m12 0h4" /></Svg>,
  home: () => <Svg size={18}><path d="m3 10.5 9-7.5 9 7.5" /><path d="M5 9v11h5v-6h4v6h5V9" /></Svg>,
  bell: () => <Svg size={15} w={2.2}><path d="M6 8a6 6 0 0 1 12 0c0 7 3 8 3 8H3s3-1 3-8" /><path d="M10.3 21a2 2 0 0 0 3.4 0" /></Svg>,
  clock: () => <Svg size={15} w={2.2}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Svg>,
  list: () => <Svg><path d="M4 5h16v6H4zM4 15h10M4 19h7" /></Svg>,
  target: () => <Svg size={15} w={2.2}><circle cx="12" cy="12" r="7" /><circle cx="12" cy="12" r="2" fill="currentColor" /><path d="M12 2v3m0 14v3M2 12h3m14 0h3" /></Svg>
};

export const Btn = ({ size = "sm", primary, className = "", ...p }) => <button type="button" className={`btn ${size}${primary ? " primary" : ""} ${className}`.trim()} {...p} />;
export const LinkBtn = p => <button type="button" className="link-btn" {...p} />;
export const Card = ({ title, side, className = "", children, ...p }) => (
  <div className={`card-sec ${className}`.trim()} {...p}>
    {title && <div className="sec-lbl"><span>{title}</span>{side}</div>}
    {children}
  </div>
);
export const Hint = p => <p className="hint" {...p} />;
export function Pill({ r, children, style }) {
  const c = riskClass(r);
  return <span className="pill" style={{ background: c.c, color: c.txt, ...style }}>{children}</span>;
}
export const Seg = ({ value, options, onChange, label }) => (
  <div className="seg" role="group" aria-label={label}>
    {options.map(([k, n]) => <button type="button" key={k} aria-pressed={value === k} onClick={() => onChange(k)}>{n}</button>)}
  </div>
);
export const Range = ({ label, value, min, max, show = value, onChange, labelWidth = 118 }) => (
  <div className="row">
    <span style={{ width: labelWidth, fontSize: 12.5 }}>{label}</span>
    <input type="range" min={min} max={max} value={value} aria-label={label} onChange={e => onChange(+e.target.value)} />
    <span className="mono" style={{ width: 38, textAlign: "right" }}>{show}</span>
  </div>
);
export function download(name, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(new Blob(["\uFEFF" + text], { type: "text/csv;charset=utf-8" }));
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
