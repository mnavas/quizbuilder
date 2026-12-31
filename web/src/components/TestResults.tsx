"use client";

import { copyText } from "@/lib/copy";
import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "@/lib/api";
import RichTextViewer, { tiptapToText } from "@/components/RichTextViewer";
import { useToast } from "@/components/Toast";
import { SkeletonRow, XIcon } from "@/components/ui";
import { DotsButton, Menu, MenuItem } from "@/components/Menu";
import { isTyping } from "@/components/Shortcuts";
import { isGraded, plural, timeAgo, typeInfo } from "@/lib/questionTypes";
import { locale, tr } from "@/lib/i18n";

/*
 * One test's results: summary cards, students (with grading in a side panel)
 * and per-question stats. Lives in the test's Results tab.
 */

type Attempt = {
  id: string; test_id: string; taker_email: string | null; status: string; review_status: string;
  score_pct: number | null; passed: boolean | null; started_at: string; submitted_at: string | null;
  source: string; can_continue?: boolean;
};
type AnswerDetail = {
  question_id: string; question_type: string; prompt_json: any; options_json: any; correct_answer: any;
  value: any; auto_score: number | null; manual_score: number | null; needs_review: boolean;
  points: number; reviewer_comment: string | null; reviewed_at: string | null;
};
type Area = { area: string; total: number; min: number; max: number; answered: number; questions: number; average: number | null };
type Detail = Attempt & { test_title: string; answers: AnswerDetail[]; areas: Area[]; skills: Skill[] };
/** One skill of a test with right answers: its tag or its section. */
type Skill = { skill: string; earned: number; points: number; pct: number | null };
type SkillMean = { skill: string; pct: number; people: number; questions: number };
type Scales = {
  people: number;
  areas: { area: string; mean: number; min: number; max: number; people: number; by_question: boolean }[];
  questions: { question_id: string; prompt_json: any; area: string; mean: number | null; options: { text: any; value: number | null; count: number }[] }[];
  comments: { question_id: string; prompt_json: any; texts: string[] }[];
};
type QStat = {
  question_id: string; order: number; question_type: string; prompt_json: any;
  answered: number; correct: number; needs_review: number; correct_pct: number | null;
};

const LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
const who = (a: { taker_email: string | null }) => a.taker_email || tr("Anonymous");

function StatusBadge({ a }: { a: Attempt }) {
  if (a.status === "void") return <span className="text-[11px] font-semibold text-gray-400 bg-gray-100 px-2 py-0.5 rounded-full">{tr("Set aside")}</span>;
  if (a.status === "active") return <span className="text-[11px] font-semibold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-full">{tr("Taking it now")}</span>;
  if (a.status === "expired") return <span className="text-[11px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">{tr("Ran out of time")}</span>;
  if (a.review_status === "awaiting_review") return <span className="text-[11px] font-semibold text-amber-800 bg-amber-100 px-2 py-0.5 rounded-full">{tr("✎ To grade")}</span>;
  if (a.review_status === "reviewed") return <span className="text-[11px] font-semibold text-green-700 bg-green-50 px-2 py-0.5 rounded-full">{tr("Graded")}</span>;
  return <span className="text-[11px] font-semibold text-gray-500 bg-gray-100 px-2 py-0.5 rounded-full">{tr("Submitted")}</span>;
}

function Score({ a }: { a: Attempt }) {
  if (a.score_pct === null) return <span className="text-gray-300">—</span>;
  return (
    <span className="inline-flex items-center gap-2">
      <span className="w-16 h-1.5 rounded-full bg-gray-100 overflow-hidden">
        <span className={`block h-full ${a.passed === false ? "bg-red-400" : "bg-amber-500"}`} style={{ width: `${a.score_pct}%` }} />
      </span>
      <span className="font-semibold text-gray-900 tabular-nums w-10">{a.score_pct}%</span>
      {a.passed !== null && <span className={`text-[11px] font-semibold ${a.passed ? "text-green-700" : "text-red-600"}`}>{a.passed ? tr("pass") : tr("fail")}</span>}
    </span>
  );
}

