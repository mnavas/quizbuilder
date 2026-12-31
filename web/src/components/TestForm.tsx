"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import RichTextEditor from "@/components/RichTextEditor";
import { tiptapToText } from "@/components/RichTextViewer";
import { useToast } from "@/components/Toast";
import TestPreview from "@/components/TestPreview";
import { StudentLink, AccessCodes, PracticeQr } from "@/components/Sharing";
import TestResults from "@/components/TestResults";
import PaperTab from "@/components/PaperTab";
import PasteQuestions from "@/components/PasteQuestions";
import { Menu, MenuItem, DotsButton, download, slug } from "@/components/Menu";
import { ShortcutSheet, isTyping } from "@/components/Shortcuts";
import { QUESTION_TYPES, typeInfo, plural, isGraded } from "@/lib/questionTypes";
import {
  DndContext, closestCenter, KeyboardSensor, PointerSensor,
  useSensor, useSensors, type DragEndEvent,
} from "@dnd-kit/core";
import {
  SortableContext, sortableKeyboardCoordinates, verticalListSortingStrategy,
  useSortable, arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import Icon from "@/components/Icon";
import { tr } from "@/lib/i18n";

/*
 * A test's page. The questions are made once; each tab is one way to use them:
 *   Overview      where a test opens: how it's being used, never its questions or
 *                 answers — safe to have on a projector in front of the class
 *   Questions     write and arrange them
 *   Share with students   they take it on their own (code / link) and get scored
 *   On paper      printed, one answer sheet each, graded from photos
 *   Results       those students' scores, and grading written answers
 *   Live game     play it in class on the big screen
 *   Practice app  students study it offline on their phones
 * The tab is kept in the address (?tab=share) so lists can link straight to it.
 *
 * - Questions are stored as soon as you press "Save question" (POST/PUT /questions).
 * - Everything else — title, settings, which questions are in which section and in
 *   what order — saves itself a moment after each change (PUT /tests/{id}); a new
 *   test is created on its first save and the URL switches to /tests/{id}.
 * - Ctrl+S saves right away. Leaving with a save still pending flushes it first.
 */

// ── Types ─────────────────────────────────────────────────────────────────────

type QuestionData = {
  id: string; type: string; prompt_json: any;
  options_json: any; correct_answer: any; explanation_json: any;
  points: number; tags: string[];
};

type BlockQuestion = { question_id: string; data: QuestionData };
type Block = { key: string; title: string; context_json: any; questions: BlockQuestion[] };

type Option = { id: string; text: string; value?: number | null };   // value: only in opinions and scales; null = doesn't count
type QForm = {
  blockIdx: number;
  editingId: string | null;
  type: string;
  prompt_json: any;
  options: Option[];
  correct: string[];          // option ids; [text] for short answer; ["true"|"false"] for true/false
  explanation_json: any;
  showExplanation: boolean;
  points: number;
  tags: string;
  media_file_id: string;
  media_mime_type: string;
  ignoreAccents: boolean;
  area: string;               // what an opinion or scale adds up to
};

type Settings = typeof defaultSettings;
type SaveState = "idle" | "dirty" | "saving" | "saved" | "error" | "needs-title";

type Activity = {
  submitted_count: number; in_progress_count: number; awaiting_review_count: number;
  avg_score_pct: number | null; live_game_count: number; last_live_at: string | null;
  paper_count: number; paper_graded_count: number;
};
type Tab = "overview" | "questions" | "share" | "paper" | "results" | "live" | "practice";
/** `pick` labels the ways to use a test in the "Ready?" choice under the questions. */
const TABS: { key: Tab; label: string; icon: string; tile?: string; hint: string; pick?: string }[] = [
  { key: "overview", label: tr("Overview"), icon: "eye", hint: tr("How this test is being used — no questions or answers shown") },
  { key: "questions", label: tr("Questions"), icon: "pencil", hint: tr("Write and arrange the questions") },
  { key: "share", label: tr("Share"), icon: "link", tile: "tile-honey", hint: tr("People take it on their own phone or computer"), pick: tr("Share") },
  { key: "paper", label: tr("On paper"), icon: "book", tile: "tile-coral", hint: tr("Print it and grade the answer sheets with your phone"), pick: tr("Give it on paper") },
  { key: "results", label: tr("Results"), icon: "results", hint: tr("What everybody answered, and grading") },
  { key: "live", label: tr("Live game"), icon: "live", tile: "tile-iris", hint: tr("Play it together on the big screen"), pick: tr("Play it live") },
  { key: "practice", label: tr("Practice app"), icon: "phone", tile: "tile-lagoon", hint: tr("Study it offline on a phone"), pick: tr("Practise on phones") },
];

const defaultSettings = {
  title: "", description: "", mode: "async", access: "open",
  time_limit_minutes: "" as string | number, allow_multiple_attempts: false, max_attempts: "" as string | number,
  randomize_questions: false, randomize_options: false,
  show_score: "at_end", show_correct_answers: "never",
  passing_score_pct: "" as string | number, multiple_select_scoring: "all_or_nothing",
  draw_count: "" as string | number, available_from: "", available_until: "",
  practice_enabled: false,
  flashcards: true,
};

const CHOICE_TYPES = ["multiple_choice", "multiple_select"];
/** Ready-made answers for opinions and scales, lowest first. */
const SCALE_SETS: { label: string; from: number; words: string[] }[] = [
  { label: tr("Agreement"), from: 1, words: [tr("Strongly disagree"), tr("Disagree"), tr("Neither"), tr("Agree"), tr("Strongly agree")] },
  { label: tr("How often"), from: 0, words: [tr("Never"), tr("Sometimes"), tr("Often"), tr("Almost always")] },
  { label: tr("How well"), from: 1, words: [tr("Poor"), tr("Fair"), tr("Good"), tr("Very good"), tr("Excellent")] },
  { label: tr("Yes / no"), from: 0, words: [tr("No"), tr("Yes")] },
];
const scaleOptions = (s: (typeof SCALE_SETS)[number]): Option[] =>
  s.words.map((text, i) => ({ id: String.fromCharCode(97 + i), text, value: s.from + i }));

const BLOCK_COLORS = ["#f59e0b", "#3b82f6", "#10b981", "#8b5cf6", "#f43f5e", "#06b6d4", "#f97316", "#84cc16"];
let _key = 0;
const newKey = () => `b${++_key}`;
const emptyBlock = (): Block => ({ key: newKey(), title: "", context_json: null, questions: [] });

/** A moment from the server, as this computer's clock shows it. */
function toLocalInput(iso: string | null): string {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
}

function optionText(o: any): string {
  return o?.content_json?.content?.[0]?.content?.[0]?.text ?? "";
}

function nextOptionId(options: Option[]) {
  const used = new Set(options.map((o) => o.id.toLowerCase()));
  for (let i = 0; i < 26; i++) {
    const id = String.fromCharCode(97 + i);
    if (!used.has(id)) return id;
  }
  return `o${options.length + 1}`;
}

function tfValue(q: QuestionData): string {
  const raw = String(q.correct_answer?.value ?? q.correct_answer ?? "").toLowerCase();
  if (raw === "true" || raw === "false") return raw;
  const opt = Array.isArray(q.options_json) ? q.options_json.find((o: any) => String(o.id).toLowerCase() === raw) : null;
  const t = optionText(opt).trim().toLowerCase();
  if (t === "true" || t === "false") return t;
  return raw === "a" ? "true" : raw === "b" ? "false" : "";
}

function emptyForm(blockIdx: number, type = "multiple_choice"): QForm {
  return {
    blockIdx, editingId: null, type, prompt_json: null,
    options: type === "scale" ? scaleOptions(SCALE_SETS[0]) : [{ id: "a", text: "" }, { id: "b", text: "" }, { id: "c", text: "" }, { id: "d", text: "" }],
    correct: [], explanation_json: null, showExplanation: false, points: 1, tags: "",
    media_file_id: "", media_mime_type: "", ignoreAccents: true, area: "",
  };
}

function questionToForm(blockIdx: number, q: QuestionData): QForm {
  const opts: Option[] = Array.isArray(q.options_json) ? q.options_json.map((o: any) => ({ id: String(o.id), text: optionText(o), ...(q.type === "scale" && { value: q.correct_answer?.values?.[String(o.id).toLowerCase()] ?? null }) })) : [];
  const mediaRef = ["audio_prompt", "video_prompt"].includes(q.type) && !Array.isArray(q.options_json) ? q.options_json : null;
  let correct: string[] = [];
  if (q.type === "scale") correct = [];
  else if (q.type === "short_text") correct = q.correct_answer?.text ? [q.correct_answer.text, ...(q.correct_answer.also ?? [])] : [];
  else if (q.type === "true_false") correct = tfValue(q) ? [tfValue(q)] : [];
  else if (q.type === "multiple_select") correct = (Array.isArray(q.correct_answer) ? q.correct_answer : q.correct_answer?.values ?? []).map(String);
  else if (q.correct_answer != null) correct = [String(q.correct_answer?.value ?? q.correct_answer)];
  return {
    blockIdx, editingId: q.id, type: q.type, prompt_json: q.prompt_json,
    options: opts.length ? opts : emptyForm(0).options,
    correct, explanation_json: q.explanation_json, showExplanation: !!q.explanation_json,
    points: q.points, tags: (q.tags || []).join(", "),
    media_file_id: mediaRef?.media_file_id ?? "", media_mime_type: mediaRef?.mime_type ?? "",
    ignoreAccents: !!q.correct_answer?.ignore_accents, area: q.type === "scale" ? q.correct_answer?.area ?? "" : "",
  };
}

/** What a question row shows as its answer, e.g. "✓ B", "✓ True", "✓ “Paris”". */
function answerSummary(q: QuestionData): string {
  if (q.type === "true_false") { const v = tfValue(q); return v ? `✓ ${v === "true" ? tr("True") : tr("False")}` : tr("No answer set"); }
  if (q.type === "short_text") return q.correct_answer?.text ? `✓ “${q.correct_answer.text}”` : tr("Graded by you");
  if (q.type === "long_text") return q.points ? tr("Graded by you") : tr("Comment");
  if (q.type === "scale") {
    const v = Object.values(q.correct_answer?.values ?? {}).map(Number);
    return !v.length ? tr("Doesn't count") : q.correct_answer.area || `${Math.min(...v)}–${Math.max(...v)}`;
  }
  if (!typeInfo(q.type).answerable || !Array.isArray(q.options_json)) return "";
  const ids: string[] = q.type === "multiple_select"
    ? (Array.isArray(q.correct_answer) ? q.correct_answer : q.correct_answer?.values ?? []).map(String)
    : q.correct_answer != null ? [String(q.correct_answer?.value ?? q.correct_answer)] : [];
  const letters = q.options_json
    .map((o: any, i: number) => (ids.includes(String(o.id)) ? String.fromCharCode(65 + i) : null))
    .filter(Boolean);
  return letters.length ? `✓ ${letters.join(", ")}` : tr("No answer set");
}

// ── Small pieces ──────────────────────────────────────────────────────────────

function SortableItem({ id, children }: { id: string; children: (handle: Record<string, unknown>) => React.ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <div ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition, opacity: isDragging ? 0.4 : 1, position: "relative", zIndex: isDragging ? 10 : undefined }}>
      {/* drag attributes go on the handle only, so the section itself isn't announced as a button */}
      {children({ ...attributes, ...(listeners ?? {}) })}
    </div>
  );
}

