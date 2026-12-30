"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { useToast } from "@/components/Toast";
import { SkeletonCard } from "@/components/ui";
import { Menu, MenuItem, DotsButton, download } from "@/components/Menu";
import Icon from "@/components/Icon";
import { plural } from "@/lib/questionTypes";
import { locale, tr } from "@/lib/i18n";

type Detail = { id: string; name: string; grade_max: number; students: { id: string; name: string }[] };
type Book = {
  tests: { id: string; title: string }[];
  grades: Record<string, Record<string, { session_id: string; score_pct: number | null; source: string }>>;
};

export default function ClassPage() {
  const { id } = useParams() as { id: string };
  const router = useRouter();
  const toast = useToast();
  const [c, setC] = useState<Detail | null>(null);
  const [book, setBook] = useState<Book | null>(null);
  const [names, setNames] = useState("");
  const [adding, setAdding] = useState(false);
  const [missing, setMissing] = useState(false);
  const [editing, setEditing] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const [a, b] = await Promise.all([api.get(`/classes/${id}`), api.get(`/classes/${id}/grades`)]);
      setC(a.data); setBook(b.data);
      if (!a.data.students.length) setAdding(true);
    } catch { setMissing(true); }
  }, [id]);
  useEffect(() => { load(); }, [load]);

  if (missing) return <div className="card max-w-lg text-center py-10"><p className="mb-4">{tr("This group doesn't exist any more.")}</p><Link href="/classes" className="btn-primary">{tr("Back to groups")}</Link></div>;
  if (!c || !book) return <div className="max-w-4xl"><SkeletonCard /></div>;

  const fail = (e: any) => { const d = e?.response?.data?.detail; toast(typeof d === "string" ? d : tr("Could not save. Check the connection and try again."), "error"); };
  const save = async (patch: Partial<Detail>) => {
    const next = { ...c, ...patch };
    if (!next.name.trim() || !(next.grade_max >= 1)) return;
    try { await api.put(`/classes/${id}`, { name: next.name, grade_max: next.grade_max }); setC(next); } catch (e) { fail(e); }
  };
  const addNames = async () => {
    const before = c.students.length;
    try {
      const r = await api.post(`/classes/${id}/students`, { names });
      setC(r.data); setNames(""); setAdding(false);
      toast(tr("Added {0}", plural(r.data.students.length - before, "person", "people")));
    } catch (e) { fail(e); }
  };
  const remove = async (s: { id: string; name: string }) => {
    try {
      await api.delete(`/classes/${id}/students/${s.id}`); await load();
      toast(tr("Removed {0}", s.name), "success", { action: { label: tr("Undo"), run: async () => { await api.post(`/classes/${id}/students/${s.id}/restore`); load(); } } });
    } catch (e) { fail(e); }
  };
  const rename = async (sid: string, name: string) => {
    setEditing(null);
    const old = c.students.find((s) => s.id === sid)?.name;
    if (!name.trim() || name.trim() === old) return;
    try { await api.put(`/classes/${id}/students/${sid}`, { name }); await load(); } catch (e) { fail(e); }
  };
  const removeClass = async () => {
    try {
      await api.delete(`/classes/${id}`); router.push("/classes");
      toast(tr("Deleted “{0}”", c.name), "success", { action: { label: tr("Undo"), run: async () => { await api.post(`/classes/${id}/restore`); router.push(`/classes/${id}`); } } });
    } catch (e) { fail(e); }
  };
  const csv = async () => {
    try { download((await api.get(`/classes/${id}/grades.csv`, { responseType: "blob" })).data, `${c.name.replace(/[\\/:*?"<>|]+/g, "-")}.csv`); } catch (e) { fail(e); }
  };
  const num = (x: number) => x.toLocaleString(locale, { maximumFractionDigits: 2 });
  const grade = (pct: number) => (pct * c.grade_max) / 100;
  const average = (sid: string) => {
    const g = book.tests.map((x) => book.grades[sid]?.[x.id]?.score_pct).filter((x): x is number => x != null);
    return g.length ? grade(g.reduce((a, b) => a + b, 0) / g.length) : null;
  };

  return (
    <div className="max-w-6xl">
      <Link href="/classes" className="text-sm text-gray-500 hover:text-gray-900">← {tr("Groups")}</Link>
      <div className="flex flex-wrap items-center gap-3 mt-1 mb-6">
        <input defaultValue={c.name} key={c.name} onBlur={(e) => e.target.value.trim() !== c.name && save({ name: e.target.value.trim() })} aria-label={tr("Group name")} maxLength={120}
          className="flex-1 min-w-[12rem] bg-transparent page-title rounded-lg px-2 -mx-2 border border-transparent hover:border-gray-200 focus:bg-white focus:outline-none focus:border-gray-300" />
        <label className="text-sm text-gray-600 flex items-center gap-2">{tr("Grades out of")}
          <input type="number" min={1} max={1000} defaultValue={c.grade_max} onBlur={(e) => Number(e.target.value) !== c.grade_max && save({ grade_max: Number(e.target.value) })} className="input w-20 !py-1.5 text-center" /></label>
        <button onClick={() => setAdding(!adding)} className="btn-outline">＋ {tr("Add people")}</button>
        <button onClick={csv} disabled={!book.tests.length} className="btn-outline"><Icon name="download" />{tr("Spreadsheet")}</button>
        <Menu button={() => <DotsButton />}><MenuItem label={tr("Delete the group")} danger onClick={removeClass} /></Menu>
      </div>

      {adding && (
        <div className="card mb-6 space-y-3">
          <label className="label" htmlFor="names">{tr("Paste the names, one per line")}</label>
          <textarea id="names" autoFocus rows={8} value={names} onChange={(e) => setNames(e.target.value)} className="input w-full" placeholder={"Ana Pérez\nLuis Vera\nMaría Zambrano"} />
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-gray-500">{tr("Copy them from a spreadsheet or a document. Numbers in front are ignored, and names already here aren't repeated.")}</p>
            <button onClick={addNames} disabled={!names.trim()} className="btn-primary shrink-0">{tr("Add")}</button>
          </div>
        </div>
      )}

      {c.students.length > 0 && (
        <div className="card !p-0 overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-gray-50 text-xs text-gray-500 text-left align-bottom">
              <tr>
                <th className="px-4 py-2.5 font-medium w-10">#</th><th className="px-2 py-2.5 font-medium">{tr("Person")}</th>
                {book.tests.map((x) => <th key={x.id} className="px-2 py-2.5 font-medium text-center max-w-[9rem]"><Link href={`/tests/${x.id}?tab=results`} className="hover:text-amber-700 line-clamp-2">{x.title}</Link></th>)}
                {book.tests.length > 1 && <th className="px-3 py-2.5 font-semibold text-center text-gray-700">{tr("Average")}</th>}
                <th className="w-8" />
              </tr>
            </thead>
            <tbody>
              {c.students.map((s, i) => {
                const avg = average(s.id);
                return (
                  <tr key={s.id} className="group border-t border-gray-100">
                    <td className="px-4 py-2 text-xs text-gray-400">{i + 1}</td>
                    <td className="px-2 py-2 font-medium text-gray-900 whitespace-nowrap">
                      {editing === s.id
                        ? <input autoFocus defaultValue={s.name} onBlur={(e) => rename(s.id, e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setEditing(null); }} className="input !py-1 w-56" />
                        : <button onClick={() => setEditing(s.id)} title={tr("Correct the name")} className="hover:text-amber-700 text-left">{s.name}</button>}
                    </td>
                    {book.tests.map((x) => {
                      const g = book.grades[s.id]?.[x.id];
                      return (
                        <td key={x.id} className="px-2 py-2 text-center tabular-nums">
                          {!g ? <span className="text-gray-300" title={tr("Not taken")}>·</span>
                            : g.score_pct === null ? <Link href={`/tests/${x.id}?tab=results&grade=1`} className="text-xs font-semibold text-amber-700">{tr("To grade")}</Link>
                            : <span className={g.score_pct < 60 ? "text-red-600 font-semibold" : "text-gray-900 font-semibold"} title={`${g.score_pct}%`}>{num(grade(g.score_pct))}</span>}
                        </td>
                      );
                    })}
                    {book.tests.length > 1 && <td className="px-3 py-2 text-center font-bold tabular-nums">{avg === null ? "" : num(avg)}</td>}
                    <td><button onClick={() => remove(s)} className="px-2 text-gray-300 hover:text-red-600 opacity-0 group-hover:opacity-100 focus:opacity-100" aria-label={tr("Remove {0}", s.name)}>✕</button></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <p className="text-xs text-gray-500 mt-3">
        {book.tests.length ? tr("If somebody took a test more than once, the best grade counts. The average leaves out tests not taken.")
          : c.students.length ? tr("Grades appear here when you print a test for this group or give each person their code.") : ""}
      </p>
    </div>
  );
}
