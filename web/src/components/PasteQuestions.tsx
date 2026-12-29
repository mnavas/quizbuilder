"use client";

import { useMemo, useState } from "react";
import { parseQuestions, toImport, type Parsed } from "@/lib/parseQuestions";
import { plural, typeInfo } from "@/lib/questionTypes";
import { XIcon } from "@/components/ui";
import { lang, tr } from "@/lib/i18n";

const EXAMPLE = lang === "es"
  ? "1. ¿Cuál es la capital del Ecuador?\na) Guayaquil\n*b) Quito\nc) Cuenca\n\n2. El Chimborazo es un volcán. (V)\n\n3. Escribe un sinónimo de \"feliz\".\nRespuesta: contento"
  : "1. What is the capital of Ecuador?\na) Guayaquil\n*b) Quito\nc) Cuenca\n\n2. Chimborazo is a volcano. (T)\n\n3. Write a synonym of \"happy\".\nAnswer: glad";

function answerOf(q: Parsed) {
  if (q.missing) return <span className="text-red-600 font-semibold">{tr("No answer marked")}</span>;
  if (q.type === "true_false") return <>✓ {q.answer === "true" ? tr("True") : tr("False")}</>;
  if (q.options.length) return <>✓ {q.correct.map((i) => String.fromCharCode(65 + i)).join(", ")}</>;
  return q.answer ? <>✓ “{q.answer}”</> : <span className="text-gray-400">{tr("Graded by you")}</span>;
}

/** Paste a test written in Word, a PDF or a chat, see what was understood, add it. */
export default function PasteQuestions({ onAdd, onClose }: { onAdd: (questions: object[]) => Promise<void>; onClose: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const found = useMemo(() => parseQuestions(text), [text]);
  const missing = found.filter((q) => q.missing).length;

  return (
    <div className="fixed inset-0 z-50 bg-black/40 grid place-items-center p-4" onKeyDown={(e) => { if (e.key === "Escape") onClose(); }}>
      <div className="bg-white rounded-2xl shadow-lift w-full max-w-4xl max-h-[90vh] flex flex-col" role="dialog" aria-label={tr("Paste questions")}>
        <div className="flex items-start justify-between px-6 pt-5 pb-3">
          <div>
            <h2 className="font-display text-xl font-bold">{tr("Paste questions")}</h2>
            <p className="text-sm text-gray-500">{tr("Copy them from Word, a PDF or a message. Mark each right answer with an asterisk (*).")}</p>
          </div>
          <button onClick={onClose} className="p-1.5 text-gray-400 hover:text-gray-700" aria-label={tr("Close")}><XIcon /></button>
        </div>
        <div className="grid md:grid-cols-2 gap-4 px-6 flex-1 min-h-0 overflow-y-auto">
          <textarea autoFocus value={text} onChange={(e) => setText(e.target.value)} placeholder={EXAMPLE} aria-label={tr("Questions")}
            className="input w-full min-h-[340px] font-mono !text-[13px] leading-relaxed resize-none" />
          <div className="min-h-[200px] md:max-h-[52vh] overflow-y-auto space-y-1.5">
            {!found.length && <p className="text-sm text-gray-400 py-10 text-center">{tr("What I understand appears here as you paste.")}</p>}
            {found.map((q, i) => (
              <div key={i} className={`rounded-xl border px-3 py-2 text-sm ${q.missing ? "border-red-200 bg-red-50/50" : "border-gray-200"}`}>
                <p className="text-gray-900"><span className="text-gray-400 font-semibold mr-1.5">{i + 1}</span>{q.prompt}</p>
                <p className="text-xs mt-0.5 text-green-700"><span className="text-gray-400">{typeInfo(q.type).label}{q.options.length ? ` · ${plural(q.options.length, "answer")}` : ""} · </span>{answerOf(q)}</p>
              </div>
            ))}
          </div>
        </div>
        <div className="flex items-center justify-between gap-3 px-6 py-4 border-t border-gray-100 mt-4">
          <p className="text-xs text-gray-500">{missing ? tr("{0} without a marked answer: you can mark it after adding them.", missing) : tr("You can edit everything afterwards.")}</p>
          <div className="flex gap-2">
            <button onClick={onClose} className="btn-ghost px-3">{tr("Cancel")}</button>
            <button disabled={!found.length || busy} className="btn-primary"
              onClick={async () => { setBusy(true); try { await onAdd(found.map(toImport)); } finally { setBusy(false); } }}>
              {found.length ? tr("Add {0}", plural(found.length, "question")) : tr("Add")}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