function answerText(a: AnswerDetail) {
  const v = a.value;
  if (!v) return null;
  if (typeof v.text === "string") return v.text;
  const sel = Array.isArray(v.selected) ? v.selected : v.selected != null ? [v.selected] : [];
  if (a.question_type === "true_false") return sel[0] === "true" ? tr("True") : sel[0] === "false" ? tr("False") : String(sel[0] ?? "");
  if (Array.isArray(a.options_json)) {
    return sel.map((id: string) => {
      const i = a.options_json.findIndex((o: any) => String(o.id) === String(id));
      return i >= 0 ? `${LETTERS[i]}. ${tiptapToText(a.options_json[i].content_json)}` : String(id);
    }).join(", ");
  }
  return sel.join(", ");
}

// ── Opinions and scales: no right answer, no grade ─────────────────────────────

const areaName = (a: string) => a || tr("Total");
/** How far along its range a total is, 0–100. */
const along = (v: number, min: number, max: number) => (max > min ? Math.max(0, Math.min(100, ((v - min) / (max - min)) * 100)) : 0);
const num = (v: number) => v.toLocaleString(locale, { maximumFractionDigits: 1 });

function AreaBar({ name, value, min, max, note, outOf }: { name: string; value: number | null; min: number; max: number; note?: string; outOf?: boolean }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-semibold text-gray-900">{name}</span>
        <span className="text-gray-500 text-xs">{value === null ? "—" : <><strong className="text-base text-gray-900 tabular-nums">{num(value)}</strong>{" "}{outOf && min === 1 ? tr("out of {0}", max) : tr("on a range of {0} to {1}", min, max)}</>}</span>
      </div>
      <div className="h-2 rounded-full bg-gray-100 overflow-hidden mt-1"><span className="block h-full rounded-full bg-amber-500" style={{ width: `${value === null ? 0 : along(value, min, max)}%` }} /></div>
      {note && <p className="text-[11px] text-gray-500 mt-1">{note}</p>}
    </div>
  );
}

function SkillBar({ name, pct, detail }: { name: string; pct: number | null; detail: string }) {
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-sm">
        <span className="font-semibold text-gray-900 min-w-0 break-words">{name}</span>
        <span className="text-gray-500 text-xs shrink-0"><strong className="text-base text-gray-900 tabular-nums">{pct === null ? "—" : `${pct}%`}</strong>{" "}{detail}</span>
      </div>
      <div className="h-2 rounded-full bg-gray-100 overflow-hidden mt-1"><span className="block h-full rounded-full bg-amber-500" style={{ width: `${pct ?? 0}%` }} /></div>
    </div>
  );
}

function OpinionRow({ a, n }: { a: AnswerDetail; n: number }) {
  return (
    <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-2">
      <div className="flex items-start justify-between gap-3 text-xs text-gray-400 font-semibold">
        <span>{tr("Question {0} · {1}", n, a.correct_answer?.area || typeInfo(a.question_type).label)}</span>
        {a.auto_score !== null && <span className="text-gray-700 tabular-nums text-sm">{a.auto_score}</span>}
      </div>
      <RichTextViewer content={a.prompt_json} className="text-sm text-gray-900" />
      <p className="bg-gray-50 rounded-lg px-3 py-2 text-sm text-gray-800">{answerText(a) || <em className="text-gray-400">{tr("No answer")}</em>}</p>
    </div>
  );
}

