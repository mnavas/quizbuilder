"use client";

import { useEffect, useState } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import AnswerSheet, { type Item, type Layout } from "@/components/AnswerSheet";
import RichTextViewer, { tiptapToText } from "@/components/RichTextViewer";
import { plural, isGraded } from "@/lib/questionTypes";
import { tr } from "@/lib/i18n";

type Q = { type: string; prompt_json: any; options_json: any; correct_answer: any; points: number };
type Batch = {
  title: string; description: string | null; test_id: string; class_name: string | null; layout: Layout;
  versions: Record<string, Item[]>; questions: Record<string, Q>;
  blocks: Record<string, { id: string; title: string | null; context_json: any }>;
  sheets: { code: string; name: string | null; version: string }[];
};

function Options({ item, q }: { item: Item; q: Q }) {
  const all: any[] = Array.isArray(q.options_json) ? q.options_json : [];
  if (item.type === "true_false") return (
    <p className="mt-1 text-[10.5pt] flex gap-6">
      {[[tr("T"), tr("True")], [tr("F"), tr("False")]].map(([l, w]) => <span key={l} className="flex gap-2"><strong className="w-4">{l}</strong>{w}</span>)}
    </p>
  );
  const opts = item.o.length ? item.o.map((id) => all.find((o) => String(o.id) === id)).filter(Boolean) : all;
  const short = opts.every((o) => tiptapToText(o.content_json).length < 34);
  return (
    <ol className={`mt-1 text-[10.5pt] ${short ? "grid grid-cols-2 gap-x-6" : "space-y-0.5"}`}>
      {opts.map((o, i) => <li key={o.id} className="flex gap-2"><strong className="w-4">{String.fromCharCode(65 + i)}</strong><RichTextViewer content={o.content_json} className="[&_p]:!mb-0" /></li>)}
    </ol>
  );
}

/** One question paper: a version, for one student or to photocopy. */
function QuestionPaper({ b, version, name }: { b: Batch; version: string; name: string | null }) {
  let block = "";
  return (
    <article className="paper-page paper-flow text-black">
      <header className="flex justify-between items-start border-b-2 border-black pb-2 mb-4">
        <div><h1 className="font-display text-[17pt] font-bold leading-tight">{b.title}</h1>
          {b.description && <p className="text-[9.5pt] whitespace-pre-line mt-0.5">{b.description}</p>}
          <p className="text-[10.5pt] mt-2">{tr("Name")}: {name ? <strong>{name}</strong> : "_".repeat(46)}</p></div>
        <div className="text-right text-[9.5pt] shrink-0 pl-4">{b.class_name}<p className="font-display text-[20pt] font-bold leading-none mt-1">{version}</p></div>
      </header>
      {b.versions[version].map((it) => {
        const q = b.questions[it.q], bl = b.blocks[it.q];
        if (!q) return null;
        const first = bl && bl.id !== block; if (bl) block = bl.id;
        const media = bl?.context_json?.content?.length === 1 && ["audio", "video"].includes(bl.context_json.content[0]?.type);
        return (
          <div key={it.q}>
            {first && bl.title && <h2 className="font-display text-[12.5pt] font-bold mt-4 mb-1.5 keep-next">{bl.title}</h2>}
            {first && bl.context_json && (media ? <p className="text-[10pt] italic mb-2 keep-next">{tr("A recording will be played.")}</p>
              : <div className="border border-gray-400 rounded p-3 mb-3 text-[10.5pt]"><RichTextViewer content={bl.context_json} /></div>)}
            {q.type === "divider" ? <hr className="border-gray-500 my-3" />
              : q.type === "passage" ? <div className="border border-gray-400 rounded p-3 mb-3 text-[10.5pt]"><RichTextViewer content={q.prompt_json} /></div>
              : ["audio_prompt", "video_prompt"].includes(q.type) ? <p className="text-[10pt] italic mb-2 keep-next">{tr("A recording will be played.")}</p>
              : (
                <section className="paper-q mb-3.5 flex gap-2">
                  <strong className="w-6 text-right shrink-0 text-[11pt]">{it.n}.</strong>
                  <div className="flex-1 min-w-0">
                    <div className="flex gap-2 text-[11pt]"><RichTextViewer content={q.prompt_json} className="flex-1 min-w-0 [&_p]:!mb-1 [&_img]:max-h-[60mm]" />
                      {isGraded(q.type, q.points) && <span className="text-[8.5pt] text-gray-600 shrink-0">{plural(q.points, "point")}</span>}</div>
                    {it.type === "multiple_select" && <p className="text-[9pt] italic">{tr("There may be more than one right answer.")}</p>}
                    {["short_text", "long_text"].includes(it.type) ? (
                      <div>{Array.from({ length: it.type === "short_text" ? 1 : 6 }, (_, i) => <div key={i} className="border-b border-gray-500 h-[8.5mm]" />)}</div>
                    ) : <Options item={it} q={q} />}
                    {["multiple_choice", "multiple_select", "scale"].includes(it.type) && !it.o.length && <p className="text-[9pt] italic mt-1">{tr("Circle the answer here, on this page.")}</p>}
                  </div>
                </section>
              )}
          </div>
        );
      })}
    </article>
  );
}