function Toggle({ checked, onChange, label, hint }: { checked: boolean; onChange: (v: boolean) => void; label: string; hint?: string }) {
  return (
    <label className="flex items-start gap-3 cursor-pointer select-none py-1">
      <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)}
        className={`mt-0.5 w-9 h-5 rounded-full shrink-0 transition relative ${checked ? "bg-amber-500" : "bg-gray-300"}`}>
        <span className={`absolute top-0.5 w-4 h-4 rounded-full bg-white shadow transition-all ${checked ? "left-[18px]" : "left-0.5"}`} />
      </button>
      <span>
        <span className="block text-sm font-medium text-gray-800">{label}</span>
        {hint && <span className="block text-xs text-gray-500">{hint}</span>}
      </span>
    </label>
  );
}

function Choice<T extends string>({ value, onChange, options }: {
  value: T; onChange: (v: T) => void; options: { value: T; label: string; hint?: string }[];
}) {
  return (
    <div className={`grid gap-2 ${options.length === 2 ? "grid-cols-2" : options.length === 4 ? "grid-cols-2" : "sm:grid-cols-3"}`}>
      {options.map((o) => (
        <button key={o.value} type="button" onClick={() => onChange(o.value)}
          className={`text-left px-3 py-2 rounded-lg border-2 transition ${value === o.value ? "border-amber-500 bg-amber-50" : "border-gray-200 hover:border-gray-300 bg-white"}`}>
          <span className={`block text-sm font-semibold ${value === o.value ? "text-amber-800" : "text-gray-800"}`}>{o.label}</span>
          {o.hint && <span className="block text-xs text-gray-500 leading-snug">{o.hint}</span>}
        </button>
      ))}
    </div>
  );
}

/** One way of using a test, on the Overview. */
function UseCard({ i, tile, icon, title, blurb, status, extra, action }: {
  i: number; tile: string; icon: string; title: string; blurb: string;
  status: React.ReactNode; extra?: React.ReactNode; action: React.ReactNode;
}) {
  return (
    <div style={{ ["--i" as any]: i }} className="rise card card-hover relative overflow-hidden flex flex-col !p-5">
      <div className={`absolute -top-16 -right-16 w-40 h-40 rounded-full opacity-[0.12] blur-2xl ${tile}`} />
      <span className={`tile ${tile} w-11 h-11`}><Icon name={icon} className="w-[22px] h-[22px]" /></span>
      <p className="font-display font-bold text-lg text-gray-900 mt-4">{title}</p>
      <p className="text-sm text-gray-500 mt-1 flex-1 leading-snug">{blurb}</p>
      <div className="text-sm mt-4">{status}</div>
      {extra && <div className="mt-1">{extra}</div>}
      <div className="mt-4">{action}</div>
    </div>
  );
}

function SettingsCard({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="card space-y-4">
      <h3 className="text-sm font-bold text-gray-900">{title}</h3>
      {children}
    </section>
  );
}

function SharedContextEditor({ value, onChange, editorKey, blockTitle }: {
  value: any; onChange: (json: any) => void; editorKey: string; blockTitle: string;
}) {
  const [open, setOpen] = useState(!!value);
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState("");
  const fileRef = useRef<HTMLInputElement>(null);
  const first = value?.content?.[0];
  const media = first?.type === "audio" || first?.type === "video" ? first : null;

  async function upload(file: File) {
    setUploading(true); setUploadError("");
    try {
      const data = new FormData(); data.append("file", file);
      const res = await api.post("/media", data, { headers: { "Content-Type": "multipart/form-data" } });
      const { id, mime_type } = res.data;
      onChange({ type: "doc", content: [{ type: mime_type.startsWith("video/") ? "video" : "audio", attrs: { media_file_id: id, mime_type, text: blockTitle || "" } }] });
      setOpen(true);
    } catch { setUploadError(tr("Upload failed — try a smaller audio or video file.")); }
    finally { setUploading(false); }
  }

  const input = <input ref={fileRef} type="file" accept="audio/*,video/*" className="hidden"
    onChange={async (e) => { const f = e.target.files?.[0]; if (f) await upload(f); e.target.value = ""; }} />;

  if (!open && !value) return (
    <div className="flex items-center gap-4 text-xs">
      <button type="button" onClick={() => setOpen(true)} className="text-gray-500 hover:text-amber-700">{"＋ "}{tr("Shared reading text")}</button>
      <button type="button" onClick={() => fileRef.current?.click()} className="text-gray-500 hover:text-amber-700" disabled={uploading}>
        {uploading ? tr("Uploading…") : tr("＋ Shared audio or video")}
      </button>
      <span className="text-gray-400">{tr("shown above every question in this section")}</span>
      {input}
    </div>
  );

  return (
    <div className="rounded-lg border border-gray-200 bg-gray-50/60 p-3 space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="font-semibold text-gray-600">{tr("Shown above every question in this section")}</span>
        <button type="button" onClick={() => { onChange(null); setOpen(false); }} className="text-gray-400 hover:text-red-600">{tr("Remove")}</button>
      </div>
      {media ? (
        <div className="flex items-center gap-2 bg-white rounded border border-gray-200 px-3 py-2 text-sm">
          <span>{media.type === "audio" ? "🔊" : "▶"}</span>
          <span className="flex-1 text-gray-700">{media.type === "audio" ? tr("Audio") : tr("Video")} <span className="text-xs text-gray-400">{media.attrs?.mime_type}</span></span>
          <button type="button" onClick={() => fileRef.current?.click()} className="text-xs text-amber-700 hover:underline" disabled={uploading}>{uploading ? tr("Uploading…") : tr("Replace")}</button>
        </div>
      ) : (
        <RichTextEditor key={`ctx-${editorKey}`} value={value} onChange={onChange} placeholder={tr("A passage, instructions or picture the questions below refer to…")} />
      )}
      {input}
      {uploadError && <p className="text-xs text-red-600">{uploadError}</p>}
    </div>
  );
}

// ── Question editor ───────────────────────────────────────────────────────────

