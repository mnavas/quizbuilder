"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import QRCode from "qrcode";
import { api } from "@/lib/api";
import { LocalhostNote, useBaseUrl } from "@/components/Sharing";
import SheetReview, { sheetLabel, type Sheet } from "@/components/SheetReview";
import { useToast } from "@/components/Toast";
import { XIcon } from "@/components/ui";
import PaperTopEditor, { nameWord, type Top } from "@/components/PaperTop";
import Icon from "@/components/Icon";
import { plural, timeAgo } from "@/lib/questionTypes";
import { tr } from "@/lib/i18n";

type Row = {
  code: string; name: string | null; class_id: string | null; class_name: string | null; version: string; batch_id: string; master: boolean; number: number | null;
  state: string; session_id: string | null; score_pct: number | null; review_status: string | null; scanned_at: string | null; created_at: string;
};

/** A test on paper: print it, photograph the answer sheets, see who is missing. */
export default function PaperTab({ testId, title, beforePrint, written }: { testId: string; title: string; beforePrint: () => Promise<boolean>; written: number }) {
  const toast = useToast();
  const baseUrl = useBaseUrl();
  const [classes, setClasses] = useState<{ id: string; name: string; student_count: number }[]>([]);
  const [classId, setClassId] = useState("");
  const [copies, setCopies] = useState(30);
  const [versions, setVersions] = useState(2);
  const [how, setHow] = useState<"photocopy" | "each" | "letters">("photocopy");
  const [blank, setBlank] = useState(false);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [scan, setScan] = useState<{ url: string; qr: string } | null>(null);
  const [review, setReview] = useState<Sheet | null>(null);

  const [top, setTop] = useState<Top | null>(null);
  const [editing, setEditing] = useState(false);
  useEffect(() => { api.get(`/paper/tests/${testId}/top`).then((r) => setTop(r.data)).catch(() => {}); }, [testId]);

  const load = useCallback(() => api.get(`/paper/tests/${testId}/sheets`).then((r) => setRows(r.data)).catch(() => setRows((x) => x ?? [])), [testId]);
  useEffect(() => {
    load();
    api.get("/classes").then((r) => {
      const usable = r.data.filter((c: any) => c.student_count);
      setClasses(usable); if (usable.length) { setClassId(usable[0].id); setCopies(Math.min(200, usable[0].student_count)); }
    }).catch(() => {});
  }, [load]);
  // While the phone is taking photos, this list fills in by itself
  useEffect(() => { if (!scan) return; const t = setInterval(load, 3000); return () => clearInterval(t); }, [scan, load]);

  const fail = (e: any) => { const d = e?.response?.data?.detail; toast(typeof d === "string" ? d : d?.message ? tr(d.message) : tr("That didn't work. Check the connection and try again."), "error"); };

  const saveTop = async () => { if (top) setTop((await api.put(`/paper/tests/${testId}/top`, { ...top, lines: top.lines.filter((l) => l.trim()) })).data); };
  const nameless = top?.name === "";
  const className = classes.find((c) => c.id === classId)?.name ?? null;

  async function print() {
    setBusy(true);
    const win = window.open("about:blank", "_blank");     // inside the click, or the browser blocks it
    try {
      if (!(await beforePrint())) { win?.close(); return; }
      await saveTop();
      const r = await api.post(`/paper/tests/${testId}/print`, {
        versions, photocopy: how === "photocopy", look_alike: how !== "letters", copies, ...(classId ? { class_id: classId, blank_names: blank && !nameless } : {}),
      });
      const url = `/paper/${r.data.batch_id}`;
      if (win) win.location.href = url; else window.location.href = url;
      load();
    } catch (e) { win?.close(); fail(e); }
    finally { setBusy(false); }
  }
  async function openScan() {
    try {
      const { token } = (await api.post(`/paper/tests/${testId}/pass`)).data;
      const url = `${baseUrl}/scan/${testId}#${token}`;
      setScan({ url, qr: await QRCode.toDataURL(url, { width: 520, margin: 1 }) });
    } catch (e) { fail(e); }
  }
  const openSheet = async (code: string) => { try { setReview((await api.get(`/paper/sheets/${code}`)).data); } catch (e) { fail(e); } };
  const forget = async (s: Sheet) => {
    if (!window.confirm(tr("Remove {0} and its grade?", sheetLabel(s)))) return;
    try { await api.delete(`/paper/sheets/${s.code}`); setReview(null); load(); } catch (e) { fail(e); }
  };
  const dropBatch = async (id: string) => { try { await api.delete(`/paper/batches/${id}`); load(); } catch (e) { fail(e); } };

  const batches = Array.from(new Set((rows ?? []).map((r) => r.batch_id))).map((id) => (rows ?? []).filter((r) => r.batch_id === id));

  return (
    <div className="space-y-4">
      <div className="grid md:grid-cols-2 gap-4">
        <section className="card !p-5 space-y-4">
          <div className="flex items-center gap-3"><span className="tile tile-honey w-10 h-10"><Icon name="book" className="w-5 h-5" /></span>
            <div><h3 className="font-display font-bold text-lg">{tr("1. Print it")}</h3><p className="text-xs text-gray-500">{tr("Question papers and one answer sheet per person.")}</p></div></div>
          <div>
            <label className="label" htmlFor="pclass">{tr("For")}</label>
            <select id="pclass" value={classId} onChange={(e) => { setClassId(e.target.value); const c = classes.find((x) => x.id === e.target.value); if (c) setCopies(Math.min(200, c.student_count)); }} className="input w-full">
              {classes.map((c) => <option key={c.id} value={c.id}>{c.name} ({plural(c.student_count, "person", "people")})</option>)}
              <option value="">{tr("No list: sheets with a blank name")}</option>
            </select>
            {!classes.length && <p className="text-xs text-gray-500 mt-1">{tr("With a list, each sheet has the person's name printed and the grades go to your grade book.")} <Link href="/classes" className="text-amber-700 underline">{tr("Make one")}</Link></p>}
          </div>
          <div>
            <p className="label">{tr("Versions")}</p>
            <div className="flex gap-2">
              {[1, 2, 3, 4, 5].map((v) => <button key={v} type="button" aria-pressed={versions === v} onClick={() => { setVersions(v); if (v === 1 && how === "letters") setHow("each"); }}
                className={`w-11 py-1.5 rounded-lg border-2 text-sm font-semibold ${versions === v ? "border-amber-500 bg-amber-50 text-amber-800" : "border-gray-200 text-gray-600"}`}>{v}</button>)}
            </div>
            <p className="text-xs text-gray-500 mt-1">{versions === 1 ? tr("Everybody gets the same order.") : tr("The same questions with the answers in other places. A letter copied from a neighbour is usually wrong.")}</p>
          </div>
          <div>
            <p className="label">{tr("Copies")}</p>
            <div className="space-y-2">
              {([["photocopy", tr("Photocopy them"), tr("You print one of each version and photocopy it, as many as you want. People write their name. You don't need to know who will come.")],
                ["each", tr("Print one for each person"), tr("Every sheet has its own code, and the person's name if you choose a group.")],
                ["letters", tr("Change the order of the questions too"), tr("Each version has its letter printed. You photocopy the questions and print the answer sheets.")]] as const)
                .filter(([k]) => k !== "letters" || versions > 1).map(([k, title, note]) => (
                <label key={k} className={`flex items-start gap-2 rounded-lg border-2 px-3 py-2 cursor-pointer ${how === k ? "border-amber-500 bg-amber-50" : "border-gray-200"}`}>
                  <input type="radio" name="how" checked={how === k} onChange={() => setHow(k)} className="mt-1" />
                  <span className="text-sm font-semibold text-gray-900">{title}<span className="block text-xs font-normal text-gray-600">{note}</span></span>
                </label>))}
            </div>
          </div>
          {top && <div className="flex items-start gap-3 rounded-lg border-2 border-gray-200 px-3 py-2">
            <div className="flex-1 min-w-0"><p className="text-sm font-semibold text-gray-900">{tr("Top of the page")}</p>
              <p className="text-xs text-gray-600 break-words">{[top.lines.find((l) => l.trim()), nameless ? tr("no name") : nameWord(top), ...top.fields.map((f) => (f.value ? `${f.label}: ${f.value}` : f.label)), top.note.trim() && tr("instructions")].filter(Boolean).join(" · ")}</p>
              {nameless && classId && <p className="text-xs text-amber-800 mt-1">{tr("Without a name, these won't go to the group's grade book.")}</p>}</div>
            <button type="button" onClick={() => setEditing(true)} className="btn-outline !py-1.5 !px-3 text-sm shrink-0">{tr("Change")}</button>
          </div>}
          {classId && !nameless && how !== "photocopy" && <label className="flex items-start gap-2 text-sm text-gray-700"><input type="checkbox" checked={blank} onChange={(e) => setBlank(e.target.checked)} className="mt-1" />
            <span>{tr("Leave the name blank, to hand them out in any order")}<span className="block text-xs text-gray-500">{tr("People write their name. After each photo you choose who it is from the list.")}</span></span></label>}
          {how !== "photocopy" && (!classId || (blank && !nameless)) && <label className="block"><span className="label">{tr("How many")}</span><input type="number" min={1} max={200} value={copies} onChange={(e) => setCopies(Math.max(1, Math.min(200, Number(e.target.value) || 1)))} className="input w-24" /></label>}
          {written > 0 && <p className="text-xs text-gray-500 bg-gray-50 rounded-lg px-3 py-2">{tr("{0} answered in writing: people write on the question paper and you give the points here, in Results.", plural(written, "question"))}</p>}
          <button onClick={print} disabled={busy} className="btn-primary w-full !py-2.5">{busy ? tr("Preparing…") : tr("Prepare the pages")}</button>
        </section>

        <section className="card !p-5 space-y-4">
          <div className="flex items-center gap-3"><span className="tile tile-lagoon w-10 h-10"><Icon name="phone" className="w-5 h-5" /></span>
            <div><h3 className="font-display font-bold text-lg">{tr("2. Grade it with your phone")}</h3><p className="text-xs text-gray-500">{tr("One photo per answer sheet. No app and no internet needed, just the same Wi-Fi.")}</p></div></div>
          {!scan ? (
            <div className="text-center py-6">
              <button onClick={openScan} disabled={!rows?.length || !baseUrl} className="btn-primary !py-2.5">{tr("Connect my phone")}</button>
              {!rows?.length && <p className="text-xs text-gray-400 mt-2">{tr("Print the sheets first.")}</p>}
            </div>
          ) : (
            <div className="text-center space-y-2">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={scan.qr} alt={tr("QR code to open the camera page on your phone")} className="w-48 h-48 mx-auto rounded-lg border border-gray-100" />
              <p className="text-sm text-gray-700">{tr("Point your phone's camera at it.")}</p>
              <p className="text-xs text-gray-500">{tr("It opens only this test, for 12 hours. Don't show it on the projector.")}</p>
              <a href={scan.url} target="_blank" rel="noreferrer" className="text-xs text-amber-700 underline">{tr("Or choose photos on this computer")}</a>
              <LocalhostNote baseUrl={baseUrl} />
            </div>
          )}
        </section>
      </div>

      {batches.map((all) => {
        const b = all.filter((r) => !r.master), copy = all.some((r) => r.master);
        const done = b.filter((r) => r.state === "graded").length, check = b.filter((r) => r.state === "to_check").length;
        return (
          <section key={all[0].batch_id} className="card !p-0 overflow-hidden">
            <div className="flex flex-wrap items-center gap-3 px-5 py-3 border-b border-gray-100">
              <p className="font-semibold text-gray-900">{all[0].class_name ?? (copy ? tr("Photocopies") : tr("Loose sheets"))}</p>
              <p className="text-xs text-gray-500 flex-1">{tr("printed {0}", timeAgo(all[0].created_at))} · {copy ? tr("{0} graded", done) : tr("{0} of {1} graded", done, b.length)}{check > 0 && <span className="text-amber-700 font-semibold"> · {tr("{0} to check", check)}</span>}</p>
              <Link href={`/paper/${all[0].batch_id}`} target="_blank" className="text-xs text-amber-700 hover:underline">{tr("Print again")}</Link>
              {all.every((r) => r.state === "printed") && <button onClick={() => dropBatch(all[0].batch_id)} className="text-xs text-gray-400 hover:text-red-600">{tr("Throw away")}</button>}
            </div>
            {copy && !b.length && <p className="px-5 py-3 text-sm text-gray-500">{tr("Each sheet appears here when you take its photo.")}</p>}
            <div className="grid sm:grid-cols-2 lg:grid-cols-3">
              {b.map((r) => (
                <button key={r.code} onClick={() => r.state !== "printed" && openSheet(r.code)} disabled={r.state === "printed"}
                  className="flex items-center gap-2 px-5 py-2 text-left text-sm border-b border-gray-50 enabled:hover:bg-amber-50/50">
                  <span className={`w-2 h-2 rounded-full shrink-0 ${r.state === "graded" ? "bg-green-500" : r.state === "to_check" ? "bg-amber-500" : "bg-gray-200"}`} />
                  <span className="flex-1 truncate text-gray-800">{r.name ?? <span className={r.number ? "text-gray-500" : "font-mono text-xs"}>{sheetLabel(r)}</span>}</span>
                  <span className={`text-xs tabular-nums ${r.state === "graded" ? "font-semibold text-gray-900" : r.state === "to_check" ? "font-semibold text-amber-700" : "text-gray-300"}`}>
                    {r.state === "to_check" ? tr("check it") : r.state === "printed" ? tr("no photo") : r.score_pct !== null ? `${r.score_pct}%` : r.review_status === "awaiting_review" ? tr("To grade") : "✓"}
                  </span>
                </button>
              ))}
            </div>
          </section>
        );
      })}

      {editing && top && <PaperTopEditor top={top} title={title} className={className} onChange={setTop} onClose={() => { setEditing(false); saveTop().catch(fail); }} />}
      {review && (
        <div className="fixed inset-0 z-50 !mt-0 bg-black/40 grid place-items-center p-4" onClick={() => setReview(null)}>
          <div className="bg-white rounded-2xl shadow-lift w-full max-w-3xl max-h-[90vh] overflow-y-auto p-6" role="dialog" aria-label={sheetLabel(review)} onClick={(e) => e.stopPropagation()}>
            <div className="flex justify-between mb-3"><div><h2 className="font-display text-xl font-bold">{sheetLabel(review)}</h2><p className="text-xs text-gray-500">{tr("Version")} {review.version}{review.score_pct !== null && ` · ${review.score_pct}%`} · {tr("What was read, next to the photo. Change anything that's wrong.")}</p></div>
              <button onClick={() => setReview(null)} aria-label={tr("Close")} className="p-1.5 h-fit text-gray-400"><XIcon /></button></div>
            {review.number && <button onClick={() => forget(review)} className="text-xs text-gray-500 hover:text-red-600 underline mb-3">{tr("Photographed twice? Remove this one")}</button>}
            <SheetReview key={review.code} http={api} sheet={review} all onCancel={() => setReview(null)}
              onDone={(s) => { setReview(null); load(); toast(s.score_pct !== null ? tr("Graded: {0}%", s.score_pct) : tr("Saved")); }} />
          </div>
        </div>
      )}
    </div>
  );
}
