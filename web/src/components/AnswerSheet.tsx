"use client";

import QRCode from "qrcode";
import { tr } from "@/lib/i18n";

export type Layout = {
  width: number; height: number; marker: number; radius: number;
  qr: { x: number; y: number; size: number };
  markers: [number, number][]; bits: string[][];
  items: { x: number; y: number; bubbles: number[] }[];
};
export type Item = { q: string; n: number; type: string; o: string[] };

/** One answer sheet, drawn in millimetres from the layout the photo reader uses.
 *  `version` is null when people must not know there are versions. */
export default function AnswerSheet({ layout: L, items, code, name, version, title, className, hideCode, nameWord }: {
  layout: Layout; items: Item[]; code: string; name: string | null; version: string | null; title: string; className: string | null; hideCode?: boolean; nameWord?: string;
}) {
  const rows = items.filter((i) => i.o.length);
  const qr = QRCode.create(`QB1:${code}`, { errorCorrectionLevel: "Q" }).modules;
  const cell = L.qr.size / qr.size, dot = L.marker / 6;
  let marks = "";
  L.markers.forEach(([x, y], m) => L.bits[m].forEach((row, r) => Array.from(row).forEach((b, c) => {
    if (b === "0") marks += `M${x + c * dot} ${y + r * dot}h${dot}v${dot}h${-dot}z`;
  })));
  let code2 = "";
  for (let r = 0; r < qr.size; r++) for (let c = 0; c < qr.size; c++)
    if (qr.data[r * qr.size + c]) code2 += `M${L.qr.x + c * cell} ${L.qr.y + r * cell}h${cell}v${cell}h${-cell}z`;
  const cut = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
  const tf = [tr("T"), tr("F")];
  // "" = nobody writes a name. A long word goes under the line (omr.py name_left knows it too)
  const word = nameWord ?? tr("Name"), long = word.length > 7;
  return (
    <svg viewBox={`0 0 ${L.width} ${L.height}`} style={{ width: `${L.width}mm`, height: `${L.height}mm` }} className="block" fontFamily="Inter Variable, system-ui, sans-serif">
      <path d={marks} fill="#000" shapeRendering="crispEdges" />
      <path d={code2} fill="#000" shapeRendering="crispEdges" />
      {!hideCode && <text x={L.qr.x + L.qr.size / 2} y={L.qr.y + L.qr.size + 3.2} fontSize="3" textAnchor="middle" fontFamily="JetBrains Mono, monospace" letterSpacing=".4">{code}</text>}
      <text x="14" y="4.5" fontSize="4.2" fontWeight="700">{cut(title, 46)}</text>
      <text x="14" y="9" fontSize="3" fill="#555">{[className, version && `${tr("Version")} ${version}`].filter(Boolean).join(" · ")}</text>
      {name ? <text x="14" y="15.5" fontSize="5" fontWeight="600">{cut(name, 42)}</text>
        : word && <><text x="14" y={long ? 18.6 : 15.5} fontSize={long ? 2.5 : 3.4}>{word}{long ? "" : ":"}</text><path d={long ? "M14 16h123" : "M27 16h110"} stroke="#777" strokeWidth=".25" /></>}
      <text x="14" y="21.5" fontSize="2.9" fill="#444">{tr("Fill the whole circle with a dark pen or pencil. To change an answer, erase it well.")}</text>
      {rows.map((it, i) => {
        const at = L.items[i];
        return (
          <g key={it.q}>
            <text x={at.x + 6} y={at.y + 1.3} fontSize="3.6" fontWeight="600" textAnchor="end">{it.n}</text>
            {it.o.map((_, j) => (
              <g key={j}>
                <circle cx={at.bubbles[j]} cy={at.y} r={L.radius} fill="none" stroke="#555" strokeWidth=".25" />
                <text x={at.bubbles[j]} y={at.y + 1} fontSize="2.8" fill="#b5b5b5" textAnchor="middle">{it.type === "true_false" ? tf[j] : "ABCDE"[j]}</text>
              </g>
            ))}
          </g>
        );
      })}
      <text x={L.width / 2} y={L.height - 3} fontSize="2.6" fill="#777" textAnchor="middle">{tr("Keep the four black corners clean and inside the photo.")}</text>
    </svg>
  );
}
