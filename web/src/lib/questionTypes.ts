import { locale, tr } from "@/lib/i18n";

/**
 * Friendly names for question types. The API speaks snake_case; people don't.
 * `answerable: false` marks content-only items (a passage to read, a divider).
 */
export type QuestionTypeInfo = {
  value: string;
  label: string;
  hint: string;
  icon: string;
  answerable: boolean;
  /** Shown in the type picker of the editor. */
  pickable: boolean;
};

export const QUESTION_TYPES: QuestionTypeInfo[] = [
  { value: "multiple_choice", label: tr("Multiple choice"), hint: tr("One right answer"), icon: "◉", answerable: true, pickable: true },
  { value: "multiple_select", label: tr("Checkboxes"), hint: tr("Several right answers"), icon: "☑", answerable: true, pickable: true },
  { value: "true_false", label: tr("True / false"), hint: tr("Two choices"), icon: "⇄", answerable: true, pickable: true },
  { value: "short_text", label: tr("Short answer"), hint: tr("A word or phrase, can auto-grade"), icon: "✎", answerable: true, pickable: true },
  { value: "long_text", label: tr("Essay"), hint: tr("Free text, graded by you"), icon: "¶", answerable: true, pickable: true },
  { value: "scale", label: tr("Opinion or scale"), hint: tr("No right or wrong answer"), icon: "◔", answerable: true, pickable: true },
  { value: "passage", label: tr("Reading passage"), hint: tr("Text to read, no answer"), icon: "❝", answerable: false, pickable: true },
  { value: "divider", label: tr("Section break"), hint: tr("A heading between questions"), icon: "—", answerable: false, pickable: true },
  { value: "audio_prompt", label: tr("Audio prompt"), hint: tr("Listen, then answer"), icon: "🔊", answerable: true, pickable: false },
  { value: "video_prompt", label: tr("Video prompt"), hint: tr("Watch, then answer"), icon: "▶", answerable: true, pickable: false },
];

const BY_VALUE = Object.fromEntries(QUESTION_TYPES.map((t) => [t.value, t]));

export function typeInfo(value: string): QuestionTypeInfo {
  return BY_VALUE[value] ?? { value, label: value.replace(/_/g, " "), hint: "", icon: "•", answerable: true, pickable: false };
}

export function typeLabel(value: string): string {
  return typeInfo(value).label;
}

export function isAnswerable(value: string): boolean {
  return typeInfo(value).answerable;
}

/** "3 questions", "1 question" */
export function plural(n: number, word: string, many = `${word}s`) {
  return `${n} ${tr(n === 1 ? word : many)}`;
}

/** "just now", "5 min ago", "yesterday", "12 Mar" — for activity lines. */
export function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "";
  const then = new Date(iso).getTime();
  const s = Math.round((Date.now() - then) / 1000);
  if (s < 60) return tr("just now");
  if (s < 3600) return tr("{0} min ago", Math.floor(s / 60));
  if (s < 86400) return tr("{0} h ago", Math.floor(s / 3600));
  if (s < 172800) return tr("yesterday");
  return new Date(iso).toLocaleDateString(locale, { day: "numeric", month: "short" });
}

/** Does it have a right answer and points? "How often do you…?" doesn't. */
export function isGraded(value: string, points = 1): boolean {
  return typeInfo(value).answerable && value !== "scale" && points > 0;
}