function OpinionsTab({ s }: { s: Scales }) {
  return (
    <div className="space-y-5">
      {s.areas.length > 0 && (
        <div className="card space-y-4">
          <h3 className="text-sm font-bold text-gray-900">{s.areas.every((a) => a.by_question) ? tr("Average of each area") : tr("Average of each total")}</h3>
          {s.areas.map((a) => <AreaBar key={a.area} name={areaName(a.area)} value={a.mean} min={a.min} max={a.max} outOf={a.by_question}
            note={a.people < s.people ? tr(a.by_question ? "From the {0} who answered" : "From the {0} who answered all of it", plural(a.people, "person", "people")) : undefined} />)}
        </div>
      )}
      <div className="space-y-2">
        {s.questions.map((q, i) => {
          const all = q.options.reduce((n, o) => n + o.count, 0);
          return (
            <div key={q.question_id} className="card py-4">
              <div className="flex items-start justify-between gap-4 mb-3">
                <p className="text-sm font-medium text-gray-900"><span className="text-gray-400 mr-2">{i + 1}</span>{tiptapToText(q.prompt_json)}</p>
                <span className="text-xs text-gray-500 shrink-0 text-right">{q.area}{q.mean !== null && <span className="block">{tr("average {0}", num(q.mean))}</span>}</span>
              </div>
              <div className="space-y-1.5">
                {q.options.map((o, j) => (
                  <div key={j} className="grid grid-cols-[minmax(0,9rem)_1fr_3.5rem] sm:grid-cols-[13rem_1fr_5rem] items-center gap-3 text-xs">
                    <span className="text-gray-600 truncate">{tiptapToText(o.text)}</span>
                    <span className="h-2.5 rounded-full bg-gray-100 overflow-hidden"><span className="block h-full rounded-full bg-amber-500" style={{ width: `${all ? (o.count / all) * 100 : 0}%` }} /></span>
                    <span className="text-right tabular-nums text-gray-700">{o.count}{all > 0 && <span className="text-gray-400">{" · "}{Math.round((o.count / all) * 100)}%</span>}</span>
                  </div>
                ))}
              </div>
            </div>
          );
        })}
      </div>
      {s.comments.map((c) => (
        <div key={c.question_id} className="card">
          <p className="text-sm font-medium text-gray-900 mb-3">{tiptapToText(c.prompt_json)}{" "}<span className="text-gray-400 font-normal">{plural(c.texts.length, "answer")}</span></p>
          {c.texts.length ? <ul className="space-y-2">{c.texts.map((t, i) => <li key={i} className="bg-gray-50 rounded-lg px-3 py-2 text-sm text-gray-800 whitespace-pre-wrap">{t}</li>)}</ul>
            : <p className="text-sm text-gray-400">{tr("No answer")}</p>}
        </div>
      ))}
    </div>
  );
}

// ── Grading drawer ────────────────────────────────────────────────────────────

