"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { api, API_BASE } from "@/lib/api";
import { XIcon } from "@/components/ui";
import { tr } from "@/lib/i18n";

/** What goes at the top of a printed test. `name`: what the name is called; null: "Name"; "": nobody writes one. */
export type Top = { image: string | null; lines: string[]; fields: { label: string; value: string }[]; note: string; name: string | null };

/** The word printed for the name, or "" when the page has no place for it. */
export const nameWord = (top: Top | null | undefined) => top?.name ?? tr("Name");
export const hasHeader = (top: Top | null | undefined) => !!top && (!!top.image || top.lines.some((l) => l.trim()));

/** The picture and the free lines. */
export function PaperHeader({ top }: { top: Top | null | undefined }) {
  if (!top || !hasHeader(top)) return null;
  const [first, ...rest] = top.lines.filter((l) => l.trim());
  return (
    <div className="flex items-center gap-[4mm] mb-[3mm] text-black">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {top.image && <img src={`${API_BASE}/media/${top.image}`} alt="" className="max-h-[17mm] max-w-[45mm] object-contain" />}
      <div className="min-w-0 break-words">
        {first && <p className="font-display text-[13pt] font-bold leading-tight">{first}</p>}
        {rest.map((l, i) => <p key={i} className="text-[9.5pt] leading-snug">{l}</p>)}
      </div>
    </div>
  );
}

/** The fields, two in a row: their value, or a line to write on. `first` takes the whole first row. */
export function PaperFields({ top, first }: { top: Top | null | undefined; first?: ReactNode }) {
  if (!first && !top?.fields.length) return null;
  return (
    <div className="grid grid-cols-2 gap-x-[6mm] gap-y-[2mm] text-[10.5pt] text-black">
      {first && <div className="col-span-2 flex items-end gap-1.5">{first}</div>}
      {top?.fields.map((f, i) => <div key={i} className="flex items-end gap-1.5 min-w-0"><Filled label={f.label} value={f.value} /></div>)}
    </div>
  );
}
export function Filled({ label, value }: { label: string; value: string | null }) {
  return <><span className="shrink-0">{label}:</span>{value?.trim() ? <strong className="min-w-0 break-words">{value}</strong> : <span className="flex-1 border-b border-gray-600 h-[5mm]" />}</>;
}