function keyOf(it: Item, q: Q): string {
  if (q.type === "scale") return "—";
  const ids = (Array.isArray(q.correct_answer) ? q.correct_answer : q.correct_answer == null || q.type === "short_text" ? [] : [q.correct_answer]).map((x: any) => String(x).toLowerCase());
  if (it.type === "true_false") return ids[0] === "true" || ids[0] === "a" ? tr("T") : ids[0] ? tr("F") : "—";
  if (it.o.length) return it.o.map((o, i) => (ids.includes(o.toLowerCase()) ? "ABCDE"[i] : "")).join("") || "—";
  return q.type === "short_text" ? q.correct_answer?.text ?? "✎" : "✎";
}

export default function PrintPage() {
  const { batch } = useParams() as { batch: string };
  const [b, setB] = useState<Batch | null>(null);
  const [error, setError] = useState(false);
  const [sheets, setSheets] = useState(true);
  const [papers, setPapers] = useState<"version" | "student" | "none">("version");
  const [answers, setAnswers] = useState(false);
  useEffect(() => { api.get(`/paper/batches/${batch}`).then((r) => { setB(r.data); document.title = r.data.title; }).catch(() => setError(true)); }, [batch]);
  if (error) return <p className="p-10 text-center">{tr("These pages don't exist any more. Prepare them again from the test.")}</p>;
  if (!b) return <p className="p-10 text-center text-gray-500">{tr("Preparing…")}</p>;

  const versions = Object.keys(b.versions).sort();
  const bubbles = b.layout.items.length > 0;
  const perPage = b.layout.height <= 134 ? 2 : 1;
  const pages = Array.from({ length: Math.ceil(b.sheets.length / perPage) }, (_, i) => b.sheets.slice(i * perPage, i * perPage + perPage));
  const copies = (v: string) => b.sheets.filter((s) => s.version === v).length;

  return (
    <div className="bg-gray-200 min-h-screen print:bg-white">
      <div className="print:hidden sticky top-0 z-10 bg-white border-b border-gray-200 px-6 py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <strong className="font-display text-base">{b.title}{b.class_name && ` · ${b.class_name}`}</strong>
        {bubbles && <label className="flex items-center gap-2"><input type="checkbox" checked={sheets} onChange={(e) => setSheets(e.target.checked)} />{plural(b.sheets.length, "answer sheet")}</label>}
        <label className="flex items-center gap-2">{tr("Question papers")}
          <select value={papers} onChange={(e) => setPapers(e.target.value as any)} className="input !py-1">
            <option value="version">{tr("One of each version, to photocopy")}</option><option value="student">{tr("One for each person")}</option><option value="none">{tr("Don't print them")}</option>
          </select></label>
        <label className="flex items-center gap-2"><input type="checkbox" checked={answers} onChange={(e) => setAnswers(e.target.checked)} />{tr("Answer key, for you")}</label>
        <button onClick={() => window.print()} className="btn-primary ml-auto">{tr("Print")}</button>
        <p className="w-full text-xs text-gray-500">
          {papers === "version" && tr("Photocopies you need: {0}.", versions.map((v) => `${v} × ${copies(v)}`).join(", "))} {bubbles && tr("Print the answer sheets themselves; don't photocopy them. Each one belongs to one person.")} {tr("Use A4 or Letter paper.")}
        </p>
      </div>

      {sheets && bubbles && pages.map((p, i) => (
        <div key={i} className="paper-page">
          {p.map((s, j) => (
            <div key={s.code} className={j ? "border-t border-dashed border-gray-400 mt-[6mm] pt-[6mm]" : ""}>
              <AnswerSheet layout={b.layout} items={b.versions[s.version]} code={s.code} name={s.name} version={s.version} title={b.title} className={b.class_name} />
            </div>
          ))}
        </div>
      ))}
      {papers === "version" && versions.map((v) => <QuestionPaper key={v} b={b} version={v} name={null} />)}
      {papers === "student" && b.sheets.map((s) => <QuestionPaper key={s.code} b={b} version={s.version} name={s.name} />)}
      {answers && (
        <div className="paper-page text-black">
          <h1 className="font-display text-[17pt] font-bold mb-4">{b.title}: {tr("answer key")}</h1>
          <div className="flex gap-10">
            {versions.map((v) => (
              <div key={v}><h2 className="font-display text-[15pt] font-bold mb-2">{v}</h2>
                <ol className="text-[10.5pt] space-y-0.5">{b.versions[v].filter((i) => i.n && b.questions[i.q]).map((i) => <li key={i.q}><span className="inline-block w-8 text-gray-600">{i.n}.</span><strong>{keyOf(i, b.questions[i.q])}</strong></li>)}</ol></div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