function GradeRow({ a, n, sessionId, onSaved }: { a: AnswerDetail; n: number; sessionId: string; onSaved: (d: Detail) => void }) {
  const toast = useToast();
  const earned = a.manual_score ?? a.auto_score ?? 0;
  const [editing, setEditing] = useState(a.needs_review);
  const [score, setScore] = useState<number>(a.needs_review ? 0 : earned);
  const [comment, setComment] = useState(a.reviewer_comment ?? "");
  const [saving, setSaving] = useState(false);
  useEffect(() => { setEditing(a.needs_review); setScore(a.needs_review ? 0 : earned); setComment(a.reviewer_comment ?? ""); }, [a.question_id, a.needs_review]); // eslint-disable-line react-hooks/exhaustive-deps

  async function save(points = score) {
    setSaving(true);
    try {
      const r = await api.put(`/results/${sessionId}/answers/${a.question_id}/grade`, { score: points, comment: comment || null });
      onSaved(r.data); setEditing(false);
      toast(tr("Question {0}: {1} of {2}", n, points, a.points));
    } catch (e: any) { toast(e?.response?.data?.detail ?? tr("Could not save the grade"), "error"); }
    finally { setSaving(false); }
  }

  const text = answerText(a);
  const ok = !a.needs_review && earned >= a.points;
  const part = !a.needs_review && earned > 0 && earned < a.points;

  return (
    <div className={`rounded-xl border p-4 space-y-2 ${a.needs_review ? "border-amber-300 bg-amber-50/40" : "border-gray-200 bg-white"}`}>
      <div className="flex items-start justify-between gap-3">
        <span className="text-xs font-semibold text-gray-400">{tr("Question {0} · {1}", n, typeInfo(a.question_type).label)}</span>
        {a.needs_review ? <span className="text-xs font-bold text-amber-700">{tr("✎ To grade")}</span>
          : <span className={`text-xs font-bold ${ok ? "text-green-700" : part ? "text-amber-700" : "text-red-600"}`}>{earned}/{a.points} {a.reviewed_at && <span className="font-normal text-gray-400">{"· "}{tr("graded")}</span>}</span>}
      </div>
      <RichTextViewer content={a.prompt_json} className="text-sm text-gray-900" />
      <div className="text-sm">
        <span className="text-xs text-gray-400">{tr("Answer")}</span>
        <p className="bg-gray-50 rounded-lg px-3 py-2 text-gray-800 whitespace-pre-wrap mt-0.5">{text || <em className="text-gray-400">{tr("No answer")}</em>}</p>
        {a.correct_answer != null && !["long_text"].includes(a.question_type) && (
          <p className="text-xs text-green-700 mt-1">{tr("Expected: {0}", a.question_type === "short_text" ? a.correct_answer?.text
              : answerText({ ...a, value: { selected: a.question_type === "true_false" ? String(a.correct_answer).toLowerCase().replace(/^a$/, "true").replace(/^b$/, "false") : a.correct_answer } }))}</p>
        )}
      </div>
      {editing ? (
        <div className="pt-1 space-y-2">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="text-xs text-gray-500 mr-1">{tr("Points")}</span>
            {Array.from({ length: Math.min(a.points, 10) + 1 }, (_, i) => i).map((i) => (
              <button key={i} onClick={() => setScore(i)}
                className={`w-8 h-8 rounded-lg text-sm font-semibold border-2 transition ${score === i ? "border-amber-500 bg-amber-500 text-white" : "border-gray-200 text-gray-700 hover:border-gray-400"}`}>{i}</button>
            ))}
            {a.points > 10 && <input type="number" min={0} max={a.points} value={score} onChange={(e) => setScore(Math.max(0, Math.min(a.points, Number(e.target.value) || 0)))} className="input w-20" />}
            <span className="text-xs text-gray-400">{tr("of {0}", a.points)}</span>
          </div>
          <input value={comment} onChange={(e) => setComment(e.target.value)} placeholder={tr("Comment for this person (optional)")} className="input w-full" />
          <div className="flex justify-end gap-2">
            {!a.needs_review && <button onClick={() => setEditing(false)} className="btn-ghost">{tr("Cancel")}</button>}
            <button onClick={() => save()} disabled={saving} className="btn-primary">{saving ? tr("Saving…") : tr("Save grade")}</button>
          </div>
        </div>
      ) : (
        <div className="flex items-center justify-between">
          {a.reviewer_comment ? <p className="text-xs text-gray-500 italic">“{a.reviewer_comment}”</p> : <span />}
          <button onClick={() => setEditing(true)} className="text-xs text-gray-400 hover:text-amber-700">{tr("Change points")}</button>
        </div>
      )}
    </div>
  );
}