/** The window where the top of the page is written, with the page beside it. Closing it saves. */
export default function PaperTopEditor({ top, title, className, onChange, onClose }: {
  top: Top; title: string; className: string | null; onChange: (t: Top) => void; onClose: () => void;
}) {
  const file = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const set = (patch: Partial<Top>) => onChange({ ...top, ...patch });
  const setField = (i: number, patch: Partial<Top["fields"][number]>) => set({ fields: top.fields.map((f, k) => (k === i ? { ...f, ...patch } : f)) });
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k);
  }, [onClose]);

  async function picture(f: File) {
    setError("");
    try {
      const data = new FormData(); data.append("file", f);
      set({ image: (await api.post("/media", data, { headers: { "Content-Type": "multipart/form-data" } })).data.id });
    } catch { setError(tr("That picture can't be used. Try a PNG or JPG.")); }
  }

  const nameless = top.name === "";
  const ideas: [string, string][] = [[tr("Date"), ""], [tr("Class"), className ?? ""], [tr("Instructor"), ""], [tr("Room"), ""]];
  const chip = "rounded-full border border-gray-300 px-2.5 py-1 text-xs font-semibold text-gray-700 hover:border-amber-500 hover:text-amber-800";
  const remove = (label: string, act: () => void) => <button type="button" onClick={act} aria-label={tr("Remove {0}", label || tr("this field"))} className="p-1.5 text-gray-400 hover:text-red-600 shrink-0"><XIcon /></button>;

  return (
    <div className="fixed inset-0 z-50 !mt-0 bg-black/40 grid place-items-center p-4" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div role="dialog" aria-modal="true" aria-label={tr("Top of the page")} className="bg-white rounded-2xl shadow-lift w-full max-w-5xl max-h-[92vh] overflow-y-auto p-6">
        <div className="flex justify-between items-start mb-4"><div><h2 className="font-display text-xl font-bold">{tr("Top of the page")}</h2>
          <p className="text-xs text-gray-500">{tr("Everything here is optional. It's remembered for this test, and the next one starts with the same header.")}</p></div>
          <button type="button" onClick={onClose} aria-label={tr("Close")} className="p-1.5 text-gray-400"><XIcon /></button></div>
        <div className="grid lg:grid-cols-2 gap-6">
          <div className="space-y-5">
            <fieldset className="space-y-2">
              <legend className="label">{tr("Header")}</legend>
              {[0, 1, 2].map((i) => (
                <input key={i} value={top.lines[i] ?? ""} maxLength={120} autoFocus={i === 0} aria-label={tr("Line {0}", i + 1)} className={`input w-full ${i ? "" : "font-semibold"}`}
                  placeholder={i === 0 ? tr("A school, a company, an event…") : i === 1 ? tr("Department, address, course…") : ""}
                  onChange={(e) => set({ lines: [0, 1, 2].map((k) => (k === i ? e.target.value : top.lines[k] ?? "")) })} />))}
              <input ref={file} type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" onChange={(e) => { const f = e.target.files?.[0]; if (f) picture(f); e.target.value = ""; }} />
              <div className="flex items-center gap-3"><button type="button" className={chip} onClick={() => file.current?.click()}>{top.image ? tr("Change the picture") : tr("＋ Picture or logo")}</button>
                {top.image && <button type="button" className="text-xs text-gray-500 hover:text-red-600" onClick={() => set({ image: null })}>{tr("Remove the picture")}</button>}</div>
              {error && <p className="text-sm text-red-700">{error}</p>}
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="label">{tr("Fields")}</legend>
              <p className="text-xs text-gray-500">{tr("Leave the right side empty to print a line to write on.")}</p>
              {!nameless && <div className="flex items-center gap-2">
                <input value={top.name ?? tr("Name")} maxLength={30} aria-label={tr("What to call the name")} className="input w-2/5" onChange={(e) => set({ name: e.target.value || " " })} onBlur={() => { if (!top.name?.trim()) set({ name: null }); }} />
                <span className="flex-1 text-xs text-gray-500">{tr("Each person's. It says whose sheet it is.")}</span>{remove(nameWord(top), () => set({ name: "" }))}</div>}
              {top.fields.map((f, i) => (
                <div key={i} className="flex items-center gap-2">
                  <input value={f.label} maxLength={40} aria-label={tr("Name of the field")} placeholder={tr("For example, Team")} className="input w-2/5" onChange={(e) => setField(i, { label: e.target.value })} />
                  <input value={f.value} maxLength={80} aria-label={tr("What to print in {0}", f.label)} placeholder={tr("empty: a line")} className="input flex-1 min-w-0" onChange={(e) => setField(i, { value: e.target.value })} />
                  {remove(f.label, () => set({ fields: top.fields.filter((_, k) => k !== i) }))}
                </div>))}
              <div className="flex flex-wrap gap-2">
                {nameless && <button type="button" className={chip} onClick={() => set({ name: null })}>＋ {tr("Name")}</button>}
                {top.fields.length < 6 && ideas.filter(([l]) => !top.fields.some((f) => f.label === l)).map(([l, v]) => <button key={l} type="button" className={chip} onClick={() => set({ fields: [...top.fields, { label: l, value: v }] })}>＋ {l}</button>)}
                {top.fields.length < 6 && <button type="button" className={chip} onClick={() => set({ fields: [...top.fields, { label: "", value: "" }] })}>＋ {tr("Another")}</button>}
              </div>
              {nameless && <p className="text-xs text-amber-900 bg-amber-50 border border-amber-300 rounded-lg px-3 py-2">{tr("Without a name, the phone doesn't ask whose sheet it is and the results show only a number or the sheet's code. They don't go to a grade book. If you photograph a sheet twice it counts twice. To hide who answered, choose “Photocopy them”: the copies all have the same code.")}</p>}
            </fieldset>

            <div><label className="label" htmlFor="top-note">{tr("Instructions")}</label>
              <textarea id="top-note" value={top.note} maxLength={400} rows={2} className="input w-full" placeholder={tr("60 minutes. No calculators.")} onChange={(e) => set({ note: e.target.value })} /></div>
          </div>

          <div><p className="label">{tr("How it looks")}</p>
            <div data-preview className="rounded-lg border border-gray-300 bg-white p-5 shadow-sm text-black">
              <PaperHeader top={top} />
              <h3 className={`font-display text-[15pt] font-bold leading-tight mb-[2mm] ${hasHeader(top) ? "border-t border-black pt-[2mm]" : ""}`}>{title}</h3>
              <PaperFields top={top} first={!nameless && <Filled label={nameWord(top)} value={null} />} />
              {top.note.trim() && <p className="text-[9.5pt] whitespace-pre-line mt-[2mm]">{top.note}</p>}
              <div className="border-t-2 border-black mt-[3mm] pt-3 space-y-2" aria-hidden>{[70, 45, 55].map((w) => <div key={w} className="h-2 rounded bg-gray-100" style={{ width: `${w}%` }} />)}</div>
            </div>
          </div>
        </div>
        <div className="flex justify-end mt-5"><button type="button" onClick={onClose} className="btn-primary">{tr("Done")}</button></div>
      </div>
    </div>
  );
}
