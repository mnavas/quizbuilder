"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useParams } from "next/navigation";
import axios from "axios";
import { API_BASE, authToken } from "@/lib/api";
import SheetReview, { WhoseSheet, sheetLabel, type Sheet } from "@/components/SheetReview";
import { Wordmark } from "@/components/Icon";
import { plural } from "@/lib/questionTypes";
import { tr } from "@/lib/i18n";

/*
 * The instructor's phone: one photo per answer sheet, the grade a moment later.
 * Opened from the QR on the test's Paper tab. The pass travels after the # so it
 * never reaches a server log, and it only opens this test.
 */

type Shot = { id: number; file: Blob; state: "waiting" | "reading" | "done" | "error"; sheet?: Sheet; error?: string; code?: string };

/** Phones take 12-megapixel photos; a third of that reads as well and travels faster. */
async function shrink(file: File): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
    const k = Math.min(1, 2600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * k); c.height = Math.round(bmp.height * k);
    c.getContext("2d")!.drawImage(bmp, 0, 0, c.width, c.height);
    return await new Promise((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error("no image"))), "image/jpeg", 0.88));
  } catch { return file; }
}

export default function ScanPage() {
  const { testId } = useParams() as { testId: string };
  const [token] = useState(() => {
    const key = `qb_scan_${testId}`, fresh = window.location.hash.slice(1);
    if (fresh) { sessionStorage.setItem(key, fresh); window.history.replaceState(null, "", window.location.pathname); }
    return fresh || sessionStorage.getItem(key) || authToken();
  });
  const http = useMemo(() => axios.create({ baseURL: API_BASE, headers: { Authorization: `Bearer ${token}` } }), [token]);
  const [shots, setShots] = useState<Shot[]>([]);
  const [count, setCount] = useState<{ done: number; all: number; copies: boolean } | null>(null);
  const [denied, setDenied] = useState(!token);
  const [open, setOpen] = useState<number | null>(null);
  const nextId = useRef(1);
  const working = useRef(false);

  const refresh = useMemo(() => () => http.get(`/paper/tests/${testId}/sheets`)
    .then((r) => {
      const own = r.data.filter((x: any) => !x.master);
      // Nobody knows how many photocopies there are: then there is no "of 30"
      setCount({ done: own.filter((x: any) => x.state === "graded").length, all: own.length, copies: r.data.some((x: any) => x.master) });
    })
    .catch((e) => { if ([401, 403].includes(e?.response?.status)) setDenied(true); }), [http, testId]);
  useEffect(() => { if (token) refresh(); }, [token, refresh]);

  const change = (id: number, patch: Partial<Shot>) => setShots((l) => l.map((s) => (s.id === id ? { ...s, ...patch } : s)));

  async function send(shot: Shot, extra: Record<string, string> = {}) {
    change(shot.id, { state: "reading", error: undefined });
    const form = new FormData();
    form.append("file", shot.file, "sheet.jpg");
    Object.entries(extra).forEach(([k, v]) => form.append(k, v));
    try {
      const sheet: Sheet = (await http.post("/paper/scan", form, { timeout: 60000 })).data;
      change(shot.id, { state: "done", sheet });
      if (sheet.state === "to_check") setOpen((o) => o ?? shot.id);
      else navigator.vibrate?.(60);
      refresh();
    } catch (e: any) {
      const d = e?.response?.data?.detail;
      if (e?.response?.status === 401) setDenied(true);
      change(shot.id, { state: "error", code: d?.code, error: d?.message ? tr(d.message) : tr("The photo didn't get there. Check the Wi-Fi and try again.") });
    }
  }

  async function forget(shot: Shot) {
    try { await http.delete(`/paper/sheets/${shot.sheet!.code}`); setShots((l) => l.filter((x) => x.id !== shot.id)); refresh(); }
    catch { change(shot.id, { state: "error", code: "removing", error: tr("Could not save. Check the connection and try again.") }); }
  }

  // One at a time, in order
  useEffect(() => {
    const next = [...shots].reverse().find((s) => s.state === "waiting");   // the list shows the newest first
    if (!next || working.current) return;
    working.current = true;
    send(next).finally(() => { working.current = false; setShots((l) => [...l]); });
  });

  async function add(files: FileList | null) {
    for (const f of Array.from(files ?? [])) {
      const file = await shrink(f);
      setShots((l) => [{ id: nextId.current++, file, state: "waiting" }, ...l]);
    }
  }

  if (denied) return (
    <main className="min-h-screen grid place-items-center p-6 text-center">
      <div className="card max-w-sm py-8"><p className="font-semibold mb-1">{tr("This page needs a new pass")}</p>
        <p className="text-sm text-gray-600">{tr("On your computer, open the test, go to On paper, press Connect my phone and point the camera at the new code.")}</p></div>
    </main>
  );

  return (
    <main className="min-h-screen max-w-lg mx-auto px-4 pb-10">
      <header className="flex items-center justify-between py-4"><Wordmark className="text-lg" />
        {count && <span className="text-sm text-gray-600" aria-live="polite"><strong className="text-gray-900">{count.done}</strong> {count.copies ? tr("graded so far") : tr("of {0} graded", count.all)}</span>}
      </header>

      <label className="btn-primary w-full !py-6 !text-xl cursor-pointer">
        📷 {tr("Take a photo")}
        <input type="file" accept="image/*" capture="environment" className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      </label>
      <label className="btn-outline w-full justify-center !py-3 mt-2 cursor-pointer">
        {tr("Choose photos already taken")}
        <input type="file" accept="image/*" multiple className="sr-only" onChange={(e) => { add(e.target.files); e.target.value = ""; }} />
      </label>
      {!shots.length && (
        <ul className="mt-6 text-sm text-gray-600 space-y-2 list-disc pl-5">
          <li>{tr("Put one answer sheet on a flat, well-lit surface.")}</li>
          <li>{tr("Get its four black corners in the photo, from above.")}</li>
          <li>{tr("The grade appears here. If a mark isn't clear, you decide.")}</li>
        </ul>
      )}

      <div className="mt-5 space-y-2">
        {shots.map((s) => (
          <div key={s.id} className={`card !px-4 ${s.state === "error" ? "!border-red-300" : s.sheet?.state === "to_check" ? "!border-amber-400" : ""}`}>
            {s.state === "waiting" || s.state === "reading" ? <p className="text-sm text-gray-500">{s.state === "reading" ? tr("Reading…") : tr("Waiting its turn…")}</p>
              : s.state === "error" ? (
                <div className="space-y-2">
                  <p className="text-sm text-red-700">{s.error}</p>
                  {s.code === "no_code" && (
                    <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); const v = String(new FormData(e.currentTarget).get("c") ?? "").trim(); if (v) send(s, { code: v }); }}>
                      <input name="c" autoCapitalize="characters" autoComplete="off" maxLength={7} placeholder={tr("7 letters")} aria-label={tr("The sheet's code")} className="input flex-1 font-mono uppercase tracking-widest" /><button className="btn-primary">{tr("Send")}</button>
                    </form>
                  )}
                  <div className="flex gap-3 text-sm">{!s.code && <button onClick={() => send(s)} className="font-semibold text-amber-700">{tr("Try again")}</button>}
                    <button onClick={() => setShots((l) => l.filter((x) => x.id !== s.id))} className="text-gray-500">{tr("Remove")}</button></div>
                </div>
              ) : s.sheet && (
                <>
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0"><p className="font-semibold text-gray-900 truncate">{sheetLabel(s.sheet)}</p>
                      <p className="text-xs text-gray-500">{s.sheet.already ? tr("Already graded: nothing was changed")
                        : s.sheet.state === "to_check" ? tr("{0} to check", plural(s.sheet.marks.filter((m) => m.state === "check").length, "mark"))
                        : [s.sheet.to_grade ? tr("{0} for you to grade", plural(s.sheet.to_grade, "written answer")) : "", (() => { const n = s.sheet.marks.filter((m) => m.state === "blank").length; return n ? tr("{0} left blank", n) : ""; })()].filter(Boolean).join(" · ")}</p></div>
                    {s.sheet.state === "graded" ? <span className="font-display text-3xl font-extrabold tabular-nums">{s.sheet.score_pct !== null ? `${s.sheet.score_pct}%` : s.sheet.to_grade ? "✎" : "✓"}</span>
                      : open !== s.id && <button onClick={() => setOpen(s.id)} className="btn-primary">{tr("Check")}</button>}
                  </div>
                  {s.sheet.already && !s.sheet.number && <button onClick={() => send(s, { again: "true" })} className="text-xs text-amber-700 font-semibold mt-1">{tr("Use this photo instead")}</button>}
                  {s.sheet.twin && (
                    <div className="mt-3 rounded-lg bg-amber-50 border border-amber-300 px-3 py-2 text-sm text-amber-900">
                      <p>{tr("The answers and the name look like those of {0}. Is it the same sheet, photographed twice?", s.sheet.twin.startsWith("#") ? tr("No. {0}", s.sheet.twin.slice(1)) : s.sheet.twin)}</p>
                      <div className="flex gap-4 mt-1.5 font-semibold"><button onClick={() => forget(s)} className="text-red-700">{tr("Yes, remove this photo")}</button>
                        <button onClick={() => change(s.id, { sheet: { ...s.sheet!, twin: null } })}>{tr("No, it's another person")}</button></div>
                    </div>
                  )}
                  {s.sheet.state === "graded" && s.sheet.blank_name && !s.sheet.name && <div className="mt-3 border-t border-gray-100 pt-3"><WhoseSheet http={http} sheet={s.sheet} onDone={(sheet) => {
                    // Whoever has just been named can't be the owner of the other sheets on the screen
                    setShots((l) => l.map((x) => x.id === s.id ? { ...x, sheet } : x.sheet && sheet.student_id ? { ...x, sheet: { ...x.sheet, people: x.sheet.people.filter((p) => p.id !== sheet.student_id) } } : x));
                  }} /></div>}
                  {open === s.id && s.sheet.state === "to_check" && <div className="mt-3 border-t border-gray-100 pt-3"><SheetReview http={http} sheet={s.sheet} onDone={(sheet) => { change(s.id, { sheet }); setOpen(null); refresh(); }} /></div>}
                </>
              )}
          </div>
        ))}
      </div>
    </main>
  );
}