function QuestionEditor({ form, setForm, saving, error, onCancel, onSave, editorKey }: {
  form: QForm; setForm: (f: QForm) => void; saving: boolean; error: string;
  onCancel: () => void; onSave: (addAnother: boolean) => void; editorKey: number;
}) {
  const set = <K extends keyof QForm>(k: K, v: QForm[K]) => setForm({ ...form, [k]: v });
  const isChoice = CHOICE_TYPES.includes(form.type);
  const isScale = form.type === "scale";
  const minPoints = form.type === "long_text" ? 0 : 1;   // 0: a comment, nobody grades it
  const isMedia = ["audio_prompt", "video_prompt"].includes(form.type);
  const info = typeInfo(form.type);
  const optionRefs = useRef<(HTMLInputElement | null)[]>([]);
  const focusOption = useRef<number | null>(null);

  useEffect(() => {
    if (focusOption.current !== null) { optionRefs.current[focusOption.current]?.focus(); focusOption.current = null; }
  });

  function changeType(type: string) {
    let options = form.options;
    let correct = form.correct;
    if (type === "scale") {
      if (form.type !== "scale") {
        // Keep answers already typed, numbered in order
        const typed = isChoice ? form.options.filter((o) => o.text.trim()) : [];
        options = typed.length > 1 ? typed.map((o, i) => ({ ...o, value: i })) : scaleOptions(SCALE_SETS[0]);
        correct = [];
      }
    } else if (CHOICE_TYPES.includes(type)) {
      if (!CHOICE_TYPES.includes(form.type)) { options = emptyForm(0).options; correct = []; }
      else if (type === "multiple_choice") correct = correct.slice(0, 1);
    } else if (type !== form.type) correct = [];
    setForm({ ...form, type, options, correct, points: type === "long_text" ? form.points : Math.max(1, form.points) });
  }

  function toggleCorrect(id: string) {
    if (form.type === "multiple_select") set("correct", form.correct.includes(id) ? form.correct.filter((x) => x !== id) : [...form.correct, id]);
    else set("correct", [id]);
  }

  function addOption(after?: number) {
    const opt: Option = { id: nextOptionId(form.options), text: "", ...(isScale && { value: Math.max(-1, ...form.options.map((o) => o.value ?? 0)) + 1 }) };
    const options = [...form.options];
    const at = after === undefined ? options.length : after + 1;
    options.splice(at, 0, opt);
    focusOption.current = at;
    set("options", options);
  }

  async function uploadMedia(file: File) {
    const data = new FormData(); data.append("file", file);
    const res = await api.post("/media", data, { headers: { "Content-Type": "multipart/form-data" } });
    setForm({ ...form, media_file_id: res.data.id, media_mime_type: res.data.mime_type });
  }

  const pickable = QUESTION_TYPES.filter((t) => t.pickable || t.value === form.type);

  return (
    <div
      className="rounded-xl border-2 border-amber-300 bg-white p-4 space-y-4 shadow-sm"
      onKeyDown={(e) => {
        if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); onSave(false); }
        if (e.key === "Escape") { e.preventDefault(); onCancel(); }
      }}
    >
      <div className="flex flex-wrap gap-1.5">
        {pickable.map((t) => (
          <button key={t.value} type="button" onClick={() => changeType(t.value)} title={t.hint}
            className={`px-2.5 py-1 rounded-full text-xs font-semibold border transition ${form.type === t.value ? "bg-gray-900 text-white border-gray-900" : "bg-white text-gray-600 border-gray-200 hover:border-gray-400"}`}>
            <span className="mr-1 opacity-70">{t.icon}</span>{t.label}
          </button>
        ))}
      </div>

      {form.type !== "divider" ? (
        <div>
          <RichTextEditor key={editorKey} value={form.prompt_json} onChange={(json) => set("prompt_json", json)}
            placeholder={form.type === "passage" ? tr("The text to read…") : tr("Type the question…")} />
        </div>
      ) : (
        <p className="text-sm text-gray-500">{tr("A section break shows a line between questions. Use sections (below) for titled groups.")}</p>
      )}

      {isMedia && (
        <div className="text-sm">
          <p className="label">{form.type === "audio_prompt" ? tr("Audio file") : tr("Video file")}</p>
          {form.media_file_id && <p className="text-xs text-green-700 mb-1">{"✓ "}{tr("Attached ({0})", form.media_mime_type)}</p>}
          <input type="file" accept={form.type === "audio_prompt" ? "audio/*" : "video/*"} className="text-sm"
            onChange={async (e) => { const f = e.target.files?.[0]; if (f) { try { await uploadMedia(f); } catch { /* shown below */ } } }} />
        </div>
      )}

      {isScale && (
        <div className="flex flex-wrap items-center gap-1.5 text-xs">
          <span className="text-gray-500 mr-1">{tr("Ready-made answers:")}</span>
          {SCALE_SETS.map((s) => (
            <button key={s.label} type="button" onClick={() => set("options", scaleOptions(s))}
              className="px-2.5 py-1 rounded-full border border-gray-200 bg-white font-semibold text-gray-600 hover:border-gray-400">{s.label}</button>
          ))}
        </div>
      )}
      {(isChoice || isScale) && (
        <div>
          <p className="text-xs text-gray-500 mb-2">
            {isScale ? tr("Nobody is wrong here. The number is what each answer adds; only you see it.") : form.type === "multiple_select" ? tr("Tick every right answer.") : tr("Click the circle next to the right answer.")}
            <span className="text-gray-400">{" "}{tr("Press Enter in an answer to add another.")}</span>
          </p>
          <div className="space-y-1.5">
            {form.options.map((opt, i) => {
              const ok = form.correct.includes(opt.id);
              return (
                <div key={opt.id} className={`flex items-center gap-2 rounded-lg border px-2 py-1 transition ${ok ? "border-green-400 bg-green-50" : "border-gray-200"}`}>
                  {!isScale && <button type="button" onClick={() => toggleCorrect(opt.id)}
                    title={ok ? tr("Right answer") : tr("Mark as right answer")}
                    aria-label={tr("Mark answer {0} as correct", String.fromCharCode(65 + i))}
                    className={`w-6 h-6 shrink-0 flex items-center justify-center border-2 transition ${form.type === "multiple_select" ? "rounded-md" : "rounded-full"} ${ok ? "border-green-500 bg-green-500 text-white" : "border-gray-300 text-transparent hover:border-green-400 hover:text-green-300"}`}>
                    ✓
                  </button>}
                  <span className="w-5 text-xs font-bold text-gray-400 text-center">{String.fromCharCode(65 + i)}</span>
                  <input
                    ref={(el) => { optionRefs.current[i] = el; }}
                    value={opt.text}
                    onChange={(e) => { const o = [...form.options]; o[i] = { ...o[i], text: e.target.value }; set("options", o); }}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" && !e.ctrlKey && !e.metaKey) { e.preventDefault(); addOption(i); }
                      if (e.key === "Backspace" && !opt.text && form.options.length > 2) {
                        e.preventDefault();
                        focusOption.current = Math.max(0, i - 1);
                        setForm({ ...form, options: form.options.filter((_, j) => j !== i), correct: form.correct.filter((c) => c !== opt.id) });
                      }
                    }}
                    placeholder={tr("Answer {0}", String.fromCharCode(65 + i))}
                    className="flex-1 min-w-0 bg-transparent text-sm py-1 focus:outline-none"
                  />
                  {isScale && <input type="number" min={-1000} max={1000} value={opt.value ?? ""} placeholder="—" title={opt.value == null ? tr("Doesn't count") : undefined} aria-label={tr("Number for answer {0}", String.fromCharCode(65 + i))}
                    onChange={(e) => { const o = [...form.options]; o[i] = { ...o[i], value: e.target.value === "" ? null : parseInt(e.target.value) || 0 }; set("options", o); }}
                    className="w-16 h-8 border border-gray-300 rounded-lg text-center text-sm tabular-nums" />}
                  {form.options.length > 2 && (
                    <button type="button" onClick={() => setForm({ ...form, options: form.options.filter((_, j) => j !== i), correct: form.correct.filter((c) => c !== opt.id) })}
                      className="text-gray-300 hover:text-red-500 px-1" aria-label={tr("Remove answer")}>✕</button>
                  )}
                </div>
              );
            })}
          </div>
          {form.options.length < 26 && <button type="button" onClick={() => addOption()} className="mt-2 text-xs font-semibold text-amber-700 hover:underline">{"＋ "}{tr("Add answer")}</button>}
          {isScale && <button type="button" className="mt-2 ml-4 text-xs font-semibold text-gray-500 hover:text-amber-700"
            title={tr("For a sentence that says the opposite, like “I never get tired”")}
            onClick={() => { const v = form.options.filter((o) => o.value != null).map((o) => o.value).reverse(); set("options", form.options.map((o) => (o.value == null ? o : { ...o, value: v.shift() }))); }}>{"⇅ "}{tr("Reverse the numbers")}</button>}
          {isScale && form.options.every((o) => o.value != null) && <button type="button" className="mt-2 ml-4 text-xs font-semibold text-gray-500 hover:text-amber-700"
            title={tr("For people who haven't seen it. It isn't counted in the average.")}
            onClick={() => set("options", [...form.options.filter((o) => o.text.trim()), { id: nextOptionId(form.options), text: tr("I can't tell"), value: null }])}>{"＋ "}{tr("“I can't tell”")}</button>}
          {isScale && form.options.some((o) => o.value == null) && <p className="text-xs text-gray-500 mt-2">{form.options.every((o) => o.value == null) ? tr("No numbers: it only shows how many chose each answer, like “How old are you?”.") : tr("An answer without a number isn't counted in the average.")}</p>}
          {isScale && form.options.length > 5 && <p className="text-xs text-gray-500 mt-2">{tr("On paper, answer sheets read up to 5 answers.")}</p>}
        </div>
      )}
      {isScale && (
        <div>
          <label className="label" htmlFor="area">{tr("Adds up to")}{" "}<span className="font-normal text-gray-400">{tr("optional")}</span></label>
          <input id="area" value={form.area} maxLength={80} onChange={(e) => set("area", e.target.value)} className="input w-full max-w-sm" placeholder={tr("e.g. Teamwork, Anxiety, Service")} />
          <p className="text-xs text-gray-400 mt-1">{tr("Questions with the same word here are added together, one total for each person. People answering don't see it.")}</p>
        </div>
      )}

      {form.type === "true_false" && (
        <div>
          <p className="text-xs text-gray-500 mb-2">{tr("Which is right?")}</p>
          <div className="grid grid-cols-2 gap-2 max-w-sm">
            {["true", "false"].map((v) => (
              <button key={v} type="button" onClick={() => set("correct", [v])}
                className={`py-2.5 rounded-lg border-2 text-sm font-semibold transition ${form.correct[0] === v ? "border-green-500 bg-green-50 text-green-800" : "border-gray-200 text-gray-600 hover:border-gray-300"}`}>
                {form.correct[0] === v && "✓ "}{v === "true" ? tr("True") : tr("False")}
              </button>
            ))}
          </div>
        </div>
      )}

      {form.type === "short_text" && (
        <div>
          <label className="label" htmlFor="accepted">{tr("Accepted answers, one per line")}</label>
          <textarea id="accepted" rows={Math.max(2, form.correct.length)} value={form.correct.join("\n")} onChange={(e) => set("correct", e.target.value ? e.target.value.split("\n") : [])}
            className="input w-full max-w-sm" placeholder={tr("e.g. Quito")} />
          <p className="text-xs text-gray-400 mt-1">{tr("Capitals, extra spaces and a final full stop don't matter. Leave empty to grade each answer yourself.")}</p>
          <Toggle checked={form.ignoreAccents} onChange={(v) => set("ignoreAccents", v)} label={tr("Accents don't matter")} hint={tr("“Cuenca” and “cuénca” count the same. Turn it off for a spelling test.")} />
        </div>
      )}
      {form.type === "long_text" && (
        <p className="text-xs text-gray-500 bg-gray-50 rounded-lg px-3 py-2">{form.points ? tr("People write freely. You'll grade their answers on the Results page. With 0 points it's a comment: nothing to grade.") : tr("A comment: people write freely and nobody has to grade it.")}</p>
      )}

      {isGraded(form.type) && (
        <div className="flex items-end gap-4 flex-wrap">
          <div>
            <label className="label">{tr("Points")}</label>
            <div className="flex items-center">
              <button type="button" onClick={() => set("points", Math.max(minPoints, form.points - 1))} className="w-8 h-9 border border-gray-300 rounded-l-lg text-gray-500 hover:bg-gray-50">−</button>
              <input type="number" min={minPoints} value={form.points} aria-label={tr("Points")} onChange={(e) => set("points", Math.max(minPoints, parseInt(e.target.value) || minPoints))}
                className="w-12 h-9 border-y border-gray-300 text-center text-sm focus:outline-none" />
              <button type="button" onClick={() => set("points", form.points + 1)} className="w-8 h-9 border border-gray-300 rounded-r-lg text-gray-500 hover:bg-gray-50">+</button>
            </div>
          </div>
          <div className="flex-1 min-w-[12rem]">
            <label className="label">{tr("Tags")}{" "}<span className="font-normal text-gray-400">{tr("optional")}</span></label>
            <input value={form.tags} onChange={(e) => set("tags", e.target.value)} className="input w-full" placeholder={tr("grammar, chapter 3")} />
            {isGraded(form.type, form.points) && <p className="text-xs text-gray-400 mt-1">{tr("Questions with the same tag get a score of their own in Results.")}</p>}
          </div>
        </div>
      )}

      {isGraded(form.type) && (form.showExplanation ? (
        <div>
          <label className="label">{tr("Explanation")}{" "}<span className="font-normal text-gray-400">{tr("shown after answering, when feedback is on")}</span></label>
          <RichTextEditor key={editorKey + 1000} value={form.explanation_json} onChange={(json) => set("explanation_json", json)} placeholder={tr("Why this is the right answer…")} />
        </div>
      ) : (
        <button type="button" onClick={() => set("showExplanation", true)} className="text-xs text-gray-500 hover:text-amber-700">{"＋ "}{tr("Add an explanation")}</button>
      ))}

      {error && <p className="text-sm text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">{error}</p>}

      <div className="flex items-center justify-between pt-1 border-t border-gray-100">
        <span className="text-xs text-gray-400 pt-3">{tr("Ctrl+Enter to save · Esc to cancel")}</span>
        <div className="flex items-center gap-2 pt-3">
          <button type="button" onClick={onCancel} className="btn-ghost px-2">{tr("Cancel")}</button>
          {!form.editingId && <button type="button" onClick={() => onSave(true)} disabled={saving} className="btn-outline">{tr("Save & add another")}</button>}
          <button type="button" onClick={() => onSave(false)} disabled={saving} className="btn-primary">{saving ? tr("Saving…") : tr("Save question")}</button>
        </div>
      </div>
    </div>
  );
}

function validate(form: QForm): string {
  const prompt = tiptapToText(form.prompt_json).trim();
  const hasImage = JSON.stringify(form.prompt_json ?? {}).includes('"image"');
  if (form.type !== "divider" && !prompt && !hasImage && !["audio_prompt", "video_prompt"].includes(form.type))
    return form.type === "passage" ? tr("Write the passage first.") : tr("Write the question first.");
  if (CHOICE_TYPES.includes(form.type)) {
    const filled = form.options.filter((o) => o.text.trim());
    if (filled.length < 2) return tr("Give at least two answers to choose from.");
    const right = form.correct.filter((id) => filled.some((o) => o.id === id));
    if (!right.length) return form.type === "multiple_select" ? tr("Tick at least one right answer.") : tr("Mark the right answer — click its circle.");
  }
  if (form.type === "scale" && form.options.filter((o) => o.text.trim()).length < 2) return tr("Give at least two answers to choose from.");
  if (form.type === "true_false" && !form.correct.length) return tr("Choose whether the answer is True or False.");
  return "";
}

// ── Main component ────────────────────────────────────────────────────────────