function AttemptDrawer({ id, onClose, onChanged, onStep, position }: {
  id: string; onClose: () => void; onChanged: () => void; onStep: (dir: 1 | -1) => void; position: string;
}) {
  const [d, setD] = useState<Detail | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    setD(null); setErr("");
    api.get(`/results/${id}`).then((r) => setD(r.data)).catch(() => setErr(tr("Could not load this attempt.")));
  }, [id]);
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (isTyping(e)) return;
      if (e.key === "Escape") onClose();
      if (e.key === "j" || e.key === "ArrowDown") { e.preventDefault(); onStep(1); }
      if (e.key === "k" || e.key === "ArrowUp") { e.preventDefault(); onStep(-1); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose, onStep]);

  const toGrade = d?.answers.filter((a) => a.needs_review).length ?? 0;
  return (
    <div className="fixed inset-0 z-40 flex justify-end bg-black/30" onClick={onClose}>
      <aside className="w-full max-w-xl h-full bg-gray-50 shadow-2xl flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="bg-white border-b border-gray-200 px-5 py-4 flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="font-bold text-gray-900 truncate">{d ? who(d) : "…"}</p>
            {d && <p className="text-xs text-gray-500 mt-0.5 flex items-center gap-2"><StatusBadge a={d} />{d.submitted_at && <span>{tr("handed in {0}", timeAgo(d.submitted_at))}</span>}</p>}
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {d && <span className="mr-2">{d.answers.some((a) => isGraded(a.question_type, a.points)) && <Score a={d} />}</span>}
            <button onClick={() => onStep(-1)} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700" title={tr("Previous person (K)")}>↑</button>
            <button onClick={() => onStep(1)} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700" title={tr("Next person (J)")}>↓</button>
            <button onClick={onClose} className="p-1.5 rounded-lg text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label={tr("Close")}><XIcon /></button>
          </div>
        </div>
        <div className="flex-1 overflow-y-auto p-5 space-y-3">
          {err && <p className="text-sm text-red-700">{err}</p>}
          {!d && !err && <><SkeletonRow /><SkeletonRow /></>}
          {d && toGrade > 0 && <p className="text-sm text-amber-900 bg-amber-100 rounded-lg px-3 py-2">{tr("{0} to grade. The score appears once all are graded.", plural(toGrade, "answer"))}</p>}
          {d && d.areas.length > 0 && (
            <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
              {d.areas.map((a) => <AreaBar key={a.area} name={areaName(a.area)} value={a.answered ? a.total : null} min={a.min} max={a.max}
                note={a.answered < a.questions ? `${tr("Unfinished: {0} of {1} answered", a.answered, a.questions)}${a.average !== null ? ` · ${tr("average {0}", num(a.average))}` : ""}` : undefined} />)}
            </div>
          )}
          {d && d.skills.length > 0 && (
            <div className="rounded-xl border border-gray-200 bg-white p-4 space-y-4">
              <h3 className="text-sm font-bold text-gray-900">{tr("By skill")}</h3>
              {d.skills.map((k) => <SkillBar key={k.skill} name={k.skill} pct={k.pct} detail={k.pct === null ? tr("Waiting to be graded") : tr("{0} of {1} points", k.earned, k.points)} />)}
            </div>
          )}
          {d?.answers.filter((a) => typeInfo(a.question_type).answerable).map((a, i) => (
            !isGraded(a.question_type, a.points) ? <OpinionRow key={a.question_id} a={a} n={i + 1} /> : <GradeRow key={a.question_id} a={a} n={i + 1} sessionId={d.id} onSaved={(nd) => { setD(nd); onChanged(); }} />
          ))}
        </div>
        <div className="bg-white border-t border-gray-200 px-5 py-2 text-xs text-gray-400 flex justify-between">
          <span>{position}</span><span>{tr("J / K next / previous · Esc close")}</span>
        </div>
      </aside>
    </div>
  );
}

