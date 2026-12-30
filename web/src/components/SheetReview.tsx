"use client";

import { useEffect, useState } from "react";
import type { AxiosInstance } from "axios";
import { tr } from "@/lib/i18n";

export type Mark = { n: number; letters: string[]; marks: number[]; state: string; multi: boolean; x: number; y: number };
/** What to call a sheet: its owner, the number of the photo for a photocopy, or its code. */
export const sheetLabel = (s: { name: string | null; number: number | null; code: string }) => s.name ?? (s.number ? tr("No. {0}", s.number) : s.code);
export type Sheet = {
  code: string; name: string | null; version: string; state: string; already: boolean; marks: Mark[];
  blank_name: boolean; student_id: string | null; number: number | null; twin: string | null; people: { id: string; name: string }[];
  score_pct: number | null; to_grade: number; session_id: string | null; test_title: string;
};

const PX = 8, W = 42, H = 7.4;  // the straightened photo has 8 px per mm

function usePhoto(http: AxiosInstance, code: string) {
  const [photo, setPhoto] = useState("");
  useEffect(() => {
    let url = "";
    http.get(`/paper/sheets/${code}/photo`, { responseType: "blob" }).then((r) => { url = URL.createObjectURL(r.data); setPhoto(url); }).catch(() => {});
    return () => { if (url) URL.revokeObjectURL(url); };
  }, [http, code]);
  return photo;
}

type Who = { name: string; student_id: string | null };