export default function TestForm({ testId }: { testId?: string }) {
  const router = useRouter();
  const toast = useToast();
  const [id, setId] = useState<string | undefined>(testId);
  const [loaded, setLoaded] = useState(!testId);
  const [loadError, setLoadError] = useState("");
  const [settings, setSettings] = useState<Settings>(defaultSettings);
  const [blocks, setBlocks] = useState<Block[]>([emptyBlock()]);
  const [meta, setMeta] = useState<{ published_at: string | null; link_token: string | null }>({ published_at: null, link_token: null });
  const [tab, setTabState] = useState<Tab>("questions");
  const [gradeFirst, setGradeFirst] = useState(false);
  const [toGrade, setToGrade] = useState(0);
  const [liveSeconds, setLiveSeconds] = useState(20);
  const [liveBusy, setLiveBusy] = useState(false);
  const [closing, setClosing] = useState(false);
  const [activity, setActivity] = useState<Activity | null>(null);
  const [saveState, setSaveState] = useState<SaveState>("idle");
  const [saveError, setSaveError] = useState("");
  const [preview, setPreview] = useState(false);
  const [askFlashcards, setAskFlashcards] = useState(false);
  const [publishing, setPublishing] = useState(false);

  const [qForm, setQForm] = useState<QForm | null>(null);
  const [qSaving, setQSaving] = useState(false);
  const [qError, setQError] = useState("");
  const [editorKey, setEditorKey] = useState(0);
  const formRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLInputElement>(null);
  const importRef = useRef<HTMLInputElement>(null);
  const [importing, setImporting] = useState(false);
  const [pasting, setPasting] = useState(false);

  // Latest state for the save routine (it runs from timers and key handlers)
  const latest = useRef({ settings, blocks, id });
  useLayoutEffect(() => { latest.current = { settings, blocks, id }; });
  const [changeTick, setChangeTick] = useState(0);
  const saving = useRef<Promise<boolean> | null>(null);
  const again = useRef(false);

  const touch = useCallback(() => setChangeTick((t) => t + 1), []);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  // ── Tabs ─────────────────────────────────────────────────────────────────

  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    let t = q.get("tab") as string | null;
    if (t === "assign") t = "share"; // links from before the rename
    if (t && TABS.some((x) => x.key === t) && testId) setTabState(t as Tab);
    setGradeFirst(q.get("grade") === "1");
  }, [testId]);

  function setTab(t: Tab) {
    setTabState(t);
    const base = window.location.pathname;
    window.history.replaceState(null, "", `${base}?tab=${t}`);
    window.scrollTo({ top: 0 });
  }

  // Activity (handed in, to grade, live games) for Overview and the Results badge
  useEffect(() => {
    if (!id) return;
    api.get("/tests")
      .then((r) => {
        const row = r.data.find((o: any) => o.id === id);
        if (row) { setActivity(row); setToGrade(row.awaiting_review_count ?? 0); }
      })
      .catch(() => {});
  }, [id, tab]);

  // ── Load ─────────────────────────────────────────────────────────────────

  useEffect(() => {
    if (!testId) { setTimeout(() => titleRef.current?.focus(), 50); return; }
    api.get(`/tests/${testId}`).then((r) => {
      const t = r.data;
      setSettings({
        title: t.title, description: t.description ?? "", mode: t.mode, access: t.access,
        time_limit_minutes: t.time_limit_minutes ?? "", allow_multiple_attempts: t.allow_multiple_attempts,
        max_attempts: t.max_attempts ?? "", randomize_questions: t.randomize_questions,
        randomize_options: t.randomize_options, show_score: t.show_score,
        show_correct_answers: t.show_correct_answers, passing_score_pct: t.passing_score_pct ?? "",
        multiple_select_scoring: t.multiple_select_scoring, draw_count: t.draw_count ?? "",
        available_from: toLocalInput(t.available_from),
        available_until: toLocalInput(t.available_until),
        practice_enabled: t.practice_enabled ?? false,
        flashcards: t.flashcards ?? true,
      });
      setMeta({ published_at: t.published_at, link_token: t.link_token });
      setBlocks(t.blocks.length
        ? t.blocks.map((b: any) => ({
            key: newKey(), title: b.title ?? "", context_json: b.context_json ?? null,
            questions: b.questions.filter((bq: any) => bq.question).map((bq: any) => ({ question_id: bq.question_id, data: bq.question })),
          }))
        : [emptyBlock()]);
      const hasQuestions = t.blocks.some((b: any) => b.questions.length);
      if (!new URLSearchParams(window.location.search).get("tab")) setTabState(hasQuestions ? "overview" : "questions");
      setLoaded(true);
    }).catch((e) => setLoadError(e?.response?.status === 404 ? tr("This test doesn't exist any more — it may have been deleted.") : tr("Could not load the test. Check your connection and reload.")));
  }, [testId]);

  // ── Save ─────────────────────────────────────────────────────────────────

  const saveNow = useCallback(async (): Promise<boolean> => {
    if (saving.current) { again.current = true; return saving.current; }
    const { settings: s, blocks: bl, id: currentId } = latest.current;
    if (!s.title.trim()) { setSaveState("needs-title"); return false; }
    const run = (async () => {
      setSaveState("saving");
      const num = (v: string | number) => (v === "" || v === null ? null : parseInt(String(v), 10));
      const draw = num(s.draw_count);
      const payload = {
        ...s, title: s.title.trim(),
        time_limit_minutes: num(s.time_limit_minutes),
        max_attempts: s.allow_multiple_attempts ? num(s.max_attempts) : null,
        passing_score_pct: num(s.passing_score_pct),
        draw_count: draw,
        randomize_questions: draw ? false : s.randomize_questions,
        // The box holds local time; the server needs the exact moment
        available_from: s.available_from ? new Date(s.available_from).toISOString() : null,
        available_until: s.available_until ? new Date(s.available_until).toISOString() : null,
        blocks: bl.map((b, i) => ({
          title: b.title || null, context_json: b.context_json || null, order: i,
          questions: b.questions.map((q, j) => ({ question_id: q.question_id, order: j })),
        })),
      };
      try {
        if (currentId) {
          const r = await api.put(`/tests/${currentId}`, payload);
          setMeta({ published_at: r.data.published_at, link_token: r.data.link_token });
        } else {
          const r = await api.post("/tests", payload);
          latest.current.id = r.data.id;
          setId(r.data.id);
          // Stay on this screen; just give it its real address.
          window.history.replaceState(null, "", `/tests/${r.data.id}`);
        }
        setSaveState("saved"); setSaveError("");
        return true;
      } catch (e: any) {
        const d = e?.response?.data?.detail;
        setSaveError(typeof d === "string" ? d : tr("Check your connection."));
        setSaveState("error");
        return false;
      }
    })();
    saving.current = run;
    const ok = await run;
    saving.current = null;
    if (again.current) { again.current = false; return saveNow(); }
    return ok;
  }, []);

  // Autosave shortly after each change
  useEffect(() => {
    if (!changeTick) return;
    if (!latest.current.settings.title.trim()) { setSaveState("needs-title"); return; }
    setSaveState("dirty");
    const t = setTimeout(() => { saveNow(); }, 800);
    return () => clearTimeout(t);
  }, [changeTick, saveNow]);

  const pending = saveState === "dirty" || saveState === "saving" || saveState === "error";

  // Warn when closing the tab with a save pending
  useEffect(() => {
    if (!pending) return;
    const h = (e: BeforeUnloadEvent) => { e.preventDefault(); };
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [pending]);

  // In-app links (sidebar, ← Tests): finish saving first
  useEffect(() => {
    if (!pending) return;
    async function onClick(e: MouseEvent) {
      const a = (e.target as HTMLElement).closest("a[href]") as HTMLAnchorElement | null;
      if (!a || a.target === "_blank" || e.metaKey || e.ctrlKey) return;
      const href = a.getAttribute("href") ?? "";
      if (!href.startsWith("/")) return;
      e.preventDefault(); e.stopPropagation();
      const ok = await saveNow();
      if (ok || window.confirm(tr("Your latest changes could not be saved. Leave anyway and lose them?"))) router.push(href);
    }
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [pending, saveNow, router]);

  // Ctrl+S save · N new question · ? shortcuts
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
        e.preventDefault();
        saveNow().then((ok) => ok && toast(tr("Saved")));
        return;
      }
      if (isTyping(e) || e.ctrlKey || e.metaKey || e.altKey || qForm || preview) return;
      if (e.key === "n" || e.key === "N") { e.preventDefault(); setTab("questions"); openNew(blocks.length - 1); }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }); // re-bound each render: reads current qForm/blocks

  function setField<K extends keyof Settings>(key: K, value: Settings[K]) {
    setSettings((s) => ({ ...s, [key]: value }));
    touch();
  }

  /** Turning the practice app on always asks this first: nobody notices a switch. */
  function publishPractice(flashcards: boolean) {
    setSettings((s) => ({ ...s, practice_enabled: true, flashcards }));
    setAskFlashcards(false);
    touch();
  }

  function updateBlocks(fn: (prev: Block[]) => Block[]) {
    setBlocks(fn);
    touch();
  }

  // ── Questions ────────────────────────────────────────────────────────────

  function scrollToForm() {
    setTimeout(() => formRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" }), 60);
  }

  function openNew(blockIdx: number, type = "multiple_choice") {
    setQError(""); setEditorKey((k) => k + 1);
    setQForm(emptyForm(blockIdx, type));
    scrollToForm();
  }

  function openEdit(blockIdx: number, q: QuestionData) {
    setQError(""); setEditorKey((k) => k + 1);
    setQForm(questionToForm(blockIdx, q));
    scrollToForm();
  }

  async function saveQuestion(addAnother: boolean) {
    if (!qForm) return;
    const problem = validate(qForm);
    if (problem) { setQError(problem); return; }
    setQSaving(true); setQError("");
    const f = qForm;
    const payload: any = {
      type: f.type, prompt_json: f.prompt_json, points: f.points,
      tags: f.tags.split(",").map((t) => t.trim()).filter(Boolean),
      explanation_json: f.explanation_json || undefined,
    };
    if (CHOICE_TYPES.includes(f.type)) {
      const opts = f.options.filter((o) => o.text.trim());
      payload.options = opts;
      const right = f.correct.filter((c) => opts.some((o) => o.id === c));
      payload.correct_answer = f.type === "multiple_select" ? right : right[0] ?? null;
    } else if (f.type === "scale") {
      const opts = f.options.filter((o) => o.text.trim());
      payload.options = opts.map(({ id: oid, text }) => ({ id: oid, text }));
      payload.correct_answer = { area: f.area.trim(), values: Object.fromEntries(opts.filter((o) => o.value != null).map((o) => [o.id, o.value])) };
      payload.points = 1; payload.explanation_json = undefined;
    } else if (f.type === "true_false") {
      payload.options = [{ id: "true", text: "True" }, { id: "false", text: "False" }];
      payload.correct_answer = f.correct[0] ?? null;
    } else if (f.type === "short_text") {
      const [text, ...also] = f.correct.map((x) => x.trim()).filter(Boolean);
      payload.correct_answer = text ? { text, ...(also.length && { also }), ...(f.ignoreAccents && { ignore_accents: true }) } : null;
    } else if (["audio_prompt", "video_prompt"].includes(f.type) && f.media_file_id) {
      payload.media_ref = { media_file_id: f.media_file_id, mime_type: f.media_mime_type };
    }
    try {
      if (f.editingId) {
        const res = await api.put(`/questions/${f.editingId}`, payload);
        if (res.data.regraded) toast(tr("Grades corrected for {0}", plural(res.data.regraded, "person", "people")));
        updateBlocks((prev) => prev.map((b, i) => i !== f.blockIdx ? b : {
          ...b, questions: b.questions.map((q) => q.question_id === f.editingId ? { ...q, data: res.data } : q),
        }));
      } else {
        const res = await api.post("/questions", payload);
        updateBlocks((prev) => prev.map((b, i) => i !== f.blockIdx ? b : {
          ...b, questions: [...b.questions, { question_id: res.data.id, data: res.data }],
        }));
      }
      if (addAnother) { setEditorKey((k) => k + 1); setQForm({ ...emptyForm(f.blockIdx, f.type), points: f.points, ...(f.type === "scale" && { options: f.options, area: f.area }) }); scrollToForm(); }
      else setQForm(null);
    } catch (e: any) {
      const d = e?.response?.data?.detail;
      setQError(typeof d === "string" ? d : tr("Could not save the question. Check your connection and try again."));
    } finally { setQSaving(false); }
  }

  function removeQuestion(blockIdx: number, qId: string) {
    const block = blocks[blockIdx];
    const at = block.questions.findIndex((q) => q.question_id === qId);
    const removed = block.questions[at];
    if (qForm?.editingId === qId) setQForm(null);
    updateBlocks((prev) => prev.map((b, i) => i !== blockIdx ? b : { ...b, questions: b.questions.filter((q) => q.question_id !== qId) }));
    toast(tr("Question removed"), "success", {
      action: {
        label: tr("Undo"),
        run: () => updateBlocks((prev) => prev.map((b) => b.key !== block.key ? b : {
          ...b, questions: [...b.questions.slice(0, at), removed, ...b.questions.slice(at)],
        })),
      },
    });
  }

  async function duplicateQuestion(blockIdx: number, q: QuestionData) {
    try {
      const payload: any = { type: q.type, prompt_json: q.prompt_json, points: q.points, tags: q.tags, explanation_json: q.explanation_json || undefined };
      if (Array.isArray(q.options_json)) { payload.options = q.options_json.map((o: any) => ({ id: String(o.id), text: optionText(o) })); payload.correct_answer = q.correct_answer ?? null; }
      if (q.type === "short_text") payload.correct_answer = q.correct_answer?.text ? q.correct_answer : null;
      if (["audio_prompt", "video_prompt"].includes(q.type) && !Array.isArray(q.options_json)) payload.media_ref = q.options_json;
      const res = await api.post("/questions", payload);
      updateBlocks((prev) => prev.map((b, i) => {
        if (i !== blockIdx) return b;
        const at = b.questions.findIndex((x) => x.question_id === q.id) + 1;
        const qs = [...b.questions]; qs.splice(at, 0, { question_id: res.data.id, data: res.data });
        return { ...b, questions: qs };
      }));
      toast(tr("Question duplicated"));
    } catch { toast(tr("Could not duplicate the question"), "error"); }
  }

  function removeBlock(i: number) {
    const removed = blocks[i];
    if (qForm?.blockIdx === i) setQForm(null);
    updateBlocks((prev) => prev.filter((_, j) => j !== i));
    toast(tr("Section removed{0}", removed.questions.length ? tr(" with {0}", plural(removed.questions.length, "question")) : ""), "success", {
      action: { label: tr("Undo"), run: () => updateBlocks((prev) => [...prev.slice(0, i), removed, ...prev.slice(i)]) },
    });
  }

  function onBlockDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    setQForm(null);
    updateBlocks((prev) => {
      const from = prev.findIndex((b) => b.key === active.id);
      const to = prev.findIndex((b) => b.key === over.id);
      return from < 0 || to < 0 ? prev : arrayMove(prev, from, to);
    });
  }

  function onQuestionDragEnd(blockIdx: number, e: DragEndEvent) {
    const { active, over } = e;
    if (!over || active.id === over.id) return;
    updateBlocks((prev) => prev.map((b, i) => {
      if (i !== blockIdx) return b;
      const from = b.questions.findIndex((q) => q.question_id === active.id);
      const to = b.questions.findIndex((q) => q.question_id === over.id);
      return from < 0 || to < 0 ? b : { ...b, questions: arrayMove(b.questions, from, to) };
    }));
  }

  async function importQuestions(file: File) {
    setImporting(true);
    try {
      let json;
      try { json = JSON.parse(await file.text()); } catch { throw new Error(tr("{0} isn't a valid JSON file.", file.name)); }
      const res = await api.post("/questions/bulk-import", json);
      const created: QuestionData[] = await Promise.all(res.data.question_ids.map((qid: string) => api.get(`/questions/${qid}`).then((r) => r.data)));
      const target = blocks.length - 1;
      updateBlocks((prev) => prev.map((b, i) => i !== target ? b : {
        ...b, questions: [...b.questions, ...created.filter((q) => !b.questions.some((x) => x.question_id === q.id)).map((q) => ({ question_id: q.id, data: q }))],
      }));
      toast(tr("Added {0}", plural(res.data.created, "question")));
    } catch (e: any) {
      const d = e?.response?.data?.detail;
      toast(typeof d === "string" ? d : e?.message ?? tr("Import failed"), "error");
    } finally { setImporting(false); }
  }

  async function addPasted(list: object[]) {
    try {
      const res = await api.post("/questions/bulk-import", { questions: list });
      const created: QuestionData[] = [];
      for (const qid of res.data.question_ids) created.push((await api.get(`/questions/${qid}`)).data);
      const target = blocks.length - 1;
      updateBlocks((prev) => prev.map((b, i) => i !== target ? b : { ...b, questions: [...b.questions, ...created.map((q) => ({ question_id: q.id, data: q }))] }));
      setPasting(false);
      toast(tr("Added {0}", plural(created.length, "question")));
    } catch (e: any) { toast(e?.response?.data?.detail ?? tr("Could not add the questions"), "error"); }
  }

  // ── Publish / preview ────────────────────────────────────────────────────

  async function publish() {
    setPublishing(true);
    try {
      if (!(await saveNow())) return;
      const r = await api.post(`/tests/${latest.current.id}/publish`);
      setMeta({ published_at: r.data.published_at, link_token: r.data.link_token });
      toast(tr("Open — people can take it now"));
    } catch (e: any) { toast(e?.response?.data?.detail ?? tr("Could not open the test"), "error"); }
    finally { setPublishing(false); }
  }

  async function closeToStudents() {
    setClosing(true);
    try {
      const r = await api.post(`/tests/${latest.current.id}/unpublish`);
      setMeta({ published_at: r.data.published_at, link_token: r.data.link_token });
      toast(tr("Closed — nobody new can start it"), "success", { action: { label: tr("Undo"), run: () => publish() } });
    } catch (e: any) { toast(e?.response?.data?.detail ?? tr("Could not close the test"), "error"); }
    finally { setClosing(false); }
  }

  async function startLive() {
    setLiveBusy(true);
    // Open the tab now (in the click) so the popup blocker allows it, then point it at the game.
    const win = window.open("about:blank", "_blank");
    try {
      if (!(await saveNow())) { win?.close(); return; }
      const r = await api.post("/live/games", { test_id: latest.current.id, time_limit_seconds: liveSeconds });
      const url = `/live/${r.data.game_id}/host`;
      if (win) win.location.href = url; else window.location.href = url;
    } catch (e: any) {
      win?.close();
      toast(e?.response?.data?.detail ?? tr("Could not start the live game"), "error");
    } finally { setLiveBusy(false); }
  }

  async function duplicateTest() {
    if (!(await saveNow())) return;
    try {
      const r = await api.post(`/tests/${latest.current.id}/clone`);
      toast(tr("Made a copy of “{0}”", settings.title), "success", { action: { label: tr("Open it"), run: () => router.push(`/tests/${r.data.id}`) } });
    } catch (e: any) { toast(e?.response?.data?.detail ?? tr("Could not duplicate"), "error"); }
  }

  async function downloadTest(what: "backup" | "app") {
    if (!(await saveNow())) return;
    try {
      const res = await api.get(`/tests/${latest.current.id}/export`, { responseType: "blob" });
      const isZip = String(res.headers["content-type"]).includes("zip");
      download(res.data, `quizbuilder_${slug(settings.title)}.${isZip ? "zip" : "json"}`);
      toast(what === "app" ? tr("Downloaded — send it to anyone who has the app") : tr("Backup downloaded"));
    } catch { toast(tr("Download failed"), "error"); }
  }

  async function deleteTest() {
    const testIdNow = latest.current.id;
    if (!testIdNow) return;
    try {
      await api.delete(`/tests/${testIdNow}`);
      toast(tr("Deleted “{0}”", settings.title), "success", {
        action: { label: tr("Undo"), run: async () => {
          try { await api.post(`/tests/${testIdNow}/restore`); router.push(`/tests/${testIdNow}`); }
          catch { toast(tr("Could not restore the test"), "error"); }
        } },
      });
      router.push("/tests");
    } catch (e: any) { toast(e?.response?.data?.detail ?? tr("Could not delete"), "error"); }
  }

  async function openPreview() {
    if (await saveNow()) setPreview(true);
  }

  // ── Render ───────────────────────────────────────────────────────────────

  if (loadError) return (
    <div className="card max-w-lg text-center py-10">
      <p className="text-gray-700 font-medium mb-4">{loadError}</p>
      <Link href="/tests" className="btn-primary">{tr("Back to tests")}</Link>
    </div>
  );
  if (!loaded) return (
    <div className="max-w-3xl space-y-3 animate-pulse">
      <div className="h-10 bg-gray-200 rounded-lg w-1/2" />
      <div className="h-24 bg-white rounded-xl border border-gray-200" />
      <div className="h-24 bg-white rounded-xl border border-gray-200" />
    </div>
  );

  const total = blocks.reduce((n, b) => n + b.questions.length, 0);
  const answerable = blocks.reduce((n, b) => n + b.questions.filter((q) => typeInfo(q.data.type).answerable).length, 0);
  const totalPoints = blocks.reduce((n, b) => n + b.questions.reduce((m, q) => m + (isGraded(q.data.type) ? q.data.points : 0), 0), 0);
  const playable = blocks.reduce((n, b) => n + b.questions.filter((q) => ["multiple_choice", "true_false"].includes(q.data.type)).length, 0);
  const simple = blocks.length === 1 && !blocks[0].title && !blocks[0].context_json;
  const published = !!meta.published_at;
  // A random selection takes whole sections; with a single section of loose questions, it takes questions
  const drawQuestions = blocks.length === 1 && answerable === total && total > 1;
  const drawMax = drawQuestions ? total : blocks.length;
  const drawCount = settings.draw_count === "" ? 0 : Number(settings.draw_count);
  // Each question's number, sections and passages not counted
  const numbers = new Map<string, number>();
  for (const b of blocks) for (const q of b.questions) if (typeInfo(q.data.type).answerable) numbers.set(q.question_id, numbers.size + 1);

  const statusText = {
    idle: published ? "" : "",
    dirty: tr("Unsaved changes"),
    saving: tr("Saving…"),
    saved: tr("✓ All changes saved"),
    error: tr("Couldn't save — {0}", saveError),
    "needs-title": tr("Give the test a title to save it"),
  }[saveState];

  return (
    <div className="pb-24">
      {/* Top bar */}
      <div className="sticky top-0 z-30 -mx-4 md:-mx-10 -mt-5 md:-mt-8 px-4 md:px-10 pt-3 md:pt-5 pb-0 bg-gray-50/85 backdrop-blur-xl border-b border-gray-200/80 mb-7">
       <div className="max-w-4xl">
        <div className="flex items-center gap-3">
          <Link href="/tests" className="inline-flex items-center gap-0.5 text-sm text-gray-500 hover:text-gray-900 shrink-0 rounded-lg px-2 py-1 -ml-2 hover:bg-white transition"><Icon name="back" className="w-4 h-4" /><span className="sr-only md:not-sr-only">{tr("Tests")}</span></Link>
          <input
            ref={titleRef}
            value={settings.title}
            onChange={(e) => setField("title", e.target.value)}
            placeholder={tr("Untitled test")}
            aria-label={tr("Test title")}
            className="flex-1 min-w-0 bg-transparent font-display text-xl md:text-2xl font-bold tracking-tight text-gray-900 placeholder:text-gray-300 focus:outline-none focus:bg-white rounded-lg px-2 py-1 -mx-2 border border-transparent focus:border-gray-200"
          />
          <span className={`text-xs shrink-0 ${saveState === "error" ? "text-red-600" : saveState === "needs-title" || saveState === "dirty" ? "text-amber-700" : "text-gray-400"}`}>
            {statusText}
            {saveState === "error" && <button onClick={() => saveNow()} className="ml-1.5 underline font-semibold">{tr("Retry")}</button>}
          </span>
          <button onClick={openPreview} disabled={!total} className="btn-outline shrink-0" title={tr("See it as they will")}><Icon name="eye" className="w-4 h-4" /><span className="sr-only sm:not-sr-only">{tr("Preview")}</span></button>
          {id && (
            <Menu button={() => <DotsButton />}>
              <MenuItem onClick={duplicateTest} label={tr("Duplicate")} />
              <MenuItem onClick={() => downloadTest("backup")} label={tr("Download a backup")} hint={tr(".json / .zip")} />
              <div className="border-t border-gray-100 my-1" />
              <MenuItem onClick={deleteTest} label={tr("Delete")} danger />
            </Menu>
          )}
        </div>
        <div className="flex mt-3 overflow-x-auto [scrollbar-width:none]">
          {TABS.map((t) => {
            const disabled = !id && t.key !== "questions";
            const badge =
              t.key === "questions" ? <span className="text-gray-400 font-normal">{total}</span>
              : t.key === "share" && published ? <span className="w-1.5 h-1.5 rounded-full bg-green-500" title={tr("Open now")} />
              : t.key === "results" && toGrade > 0 ? <span className="text-[10px] font-bold text-white px-1.5 leading-4 rounded-full shadow-glow" style={{ backgroundImage: "var(--honey)" }}>{toGrade}</span>
              : t.key === "practice" && settings.practice_enabled ? <span className="w-1.5 h-1.5 rounded-full bg-teal-500" title={tr("On the practice app")} />
              : null;
            return (
              <button key={t.key} onClick={() => setTab(t.key)} disabled={disabled}
                title={disabled ? tr("Give the test a title first") : t.hint}
                className={`relative flex items-center gap-1.5 px-2.5 pt-2 pb-3 text-sm font-medium whitespace-nowrap transition disabled:opacity-40 ${tab === t.key ? "text-gray-900" : "text-gray-500 hover:text-gray-900"}`}>
                <Icon name={t.icon} className={`w-4 h-4 hidden xl:block ${tab === t.key ? "text-amber-600" : "text-gray-400"}`} />{t.label}{badge}
                {tab === t.key && <span className="absolute left-2 right-2 -bottom-px h-[3px] rounded-t-full" style={{ backgroundImage: "var(--honey)" }} />}
              </button>
            );
          })}
        </div>
       </div>
      </div>
      <div className="max-w-4xl">

      {/* Questions tab */}
      {tab === "questions" && (
        <div className="space-y-4">
          {total > 0 && (
            <div className="flex items-center justify-between text-xs text-gray-500">
              <span>
                {plural(answerable, "question")}{totalPoints > 0 && ` · ${plural(totalPoints, "point")}`}
                {drawCount > 0 && <span className="text-amber-700">{" · "}{tr("each person gets {0}", plural(drawCount, "random section"))}</span>}
              </span>
              <span className="flex items-center gap-3">
                <button onClick={() => setPasting(true)} className="hover:text-amber-700">{tr("Paste questions")}</button>
                <button onClick={() => importRef.current?.click()} disabled={importing} className="hover:text-amber-700">{importing ? tr("Importing…") : tr("↑ Import questions (.json)")}</button>
              </span>
            </div>
          )}
          <input ref={importRef} type="file" accept=".json,application/json" className="hidden"
            onChange={(e) => { const f = e.target.files?.[0]; if (f) importQuestions(f); e.target.value = ""; }} />

          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={onBlockDragEnd}>
            <SortableContext items={blocks.map((b) => b.key)} strategy={verticalListSortingStrategy}>
              <div className="space-y-4">
                {blocks.map((block, bi) => (
                  <SortableItem key={block.key} id={block.key}>
                    {(handle) => (
                      <div className={simple ? "space-y-2" : "card space-y-3 border-l-4"} style={simple ? undefined : { borderLeftColor: BLOCK_COLORS[bi % BLOCK_COLORS.length] }}>
                        {!simple && (
                          <>
                            <div className="flex items-center gap-2">
                              <button {...handle} className="cursor-grab active:cursor-grabbing text-gray-300 hover:text-gray-500 text-lg leading-none px-0.5 select-none" title={tr("Drag to move this section")} aria-label={tr("Move section")}>⠿</button>
                              <input
                                value={block.title}
                                onChange={(e) => updateBlocks((prev) => prev.map((b, i) => i === bi ? { ...b, title: e.target.value } : b))}
                                placeholder={tr("Section {0} — title (optional)", bi + 1)}
                                className="flex-1 bg-transparent font-semibold text-gray-800 placeholder:text-gray-400 placeholder:font-normal focus:outline-none focus:bg-gray-50 rounded px-2 py-1"
                              />
                              <span className="text-xs text-gray-400 shrink-0">{plural(block.questions.length, "question")}</span>
                              {blocks.length > 1 && (
                                <button onClick={() => removeBlock(bi)} className="text-xs text-gray-400 hover:text-red-600 shrink-0 px-1" title={tr("Remove section")}>{tr("Remove")}</button>
                              )}
                            </div>
                            <SharedContextEditor
                              value={block.context_json}
                              onChange={(json) => updateBlocks((prev) => prev.map((b, i) => i === bi ? { ...b, context_json: json } : b))}
                              editorKey={block.key}
                              blockTitle={block.title}
                            />
                          </>
                        )}

                        {block.questions.length > 0 && (
                          <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={(e) => onQuestionDragEnd(bi, e)}>
                            <SortableContext items={block.questions.map((q) => q.question_id)} strategy={verticalListSortingStrategy}>
                              <div className="space-y-1.5">
                                {block.questions.map((bq) => {
                                  const info = typeInfo(bq.data.type);
                                  const n = numbers.get(bq.question_id);
                                  if (qForm?.editingId === bq.question_id) return (
                                    <div key={bq.question_id} ref={formRef}>
                                      <QuestionEditor form={qForm} setForm={setQForm} saving={qSaving} error={qError}
                                        onCancel={() => setQForm(null)} onSave={saveQuestion} editorKey={editorKey} />
                                    </div>
                                  );
                                  return (
                                    <SortableItem key={bq.question_id} id={bq.question_id}>
                                      {(qHandle) => (
                                        <div className="group flex items-center gap-2 bg-white border border-gray-200 rounded-lg pl-1 pr-2 py-2 hover:border-gray-300 hover:shadow-sm transition">
                                          <button {...qHandle} className="cursor-grab active:cursor-grabbing text-gray-300 hover:text-gray-500 px-1 select-none" title={tr("Drag to reorder")} aria-label={tr("Move question")}>⠿</button>
                                          <span className="w-6 text-right text-xs font-semibold text-gray-400 shrink-0">{info.answerable ? n : ""}</span>
                                          <button onClick={() => openEdit(bi, bq.data)} className="flex-1 min-w-0 text-left flex items-center gap-3">
                                            <span className="text-sm text-gray-800 truncate">{tiptapToText(bq.data.prompt_json).slice(0, 140) || <em className="text-gray-400">{info.label}</em>}</span>
                                          </button>
                                          <span className="text-[11px] text-gray-400 shrink-0 hidden md:inline">{info.icon} {info.label}</span>
                                          <span className={`text-[11px] shrink-0 max-w-[4.5rem] sm:max-w-none sm:w-24 truncate text-right ${answerSummary(bq.data) === tr("No answer set") ? "text-red-600 font-semibold" : "text-green-700"}`}>{answerSummary(bq.data)}</span>
                                          {isGraded(bq.data.type, bq.data.points) && <span className="text-[11px] text-gray-400 shrink-0 w-10 text-right hidden sm:inline">{plural(bq.data.points, "pt")}</span>}
                                          <span className="flex items-center gap-0.5 shrink-0 opacity-0 group-hover:opacity-100 focus-within:opacity-100 transition">
                                            <button onClick={() => duplicateQuestion(bi, bq.data)} className="text-gray-400 hover:text-gray-700 px-1.5 py-0.5 rounded hover:bg-gray-100 text-sm" title={tr("Duplicate")}>⧉</button>
                                            <button onClick={() => removeQuestion(bi, bq.question_id)} className="text-gray-400 hover:text-red-600 px-1.5 py-0.5 rounded hover:bg-red-50 text-sm" title={tr("Remove")}>✕</button>
                                          </span>
                                        </div>
                                      )}
                                    </SortableItem>
                                  );
                                })}
                              </div>
                            </SortableContext>
                          </DndContext>
                        )}

                        {qForm && !qForm.editingId && qForm.blockIdx === bi ? (
                          <div ref={formRef}>
                            <QuestionEditor form={qForm} setForm={setQForm} saving={qSaving} error={qError}
                              onCancel={() => setQForm(null)} onSave={saveQuestion} editorKey={editorKey} />
                          </div>
                        ) : total === 0 && bi === 0 ? (
                          <div className="text-center py-10 border-2 border-dashed border-gray-200 rounded-2xl bg-white">
                            <p className="text-gray-800 font-semibold mb-1">{tr("Add your first question")}</p>
                            <p className="text-sm text-gray-500 mb-4">{tr("Pick a kind — you can change it later.")}</p>
                            <div className="flex flex-wrap justify-center gap-2 px-6">
                              {QUESTION_TYPES.filter((t) => t.pickable).map((t) => (
                                <button key={t.value} onClick={() => openNew(bi, t.value)}
                                  className="px-3 py-2 rounded-lg border border-gray-200 bg-white hover:border-amber-400 hover:bg-amber-50 text-left transition">
                                  <span className="block text-sm font-semibold text-gray-800"><span className="opacity-60 mr-1">{t.icon}</span>{t.label}</span>
                                  <span className="block text-[11px] text-gray-500">{t.hint}</span>
                                </button>
                              ))}
                            </div>
                            <p className="text-xs text-gray-400 mt-4">
                              <button onClick={() => setPasting(true)} className="btn-outline mb-3">{tr("Paste a whole test from Word or a PDF")}</button><br />{tr("Have them in a file?")}{" "}<button onClick={() => importRef.current?.click()} className="text-amber-700 hover:underline">{tr("Import questions (.json)")}</button>
                            </p>
                          </div>
                        ) : (
                          <button onClick={() => openNew(bi)} className="w-full text-left text-sm font-semibold text-amber-700 hover:text-amber-800 hover:bg-amber-50 rounded-lg px-3 py-2 border border-dashed border-gray-300 hover:border-amber-400 transition">{"＋ "}{tr("Add question{0}", !simple && tr(" to this section"))} <span className="text-xs font-normal text-gray-400 ml-1">N</span>
                          </button>
                        )}
                      </div>
                    )}
                  </SortableItem>
                ))}
              </div>
            </SortableContext>
          </DndContext>

          {total > 0 && (
            <div className="flex items-center gap-3 text-xs text-gray-500">
              <button onClick={() => updateBlocks((prev) => [...prev, emptyBlock()])} className="font-semibold text-gray-600 hover:text-amber-700 whitespace-nowrap">{"＋ "}{tr("Add section")}</button>
              {simple && <span className="text-gray-400">{tr("Sections group questions — for example a reading text with its questions, or a trivia round. They also let each person get a random selection.")}</span>}
            </div>
          )}

          {answerable > 0 && !qForm && id && (
            <div className="mt-8 pt-6 border-t border-gray-200">
              <p className="font-display text-lg font-bold text-gray-900 mb-0.5">{tr("Ready? Pick how you'll use it")}</p>
              <p className="text-sm text-gray-500 mb-4">{tr("You can use it more than one way.")}</p>
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                {TABS.filter((t) => t.pick).map((t, i) => (
                  <button key={t.key} onClick={() => setTab(t.key)} style={{ ["--i" as any]: i }} className="rise card card-hover text-left">
                    <span className={`tile ${t.tile} w-10 h-10`}><Icon name={t.icon} className="w-5 h-5" /></span>
                    <span className="block font-display font-semibold text-gray-900 mt-3">{t.pick}</span>
                    <span className="block text-xs text-gray-500 mt-0.5">{t.hint}</span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Overview: safe to project — no questions or answers */}
      {tab === "overview" && id && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              {[
                { v: answerable, l: answerable === 1 ? tr("question") : tr("questions") },
                { v: totalPoints, l: totalPoints === 1 ? tr("point") : tr("points") },
                ...(settings.time_limit_minutes !== "" ? [{ v: settings.time_limit_minutes, l: "min" }] : []),
              ].map((x) => (
                <span key={x.l} className="inline-flex items-baseline gap-1 rounded-xl bg-white border border-gray-200/80 shadow-soft px-3 py-1.5">
                  <span className="font-display font-bold text-gray-900 tabular-nums">{x.v}</span>
                  <span className="text-xs text-gray-500">{x.l}</span>
                </span>
              ))}
            </div>
            <span className="inline-flex items-center gap-1.5 text-xs text-gray-500 bg-white/70 border border-gray-200/80 rounded-full px-3 py-1">
              <Icon name="lock" className="w-3.5 h-3.5 text-amber-600" />{tr("Questions and answers stay hidden here — safe to show on a projector")}</span>
          </div>

          {toGrade > 0 && (
            <button onClick={() => { setGradeFirst(true); setTab("results"); }}
              className="rise group relative w-full overflow-hidden flex flex-wrap sm:flex-nowrap items-center gap-x-4 gap-y-2 rounded-2xl px-5 py-4 text-left text-white shadow-lift"
              style={{ backgroundImage: "var(--honey)" }}>
              <span className="absolute inset-0 opacity-40" style={{ backgroundImage: "var(--hex-light)" }} />
              <span className="relative grid place-items-center w-11 h-11 rounded-xl bg-white/20 ring-1 ring-white/30"><Icon name="grade" className="w-5 h-5" /></span>
              <span className="relative flex-1 font-display font-bold text-lg">{tr("{0} waiting for you to grade", plural(toGrade, "answer"))}</span>
              <span className="relative inline-flex items-center gap-1 rounded-xl bg-white text-amber-800 font-semibold text-sm px-4 py-2 shadow-soft group-hover:gap-2 transition-all">{tr("Grade now")}{" "}<Icon name="chevron" className="w-4 h-4" />
              </span>
            </button>
          )}

          <div className="grid sm:grid-cols-2 gap-4">
            <UseCard i={0} tile="tile-honey" icon="link" title={tr("Share")}
              blurb={tr("They take it on their own devices with a code or link, and get a score.")}
              status={published
                ? <span className="inline-flex items-center gap-1.5 text-green-700 font-medium"><span className="relative flex w-2 h-2"><span className="absolute inset-0 rounded-full bg-green-500 animate-ping opacity-60" /><span className="relative w-2 h-2 rounded-full bg-green-500" /></span>{tr("Open · code")}{" "}<span className="font-mono font-bold tracking-wider">{meta.link_token}</span></span>
                : <span className="text-gray-400">{tr("Not open yet")}</span>}
              extra={activity && activity.submitted_count > 0 && (
                <button onClick={() => setTab("results")} className="text-xs text-gray-600 hover:text-amber-700 text-left">
                  {tr("{0} handed in", activity.submitted_count)}{activity.avg_score_pct !== null && <>{" · "}{tr("avg {0}%", activity.avg_score_pct)}</>}
                  {activity.in_progress_count > 0 && <span className="text-sky-600">{" · "}{tr("{0} taking it now", activity.in_progress_count)}</span>} →
                </button>
              )}
              action={<button onClick={() => setTab("share")} className={`${published ? "btn-outline" : "btn-primary"} w-full justify-center !py-2`}>
                {published ? tr("Show the code") : tr("Open it")}
              </button>} />
            <UseCard i={1} tile="tile-coral" icon="book" title={tr("On paper")}
              blurb={tr("Print it, then photograph the answer sheets with your phone to grade them.")}
              status={<span className="text-gray-500">{activity?.paper_count ? tr("{0} of {1} graded", activity.paper_graded_count, activity.paper_count) : tr("No devices needed to answer")}</span>}
              action={<button onClick={() => setTab("paper")} className="btn-outline w-full justify-center !py-2">{tr("Print and grade")}</button>} />
            <UseCard i={2} tile="tile-iris" icon="live" title={tr("Live game")}
              blurb={tr("Show it on the big screen; everybody answers on their phone.")}
              status={<span className="text-gray-500">{activity?.live_game_count
                ? <>{tr("Played {0}", activity.live_game_count === 1 ? tr("once") : tr("{0} times", activity.live_game_count))}</>
                : playable ? tr("{0} can be played", plural(playable, "question")) : tr("Needs multiple-choice or true/false questions")}</span>}
              action={<button onClick={() => setTab("live")} className="btn-outline w-full justify-center !py-2"><Icon name="play" className="w-3.5 h-3.5 text-violet-600" />{tr("Start a live game")}</button>} />
            <UseCard i={3} tile="tile-lagoon" icon="phone" title={tr("Practice app")}
              blurb={tr("Study it offline on a phone, alone or with a friend. Nothing is scored.")}
              status={settings.practice_enabled
                ? <span className="inline-flex items-center gap-1.5 text-teal-700 font-medium"><span className="w-2 h-2 rounded-full bg-teal-500" />{tr("On the practice app")}</span>
                : <span className="text-gray-400">{tr("Off")}</span>}
              action={<button onClick={() => setTab("practice")} className="btn-outline w-full justify-center !py-2">
                {settings.practice_enabled ? tr("Show the QR code") : tr("Set it up")}
              </button>} />
          </div>
        </div>
      )}

      {/* Share with students: they take it on their own */}
      {tab === "share" && id && (
        <div className="space-y-4">
          {published && meta.link_token ? (
            <div className="card space-y-4 border-green-200">
              <div className="flex items-center justify-between">
                <p className="flex items-center gap-2 font-semibold text-gray-900">
                  <span className="w-2 h-2 rounded-full bg-green-500" />{" "}{tr("Open — people can take it now")}</p>
                <button onClick={closeToStudents} disabled={closing} className="btn-ghost text-sm" title={tr("Nobody new can start it; anyone already in can still hand it in")}>
                  {closing ? tr("Closing…") : tr("Close it")}
                </button>
              </div>
              <StudentLink title={settings.title} token={meta.link_token} />
            </div>
          ) : (
            <div className="card text-center py-8">
              <p className="text-3xl mb-2">🔗</p>
              <p className="text-lg font-semibold text-gray-900">{tr("Share it")}</p>
              <p className="text-sm text-gray-500 mt-1 mb-5 max-w-md mx-auto">{tr("They open a link or type a short code, answer at their own pace, and their scores land in Results.{0}", meta.link_token && tr(" It was open before — opening it again keeps the same code."))}
              </p>
              <button onClick={publish} disabled={!answerable || publishing} className="btn-primary">
                {publishing ? tr("Opening…") : tr("Open it")}
              </button>
              <p className="text-xs text-gray-400 mt-3">
                {answerable ? tr("Check the settings below first — you can change them any time.") : tr("Add a question first.")}
              </p>
            </div>
          )}

          {settings.access === "code" && (
            <SettingsCard title={tr("Access codes")}>
              <AccessCodes testId={id} />
            </SettingsCard>
          )}

          <p className="text-xs font-semibold text-gray-400 uppercase tracking-wide pt-2">{tr("Settings")}</p>
          <SettingsCard title={tr("Who can take it")}>
            <Choice value={settings.access} onChange={(v) => setField("access", v)} options={[
              { value: "open", label: tr("Anyone with the link"), hint: tr("Each person types a name or email") },
              { value: "code", label: tr("With an access code"), hint: tr("You hand out one code per person") },
              { value: "registered", label: tr("Signed-in users only"), hint: tr("Accounts you create under Users") },
            ]} />
            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="label">{tr("Opens")}{" "}<span className="font-normal text-gray-400">{tr("optional")}</span></label>
                <input type="datetime-local" value={settings.available_from} onChange={(e) => setField("available_from", e.target.value)} className="input w-full" />
              </div>
              <div>
                <label className="label">{tr("Closes")}{" "}<span className="font-normal text-gray-400">{tr("optional")}</span></label>
                <input type="datetime-local" value={settings.available_until} onChange={(e) => setField("available_until", e.target.value)} className="input w-full" />
              </div>
            </div>
          </SettingsCard>

          <SettingsCard title={tr("Before they start")}>
            <div>
              <label className="label">{tr("Instructions")}{" "}<span className="font-normal text-gray-400">{tr("shown on the start page")}</span></label>
              <textarea value={settings.description} onChange={(e) => setField("description", e.target.value)} rows={3} className="input w-full" placeholder={tr("What the test covers, what to bring, any rules…")} />
            </div>
          </SettingsCard>

          <SettingsCard title={tr("Time and attempts")}>
            <div className="flex items-center gap-6 flex-wrap">
              <Toggle checked={settings.time_limit_minutes !== ""} onChange={(v) => setField("time_limit_minutes", v ? 30 : "")} label={tr("Time limit")} hint={tr("The test submits itself when time runs out")} />
              {settings.time_limit_minutes !== "" && (
                <span className="flex items-center gap-2 text-sm text-gray-600">
                  <input type="number" min={1} value={settings.time_limit_minutes} onChange={(e) => setField("time_limit_minutes", e.target.value)} className="input w-20 text-center" />{" "}{tr("minutes")}</span>
              )}
            </div>
            <div className="flex items-center gap-6 flex-wrap">
              <Toggle checked={settings.allow_multiple_attempts} onChange={(v) => setField("allow_multiple_attempts", v)} label={tr("Allow more than one attempt")} hint={tr("It can be taken again")} />
              {settings.allow_multiple_attempts && (
                <span className="flex items-center gap-2 text-sm text-gray-600">{tr("up to")}{" "}<input type="number" min={2} value={settings.max_attempts} placeholder="∞" onChange={(e) => setField("max_attempts", e.target.value)} className="input w-20 text-center" />{" "}{tr("attempts")}</span>
              )}
            </div>
          </SettingsCard>

          <SettingsCard title={tr("Question order")}>
            {drawCount === 0 && (
              <Toggle checked={settings.randomize_questions} onChange={(v) => setField("randomize_questions", v)} label={tr("Shuffle the questions")} hint={tr("Each person gets them in a different order")} />
            )}
            <Toggle checked={settings.randomize_options} onChange={(v) => setField("randomize_options", v)} label={tr("Shuffle the answer choices")} hint={tr("A, B, C, D come in a different order for each person")} />
            <div>
              <Toggle
                checked={drawCount > 0}
                onChange={(v) => setField("draw_count", v ? (drawQuestions ? Math.min(10, total - 1) : 1) : "")}
                label={tr("Give each person a random selection")}
                hint={blocks.length > 1 ? tr("Pick some of the {0} sections at random for every person", blocks.length) : drawQuestions ? tr("Pick some of the {0} questions at random for every person", total) : tr("Split your questions into two or more sections to use this")}
              />
              {drawCount > 0 && (
                <p className="flex items-center gap-2 text-sm text-gray-600 ml-12 mt-1">
                  <input type="number" min={1} max={drawMax} value={settings.draw_count} onChange={(e) => setField("draw_count", e.target.value)} className="input w-20 text-center" />{tr("of {0} each", plural(drawMax, drawQuestions ? "question" : "section"))}{drawCount > drawMax && <span className="text-red-600 font-medium">{tr("— there are only {0}", drawMax)}</span>}
                </p>
              )}
            </div>
          </SettingsCard>

          <SettingsCard title={tr("Scoring and feedback")}>
            <div className="flex items-center gap-6 flex-wrap">
              <Toggle checked={settings.passing_score_pct !== ""} onChange={(v) => setField("passing_score_pct", v ? 60 : "")} label={tr("Pass mark")} hint={tr("Results show pass or fail")} />
              {settings.passing_score_pct !== "" && (
                <span className="flex items-center gap-2 text-sm text-gray-600">
                  <input type="number" min={0} max={100} value={settings.passing_score_pct} onChange={(e) => setField("passing_score_pct", e.target.value)} className="input w-20 text-center" />{" "}{tr("% to pass")}</span>
              )}
            </div>
            <Toggle checked={settings.show_score === "at_end"} onChange={(v) => setField("show_score", v ? "at_end" : "never")} label={tr("Show people their score")} hint={tr("Right after they submit")} />
            <div>
              <p className="label">{tr("Show the right answers")}</p>
              <Choice value={settings.show_correct_answers} onChange={(v) => setField("show_correct_answers", v)} options={[
                { value: "never", label: tr("Never") },
                { value: "per_question", label: tr("After each question"), hint: tr("Good for practice") },
                { value: "at_end", label: tr("After they submit") },
                { value: "after_review", label: tr("After I grade"), hint: tr("Once essays are marked") },
              ]} />
            </div>
            <div>
              <p className="label">{tr("Checkbox questions")}</p>
              <Choice value={settings.multiple_select_scoring} onChange={(v) => setField("multiple_select_scoring", v)} options={[
                { value: "all_or_nothing", label: tr("All or nothing"), hint: tr("Points only when every box is right") },
                { value: "partial", label: tr("Partial credit"), hint: tr("Points for each right box; a wrong one takes them away") },
              ]} />
            </div>
          </SettingsCard>
        </div>
      )}

      {/* Results of students who took it on their own */}
      {tab === "results" && id && (
        <TestResults testId={id} title={settings.title} token={meta.link_token} gradeFirst={gradeFirst} onShare={() => setTab("share")} />
      )}

      {/* On paper */}
      {tab === "paper" && id && (
        answerable ? <PaperTab testId={id} title={settings.title} beforePrint={saveNow} written={blocks.reduce((n, b) => n + b.questions.filter((q) => ["short_text", "long_text"].includes(q.data.type)).length, 0)} />
          : <p className="card text-center py-8 text-gray-600">{tr("Add a question first.")}</p>
      )}

      {/* Live game in class */}
      {tab === "live" && id && (
        <div className="card text-center py-8">
          <p className="text-3xl mb-2">🎮</p>
          <p className="text-lg font-semibold text-gray-900">{tr("Play it live")}</p>
          <p className="text-sm text-gray-500 mt-1 max-w-md mx-auto">{tr("You show the questions on a TV or projector. Everybody joins on their phone with a PIN and races for points. You don't need to open it first.")}</p>
          {playable === 0 ? (
            <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-4 py-3 mt-5 max-w-md mx-auto">{tr("Live games use multiple-choice and true/false questions, and this test has none yet.")}{" "}
              <button onClick={() => setTab("questions")} className="underline font-semibold">{tr("Add one")}</button>
            </p>
          ) : (
            <>
              <p className="text-xs text-gray-500 mt-3">
                {playable === answerable
                  ? tr("All {0} will be played.", plural(playable, "question"))
                  : tr("{0} of {1} questions will be played — live games skip ones that aren’t multiple choice or true/false.", playable, answerable)}
              </p>
              <div className="mt-6">
                <p className="label">{tr("Time per question")}</p>
                <div className="inline-grid grid-cols-4 gap-2">
                  {[10, 20, 30, 60].map((sec) => (
                    <button key={sec} onClick={() => setLiveSeconds(sec)}
                      className={`px-4 py-2 rounded-lg border-2 text-sm font-semibold transition ${liveSeconds === sec ? "border-amber-500 bg-amber-50 text-amber-700" : "border-gray-200 text-gray-600 hover:border-gray-300"}`}>
                      {sec} s
                    </button>
                  ))}
                </div>
              </div>
              <button onClick={startLive} disabled={liveBusy} className="btn-primary mt-6">{liveBusy ? tr("Starting…") : tr("Start a live game")}</button>
              <p className="text-xs text-gray-400 mt-2">{tr("The lobby opens in a new tab — put that tab on the projector.")}</p>
            </>
          )}
        </div>
      )}

      {/* Practice app */}
      {tab === "practice" && id && (
        <div className="space-y-4">
          <div className="card">
            <div className="flex items-start gap-4">
              <span className="text-3xl">📱</span>
              <div className="flex-1">
                <p className="text-lg font-semibold text-gray-900">{tr("Study it on the practice app")}</p>
                <p className="text-sm text-gray-500 mt-1">{tr("Download the test to the QuizBuilder app and practise offline as often as you like. Nothing is scored or sent back.")}</p>
                <div className="mt-4">
                  <Toggle checked={settings.practice_enabled || askFlashcards}
                    onChange={(v) => { if (v) setAskFlashcards(true); else { setAskFlashcards(false); if (settings.practice_enabled) setField("practice_enabled", false); } }}
                    label={tr("Let people download it to the app")} hint={tr("Turn it off any time to stop new downloads")} />
                  {askFlashcards && (
                    <div role="group" aria-labelledby="ask-flashcards" className="mt-3 rounded-xl border border-amber-300 bg-amber-50 p-4">
                      <p id="ask-flashcards" className="font-semibold text-gray-900">{tr("Can people answer these questions without seeing the choices?")}</p>
                      <p className="text-sm text-gray-600 mt-1">{tr("The app has flashcards, which show only the question. “What is the capital of Peru?” works. “Which of these is a fruit?” doesn't.")}</p>
                      <div className="flex flex-wrap gap-2 mt-3">
                        <button className="btn-primary" onClick={() => publishPractice(true)}>{tr("Yes, offer flashcards")}</button>
                        <button className="btn-outline" onClick={() => publishPractice(false)}>{tr("No, they need the choices")}</button>
                      </div>
                    </div>
                  )}
                  {settings.practice_enabled && (
                    <Toggle checked={settings.flashcards} onChange={(v) => setField("flashcards", v)}
                      label={tr("Works as flashcards")} hint={tr("A flashcard shows the question without its choices. Turn it off if people need to see them, as in “Which of these…?”, and the app won't offer Flashcard.")} />
                  )}
                </div>
              </div>
            </div>
          </div>
          {settings.practice_enabled && published && (
            <p className="text-sm text-amber-900 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3">{tr("This test is also open for a grade. The practice app carries the right answers, so anyone with this QR code can see them. Turn one of the two off during the test.")}</p>
          )}
          {settings.practice_enabled && (
            <SettingsCard title={tr("Get it onto their phones")}>
              {saveState === "dirty" || saveState === "saving"
                ? <p className="text-sm text-gray-400">{tr("Saving…")}</p>
                : <PracticeQr testId={id} />}
              <p className="text-xs text-gray-500 border-t border-gray-100 pt-3">{tr("No network at school?")}{" "}<button onClick={() => downloadTest("app")} className="text-amber-700 font-semibold hover:underline">{tr("Download the file")}</button>{" "}{tr("and send it; it opens with")}{" "}<strong>{tr("Open file")}</strong>{" "}{tr("in the app.")}</p>
            </SettingsCard>
          )}
        </div>
      )}

      </div>

      {preview && id && <TestPreview testId={id} onClose={() => setPreview(false)} />}

      {pasting && <PasteQuestions onAdd={addPasted} onClose={() => setPasting(false)} />}

      <ShortcutSheet title={tr("Editor")} items={[
        { keys: ["N"], label: tr("Add a question") },
        { keys: ["Ctrl", "S"], label: tr("Save now (it also saves by itself)") },
        { keys: ["Ctrl", "Enter"], label: tr("Save the open question") },
        { keys: ["Enter"], label: tr("In an answer: add the next answer") },
        { keys: ["Esc"], label: tr("Close the open question") },
      ]} />
    </div>
  );
}