export default function TestResults({ testId, title, token, gradeFirst = false, onShare }: {
  testId: string; title: string; token?: string | null; gradeFirst?: boolean;
  /** Shown in the empty state: takes the instructor to where the test is handed out. */
  onShare?: () => void;
}) {
  const toast = useToast();
  const [attempts, setAttempts] = useState<Attempt[] | null>(null);
  const [stats, setStats] = useState<QStat[] | null>(null);
  const [scales, setScales] = useState<Scales | null>(null);
  const [skills, setSkills] = useState<SkillMean[]>([]);
  const [tab, setTab] = useState<"students" | "questions" | "opinions">("students");
  const [filter, setFilter] = useState<"all" | "grade" | "active">(gradeFirst ? "grade" : "all");
  const [search, setSearch] = useState("");
  const [open, setOpen] = useState<string | null>(null);
  const [err, setErr] = useState("");

  const act = async (a: Attempt, what: "hand-in" | "set-aside" | "bring-back", done: string) => {
    try {
      await api.post(`/results/${a.id}/${what}`); await load();
      toast(done, "success", what === "set-aside" ? { action: { label: tr(tr("Undo")), run: () => act(a, "bring-back", tr("Back in the results")) } } : undefined);
    } catch (e: any) { toast(e?.response?.data?.detail ?? tr("That didn't work"), "error"); }
  };
  const copyLink = async (a: Attempt) => {
    const base = (localStorage.getItem("qb_base_url") || window.location.origin).replace(/\/$/, "");
    const link = `${base}/take/${token}?resume=${a.id}`;
    if (await copyText(link)) toast(tr("Link copied: open it on their other device"));
    else window.prompt(tr("Open this address on their other device:"), link);
  };

  const load = useCallback(async () => {
    try {
      const [a, s, o, k] = await Promise.all([api.get(`/results?test_id=${testId}`), api.get(`/results/questions?test_id=${testId}`), api.get(`/results/scales?test_id=${testId}`), api.get(`/results/skills?test_id=${testId}`)]);
      setAttempts(a.data); setStats(s.data); setSkills(k.data); setScales(o.data.questions.length || o.data.comments.length ? o.data : null); setErr("");
    } catch { setErr(tr("Could not load the results. Check your connection and try again.")); }
  }, [testId]);
  useEffect(() => { setAttempts(null); setStats(null); setScales(null); load(); }, [load]);

  useEffect(() => {
    if (gradeFirst && attempts && !open) {
      const first = attempts.find((a) => a.status === "submitted" && a.review_status === "awaiting_review");
      if (first) setOpen(first.id);
    }
  }, [gradeFirst, attempts]); // eslint-disable-line react-hooks/exhaustive-deps

  async function erase(a: Attempt) {
    if (!window.confirm(tr("Delete the answers of {0} for good? This can't be undone. Backups you already made still have them.", who(a)))) return;
    try { await api.delete(`/results/${a.id}`); setOpen(null); toast(tr("Deleted for good")); await load(); }
    catch (e: any) { const d = e?.response?.data?.detail; toast(typeof d === "string" ? d : tr("Could not delete it"), "error"); }
  }

  async function exportCsv() {
    try {
      const r = await api.get(`/results/export/csv?test_id=${testId}`, { responseType: "blob" });
      const url = URL.createObjectURL(r.data);
      const a = document.createElement("a");
      a.href = url; a.download = `results-${title.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}.csv`; a.click();
      URL.revokeObjectURL(url);
      toast(tr("Spreadsheet downloaded"));
    } catch { toast(tr("Could not download the results"), "error"); }
  }

  const list = useMemo(() => (attempts ?? [])
    .filter((a) => filter === "all" || (filter === "grade" ? a.status === "submitted" && a.review_status === "awaiting_review" : a.status === "active"))
    .filter((a) => !search || who(a).toLowerCase().includes(search.toLowerCase())), [attempts, filter, search]);

  const submitted = (attempts ?? []).filter((a) => a.status === "submitted");
  const scored = submitted.filter((a) => a.score_pct !== null);
  const avg = scored.length ? Math.round(scored.reduce((n, a) => n + (a.score_pct ?? 0), 0) / scored.length) : null;
  const judged = scored.filter((a) => a.passed !== null);
  const passRate = judged.length ? Math.round(judged.filter((a) => a.passed).length / judged.length * 100) : null;
  const toGrade = submitted.filter((a) => a.review_status === "awaiting_review").length;
  const onlyOpinions = !!scales && !stats?.length;   // nothing here gives a grade
  const active = (attempts ?? []).filter((a) => a.status === "active").length;

  const step = useCallback((dir: 1 | -1) => {
    setOpen((cur) => {
      const i = list.findIndex((a) => a.id === cur);
      const nxt = list[i + dir];
      return nxt ? nxt.id : cur;
    });
  }, [list]);

  if (err) return <div className="card text-center py-8"><p className="text-gray-700 mb-3">{err}</p><button onClick={load} className="btn-primary">{tr("Try again")}</button></div>;
  if (!attempts || !stats) return <div className="space-y-2">{[1, 2, 3].map((i) => <SkeletonRow key={i} />)}</div>;

  if (!attempts.length) return (
    <div className="text-center py-16 border-2 border-dashed border-gray-200 rounded-2xl bg-white">
      <p className="text-gray-800 font-semibold mb-1">{tr("Nobody has taken this test yet")}</p>
      <p className="text-sm text-gray-500 mb-4 max-w-md mx-auto">{tr("Results show up here when people take it from its code or link, or on paper. Live games show their scores on the big screen instead.")}</p>
      {onShare && <button onClick={onShare} className="btn-primary">{tr("Share it")}</button>}
    </div>
  );

  return (
    <div>
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-5">
        {[
          [tr("Handed in"), String(submitted.length), active ? tr("{0} taking it now", active) : ""],
          [tr("Average"), avg !== null ? `${avg}%` : "—", scored.length < submitted.length && !onlyOpinions ? tr("{0} not scored yet", submitted.length - scored.length) : ""],
          [tr("Passed"), passRate !== null ? `${passRate}%` : "—", passRate === null ? tr("no pass mark set") : tr("{0} of {1}", judged.filter((a) => a.passed).length, judged.length)],
          [tr("To grade"), String(toGrade), toGrade ? tr("open answers waiting") : tr("all graded")],
        ].filter((_, i) => !onlyOpinions || i === 0).map(([label, value, sub], i) => (
          <div key={label} style={{ ["--i" as any]: i }} className={`rise card relative overflow-hidden py-3.5 ${label === "To grade" && toGrade ? "!border-amber-300 bg-amber-50" : ""}`}>
            <span className={`absolute left-0 top-3 bottom-3 w-1 rounded-r-full ${["tile-honey", "tile-iris", "tile-leaf", "tile-coral"][i]}`} />
            <p className="text-xs font-medium text-gray-500">{label}</p>
            <p className="font-display text-3xl font-extrabold text-gray-900 tabular-nums leading-tight">{value}</p>
            <p className="text-[11px] text-gray-400 h-4">{sub}</p>
          </div>
        ))}
      </div>

      <div className="flex items-center justify-between border-b border-gray-200 mb-4">
        <div className="flex gap-1">
          {(["students", ...(scales ? ["opinions" as const] : []), ...(stats.length || !scales ? ["questions" as const] : [])] as const).map((t) => (
            <button key={t} onClick={() => setTab(t)} className={`px-3 py-2 text-sm font-medium border-b-2 -mb-px ${tab === t ? "border-amber-500 text-gray-900" : "border-transparent text-gray-500 hover:text-gray-800"}`}>
              {t === "students" ? <>{tr("People")}{" "}<span className="text-gray-400 font-normal">{attempts.length}</span></> : t === "opinions" ? tr("Opinions and scales") : tr("Questions")}
            </button>
          ))}
        </div>
        <button onClick={exportCsv} className="btn-outline mb-2">{tr("↓ Download spreadsheet (.csv)")}</button>
      </div>

      {tab === "students" && (
        <>
          <div className="flex flex-wrap items-center gap-3 mb-3">
            <div className="flex bg-white border border-gray-200 rounded-lg p-0.5">
              {([["all", tr("All"), attempts.length], ["grade", tr("To grade"), toGrade], ["active", tr("In progress"), active]] as const).map(([k, label, n]) => (
                <button key={k} onClick={() => setFilter(k)} className={`px-3 py-1 rounded-md text-sm font-medium ${filter === k ? "bg-gray-900 text-white" : "text-gray-500 hover:text-gray-800"}`}>
                  {label} <span className={`text-xs ${filter === k ? "text-gray-300" : "text-gray-400"}`}>{n}</span>
                </button>
              ))}
            </div>
            <input value={search} onChange={(e) => setSearch(e.target.value)} placeholder={tr("Find a person")} className="input max-w-xs flex-1 min-w-[10rem]" />
          </div>
          <div className="card !p-0">
            <table className="w-full text-sm">
              <thead className="bg-gray-50 text-xs text-gray-500 text-left">
                <tr><th className="px-4 py-2 font-medium rounded-tl-2xl">{tr("Person")}</th><th className="px-4 py-2 font-medium">{tr("Status")}</th>{!onlyOpinions && <th className="px-4 py-2 font-medium">{tr("Score")}</th>}<th className="px-4 py-2 font-medium text-right">{tr("When")}</th><th /></tr>
              </thead>
              <tbody>
                {list.map((a) => (
                  <tr key={a.id} onClick={() => setOpen(a.id)} className="border-t border-gray-100 hover:bg-amber-50/40 cursor-pointer">
                    <td className="px-4 py-2.5 font-medium text-gray-900">{who(a)}</td>
                    <td className="px-4 py-2.5"><StatusBadge a={a} /></td>
                    {!onlyOpinions && <td className="px-4 py-2.5"><Score a={a} /></td>}
                    <td className="px-4 py-2.5 text-right text-gray-500 text-xs">{a.source === "paper" && <span className="mr-2 text-gray-400">{tr("on paper")}</span>}{a.submitted_at ? timeAgo(a.submitted_at) : tr("started {0}", timeAgo(a.started_at))}</td>
                    <td className="w-10 pr-2" onClick={(e) => e.stopPropagation()}>
                      <Menu width="w-72" button={() => <DotsButton />}>
                        {a.can_continue && token && <MenuItem onClick={() => copyLink(a)} label={tr("Continue on another device")} />}
                        {a.status === "active" && <MenuItem onClick={() => act(a, "hand-in", tr("Handed in with the answers saved so far"))} label={tr(tr("Hand it in for them"))} />}
                        {a.status !== "void" ? <MenuItem onClick={() => act(a, "set-aside", tr("Set aside: it doesn't count, and they can start again"))} label={tr(tr("Set aside, so they can try again"))} />
                          : <MenuItem onClick={() => act(a, "bring-back", tr("Back in the results"))} label={tr(tr("Bring it back"))} />}
                        <MenuItem danger onClick={() => erase(a)} label={tr("Delete for good…")} />
                      </Menu>
                    </td>
                  </tr>
                ))}
                {!list.length && <tr><td colSpan={5} className="px-4 py-8 text-center text-gray-500">{filter === "grade" ? tr("Nothing left to grade. 🎉") : tr("Nobody matches.")}</td></tr>}
              </tbody>
            </table>
          </div>
        </>
      )}

      {tab === "opinions" && scales && <OpinionsTab s={scales} />}

      {tab === "questions" && (
        stats.length === 0 ? <p className="text-sm text-gray-500 py-8 text-center">{tr("Question statistics appear once someone hands in.")}</p> : (
          <div className="space-y-2">
            {skills.length > 0 && (
              <div className="card space-y-4 !mb-5">
                <h3 className="text-sm font-bold text-gray-900">{tr("Average by skill")}</h3>
                {skills.map((k) => <SkillBar key={k.skill} name={k.skill} pct={k.pct} detail={plural(k.questions, "question")} />)}
              </div>
            )}
            <p className="text-xs text-gray-500">{tr("How each question went. The ones most people got wrong are worth a second look — the question may be unclear.")}</p>
            {stats.map((s, i) => {
              const pct = s.correct_pct;
              const tone = pct === null ? "bg-gray-300" : pct >= 75 ? "bg-green-500" : pct >= 40 ? "bg-amber-500" : "bg-red-500";
              return (
                <div key={s.question_id} className="card py-3 flex items-center gap-4">
                  <span className="w-6 text-right text-xs font-semibold text-gray-400">{i + 1}</span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm text-gray-900 truncate">{tiptapToText(s.prompt_json) || typeInfo(s.question_type).label}</p>
                    <p className="text-[11px] text-gray-400">{typeInfo(s.question_type).label} · {plural(s.answered, "answer")}{s.needs_review ? tr(" · {0} to grade", s.needs_review) : ""}</p>
                  </div>
                  <div className="w-48 flex items-center gap-2">
                    <span className="flex-1 h-2 rounded-full bg-gray-100 overflow-hidden"><span className={`block h-full ${tone}`} style={{ width: `${pct ?? 0}%` }} /></span>
                    <span className="w-16 text-right text-sm font-semibold tabular-nums text-gray-900">{pct === null ? "—" : `${pct}%`}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )
      )}

      {open && (
        <AttemptDrawer id={open} onClose={() => setOpen(null)} onChanged={load} onStep={step}
          position={tr("{0} of {1}", Math.max(1, list.findIndex((a) => a.id === open) + 1), list.length)} />
      )}
    </div>
  );
}

// ── Page ──────────────────────────────────────────────────────────────────────