/** The name as it was written by hand, and who it is: from the group's list, or typed. */
function WhoField({ sheet, photo, who, onChange }: { sheet: Sheet; photo: string; who: Who; onChange: (w: Who) => void }) {
  const NW = 130, NH = 9;
  return (
    <div className="space-y-2">
      <div className="overflow-hidden rounded-lg bg-gray-100" style={{ aspectRatio: `${NW} / ${NH}` }}>
        {photo && (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={photo} alt={tr("The name written on the sheet")} className="block max-w-none"
            style={{ width: `${(180 / NW) * 100}%`, transform: `translate(${(-12 / 180) * 100}%, 0)`, marginTop: `${(-9.5 / NW) * 100}%` }} />
        )}
      </div>
      {sheet.people.length ? (
        <select value={who.student_id ?? ""} onChange={(e) => onChange({ name: "", student_id: e.target.value || null })} aria-label={tr("Whose sheet is it?")} className="input w-full">
          <option value="" disabled={!!sheet.student_id}>{tr("Whose sheet is it?")}</option>
          {sheet.people.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
      ) : <input value={who.name} onChange={(e) => onChange({ name: e.target.value, student_id: null })} placeholder={tr("Person's name")} aria-label={tr("Person's name")} className="input w-full" />}
    </div>
  );
}

/** A graded sheet with a name written by hand: say whose it is. */
export function WhoseSheet({ http, sheet, onDone }: { http: AxiosInstance; sheet: Sheet; onDone: (s: Sheet) => void }) {
  const photo = usePhoto(http, sheet.code);
  const [who, setWho] = useState<Who>({ name: "", student_id: null });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function save(w: Who) {
    setBusy(true); setError("");
    try { onDone((await http.put(`/paper/sheets/${sheet.code}`, { marks: {}, name: w.name || null, student_id: w.student_id })).data); }
    catch (e: any) { const d = e?.response?.data?.detail; setError(typeof d === "string" ? tr(d) : tr("Could not save. Check the connection and try again.")); }
    finally { setBusy(false); }
  }
  return (
    <form className="space-y-2" onSubmit={(e) => { e.preventDefault(); save(who); }}>
      <WhoField sheet={sheet} photo={photo} who={who} onChange={setWho} />
      {error && <p className="text-sm text-red-700">{error}</p>}
      <button disabled={busy || !(who.name.trim() || who.student_id)} className="btn-primary w-full">{busy ? tr("Saving…") : tr("Save the name")}</button>
    </form>
  );
}

/** The doubtful marks of one sheet, each next to its piece of the photo. A person decides. */
export default function SheetReview({ http, sheet, all = false, onDone, onCancel }: {
  http: AxiosInstance; sheet: Sheet; all?: boolean; onDone: (s: Sheet) => void; onCancel?: () => void;
}) {
  const photo = usePhoto(http, sheet.code);
  const [marks, setMarks] = useState<Record<number, number[]>>(() => Object.fromEntries(sheet.marks.filter((m) => all && m.state !== "check").map((m) => [m.n, m.marks])));
  const [who, setWho] = useState<Who>({ name: sheet.name ?? "", student_id: sheet.student_id });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const list = sheet.marks.filter((m) => all || m.state === "check");
  const left = list.filter((m) => !(m.n in marks)).length;

  function press(m: Mark, i: number) {
    const now = marks[m.n] ?? [];
    setMarks({ ...marks, [m.n]: m.multi ? (now.includes(i) ? now.filter((x) => x !== i) : [...now, i]) : [i] });
  }
  async function save() {
    setBusy(true); setError("");
    try { onDone((await http.put(`/paper/sheets/${sheet.code}`, { marks, name: who.name || null, student_id: who.student_id })).data); }
    catch (e: any) { const d = e?.response?.data?.detail; setError(typeof d === "string" ? tr(d) : tr("Could not save. Check the connection and try again.")); }
    finally { setBusy(false); }
  }

  return (
    <div className="space-y-3">
      {!all && <p className="text-sm text-gray-700">{tr("These marks aren't clear. Look at the photo and choose what the person meant.")}</p>}
      {sheet.blank_name && <WhoField sheet={sheet} photo={photo} who={who} onChange={setWho} />}
      <div className={`grid gap-2 ${all ? "sm:grid-cols-2" : ""}`}>
        {list.map((m) => (
          <div key={m.n} className={`rounded-xl border p-2 ${m.n in marks ? "border-gray-200" : "border-amber-400 bg-amber-50"}`}>
            <div className="overflow-hidden rounded-lg bg-gray-100 mb-2 mx-auto" style={{ width: "100%", maxWidth: 336, aspectRatio: `${W} / ${H}` }}>
              {photo && (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={photo} alt={tr("Question {0} in the photo", m.n)} className="block max-w-none"
                  style={{ width: `${(180 / W) * 100}%`, transform: `translate(${(-m.x / 180) * 100}%, 0)`, marginTop: `${(-(m.y - H / 2) / W) * 100}%` }} />
              )}
            </div>
            <div className="flex items-center gap-1.5 justify-center">
              <span className="w-7 text-right text-sm font-bold text-gray-500 mr-1">{m.n}</span>
              {m.letters.map((l, i) => {
                const on = (marks[m.n] ?? []).includes(i);
                return <button key={l} type="button" aria-pressed={on} onClick={() => press(m, i)}
                  className={`w-10 h-10 rounded-full border-2 text-sm font-bold ${on ? "bg-gray-900 border-gray-900 text-white" : "border-gray-300 bg-white text-gray-600"}`}>{l}</button>;
              })}
              <button type="button" aria-pressed={m.n in marks && !marks[m.n].length} onClick={() => setMarks({ ...marks, [m.n]: [] })}
                className={`h-10 px-2.5 rounded-full border-2 text-xs font-semibold ${m.n in marks && !marks[m.n].length ? "bg-gray-900 border-gray-900 text-white" : "border-gray-300 bg-white text-gray-600"}`}>{tr("None")}</button>
            </div>
          </div>
        ))}
      </div>
      {error && <p className="text-sm text-red-700 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
      <div className="flex justify-end gap-2">
        {onCancel && <button onClick={onCancel} className="btn-ghost px-3">{tr("Cancel")}</button>}
        <button onClick={save} disabled={busy || left > 0} className="btn-primary">{busy ? tr("Saving…") : left ? tr("{0} left to choose", left) : tr("Save and grade")}</button>
      </div>
    </div>
  );
}
