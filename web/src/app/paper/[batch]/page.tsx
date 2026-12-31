"use client";

import { useEffect, useState, type ReactNode } from "react";
import { useParams } from "next/navigation";
import { api } from "@/lib/api";
import AnswerSheet, { type Item, type Layout } from "@/components/AnswerSheet";
import { Filled, PaperFields, PaperHeader, hasHeader, nameWord, type Top } from "@/components/PaperTop";
import RichTextViewer, { tiptapToText } from "@/components/RichTextViewer";
import { plural, isGraded } from "@/lib/questionTypes";
import { tr } from "@/lib/i18n";

type Q = { type: string; prompt_json: any; options_json: any; correct_answer: any; points: number };
type Batch = {
  title: string; description: string | null; test_id: string; class_name: string | null; top: Top | null; look_alike: boolean; photocopy: boolean; layout: Layout;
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
function QuestionPaper({ b, version, name, alike, code, under, headed }: { b: Batch; version: string; name: string | null; alike?: boolean; code?: string; under?: ReactNode; headed?: boolean }) {
  let block = "";
  const top = b.top, word = nameWord(top);
  const note = top?.note.trim() && <p className="text-[9.5pt] whitespace-pre-line mb-3">{top.note}</p>;
  return (
    <article className={`paper-page paper-flow text-black ${alike ? "paper-set" : ""}`}>
      {!headed && <PaperHeader top={top} />}
      {under && !!top?.fields.length && <div className="mb-[3mm]"><PaperFields top={top} /></div>}
      {under && note}
      {under && <div className="border-b border-dashed border-gray-400 mb-[5mm] pb-[4mm]">{under}</div>}
      {under ? <>{b.description && <p className="text-[9.5pt] whitespace-pre-line mb-3">{b.description}</p>}</> : <><header className={`border-b-2 border-black pb-2 mb-4 ${!headed && hasHeader(top) ? "border-t border-t-black pt-2" : ""}`}><div className="flex justify-between items-start">
        <div><h1 className="font-display text-[17pt] font-bold leading-tight">{b.title}</h1>
          {b.description && <p className="text-[9.5pt] whitespace-pre-line mt-0.5">{b.description}</p>}</div>
        <div className="text-right text-[9.5pt] shrink-0 pl-4">{!top?.fields.some((f) => f.value === b.class_name) && b.class_name}{alike ? code && <p className="font-mono mt-1">{code}</p> : <p className="font-display text-[20pt] font-bold leading-none mt-1">{version}</p>}</div></div>
        <div className="mt-2"><PaperFields top={headed ? null : top} first={word && <Filled label={word} value={name} />} /></div>
      </header>{note}</>}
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
  const [blankPage, setBlankPage] = useState(false);
  useEffect(() => { api.get(`/paper/batches/${batch}`).then((r) => { setB(r.data); document.title = r.data.title; }).catch(() => setError(true)); }, [batch]);
  if (error) return <p className="p-10 text-center">{tr("These pages don't exist any more. Prepare them again from the test.")}</p>;
  if (!b) return <p className="p-10 text-center text-gray-500">{tr("Preparing…")}</p>;

  const versions = Object.keys(b.versions).sort();
  const bubbles = b.layout.items.length > 0;
  const perPage = b.layout.height <= 134 ? 2 : 1;
  const pages = Array.from({ length: Math.ceil(b.sheets.length / perPage) }, (_, i) => b.sheets.slice(i * perPage, i * perPage + perPage));
  // Everybody's pages look the same: each sheet comes out with its own questions, and nothing says which version it is
  const alike = b.look_alike;
  const copy = b.photocopy;       // one exam of each version, to photocopy
  const still = alike && versions.length > 1 ? b.versions[versions[0]].filter((it) => it.o.length > 1 && it.type !== "scale" && versions.every((v) => b.versions[v].find((x) => x.q === it.q)?.o.join() === it.o.join())).map((it) => it.n) : [];
  // A question whose answers are in a different order in every version tells them apart, for the answer key
  const telling = copy ? b.versions[versions[0]].find((it) => new Set(versions.map((v) => b.versions[v].find((x) => x.q === it.q)?.o.join())).size === versions.length && versions.length > 1) : undefined;
  const sheetOf = (s: Batch["sheets"][number]) => <AnswerSheet layout={b.layout} items={b.versions[s.version]} code={s.code} name={s.name} version={alike ? null : s.version} title={b.title} className={b.class_name} hideCode={copy} nameWord={nameWord(b.top)} />;
  const copies = (v: string) => b.sheets.filter((s) => s.version === v).length;

  return (
    <div className="bg-gray-200 min-h-screen print:bg-white">
      <div className="print:hidden sticky top-0 z-10 bg-white border-b border-gray-200 px-6 py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm">
        <strong className="font-display text-base">{b.title}{b.class_name && ` · ${b.class_name}`}</strong>
        {alike ? <>
          <span>{copy ? tr("One exam of each version, to photocopy: {0}", versions.length) : plural(b.sheets.length, "exam")}</span>
          <label className="flex items-center gap-2"><input type="checkbox" checked={blankPage} onChange={(e) => setBlankPage(e.target.checked)} />{tr("Blank page after each exam")}</label>
        </> : <>
        {bubbles && <label className="flex items-center gap-2"><input type="checkbox" checked={sheets} onChange={(e) => setSheets(e.target.checked)} />{plural(b.sheets.length, "answer sheet")}</label>}
        <label className="flex items-center gap-2">{tr("Question papers")}
          <select value={papers} onChange={(e) => setPapers(e.target.value as any)} className="input !py-1">
            <option value="version">{tr("One of each version, to photocopy")}</option><option value="student">{tr("One for each person")}</option><option value="none">{tr("Don't print them")}</option>
          </select></label>
        </>}
        <label className="flex items-center gap-2"><input type="checkbox" checked={answers} onChange={(e) => setAnswers(e.target.checked)} />{tr("Answer key, for you")}</label>
        <button onClick={() => window.print()} className="btn-primary ml-auto">{tr("Print")}</button>
        <p className="w-full text-xs text-gray-500">
          {copy ? <>{tr("Photocopy the whole pile at once with the copier on “sorted” or “collated”: the versions come out one after another, so neighbours get different ones. Staple each exam. Keep the answer key away from the copier.")}{" "}
            {still.length > 0 && <strong className="text-amber-800">{tr("In these questions the answers stay in the same place for everybody: {0}.", still.join(", "))} </strong>}</>
          : alike ? <>{tr("Each person's answer sheet and questions come out together: staple them, then hand them out from the top or mix them. Don't photocopy them. Every code is different and says nothing about the answers.")} {still.length > 0 && <strong className="text-amber-800">{tr("In these questions the answers stay in the same place for everybody: {0}.", still.join(", "))} </strong>}</> : <>
          {papers === "version" && tr("Photocopies you need: {0}.", versions.map((v) => `${v} × ${copies(v)}`).join(", "))} {bubbles && tr("Print the answer sheets themselves; don't photocopy them. Each one belongs to one person.")} </>}{alike && tr("Printing on both sides? If each exam has an odd number of pages, add the blank page so the next one starts on its own sheet.")} {tr("Use A4 or Letter paper.")}
        </p>
      </div>

      {alike && b.sheets.map((s) => (
        <div key={s.code}>
          {bubbles && perPage === 1 && <div className="paper-page paper-set"><PaperHeader top={b.top} />{!!b.top?.fields.length && <div className="mb-[4mm]"><PaperFields top={b.top} /></div>}{sheetOf(s)}</div>}
          <QuestionPaper headed={bubbles && perPage === 1} b={b} version={s.version} name={s.name} alike code={copy ? undefined : s.code} under={bubbles && perPage === 2 ? sheetOf(s) : undefined} />
          {blankPage && <div className="paper-page paper-set !min-h-0" aria-hidden>&nbsp;</div>}
        </div>
      ))}
      {!alike && sheets && bubbles && pages.map((p, i) => (
        <div key={i} className="paper-page">
          {p.map((s, j) => (
            <div key={s.code} className={j ? "border-t border-dashed border-gray-400 mt-[6mm] pt-[6mm]" : ""}>
              {sheetOf(s)}
            </div>
          ))}
        </div>
      ))}
      {!alike && papers === "version" && versions.map((v) => <QuestionPaper key={v} b={b} version={v} name={null} />)}
      {!alike && papers === "student" && b.sheets.map((s) => <QuestionPaper key={s.code} b={b} version={s.version} name={s.name} />)}
      {answers && (
        <div className="paper-page text-black">
          <h1 className="font-display text-[17pt] font-bold mb-4">{b.title}: {tr("answer key")}</h1>
          <div className="flex gap-10">
            {versions.map((v) => (
              <div key={v}><h2 className="font-display text-[15pt] font-bold mb-2">{v}</h2>
                <ol className="text-[10.5pt] space-y-0.5">{b.versions[v].filter((i) => i.n && b.questions[i.q]).map((i) => <li key={i.q}><span className="inline-block w-8 text-gray-600">{i.n}.</span><strong>{keyOf(i, b.questions[i.q])}</strong></li>)}</ol></div>
            ))}
          </div>
          {copy && <>
            <h2 className="font-display text-[13pt] font-bold mt-6 mb-2">{tr("If the square code can't be read")}</h2>
            <p className="text-[9.5pt] mb-2">{telling ? tr("Look at the answers of question {0} to know which version it is, and type its letters on the phone.", telling.n) : tr("Type these letters on the phone.")}</p>
            <ul className="text-[9.5pt] space-y-1">{b.sheets.map((s) => {
              const it = telling && b.versions[s.version].find((x) => x.q === telling.q);
              const all: any[] = it ? b.questions[it.q].options_json : [];
              return <li key={s.code}><strong className="inline-block w-5">{s.version}</strong><span className="font-mono mr-3">{s.code}</span>{it?.o.map((id, i) => `${"ABCDE"[i]} ${tiptapToText(all.find((o) => String(o.id) === id)?.content_json).slice(0, 24)}`).join(" · ")}</li>;
            })}</ul>
          </>}
          {alike && !copy && <>
            <h2 className="font-display text-[13pt] font-bold mt-6 mb-2">{tr("Which one each person has")}</h2>
            <p className="text-[9.5pt] mb-2">{tr("Only for you. The phone knows it by itself.")}</p>
            <ol className="columns-3 text-[9.5pt]">{b.sheets.map((s) => <li key={s.code} className="break-inside-avoid"><strong className="inline-block w-5">{s.version}</strong>{s.name ?? <span className="font-mono">{s.code}</span>}</li>)}</ol>
          </>}
        </div>
      )}
    </div>
  );
}
