"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { api } from "@/lib/api";
import Icon from "@/components/Icon";
import { useToast } from "@/components/Toast";
import { locale, tr } from "@/lib/i18n";

/* Ready-made tests (public/examples, written by examples/ready_made.py): one per kind of
 * use, so whoever opens QuizBuilder for the first time sees theirs. Each opens as a normal
 * test, on the tab where that use happens. */
const EXAMPLES: { id: string; icon: string; tile: string; name: string; hint: string; tab: string }[] = [
  { id: "trivia-night", icon: "live", tile: "tile-iris", name: tr("Trivia night"), hint: tr("Three rounds to play on the TV"), tab: "live" },
  { id: "admission-practice", icon: "phone", tile: "tile-lagoon", name: tr("Practice for an exam"), hint: tr("Each answer explained, on screen or in the app"), tab: "questions" },
  { id: "course-feedback", icon: "eye", tile: "tile-leaf", name: tr("Course feedback"), hint: tr("For the end of a workshop or seminar"), tab: "questions" },
  { id: "safety-induction", icon: "grade", tile: "tile-coral", name: tr("Safety induction"), hint: tr("New staff, 80% to pass, can be repeated"), tab: "questions" },
  { id: "team-survey", icon: "link", tile: "tile-lagoon", name: tr("Team survey"), hint: tr("How work is going, no right or wrong"), tab: "questions" },
  { id: "how-well-do-you-know", icon: "live", tile: "tile-iris", name: tr("How well do you know…?"), hint: tr("Change the names: for weddings, birthdays, farewells"), tab: "questions" },
  { id: "observation-form", icon: "eye", tile: "tile-leaf", name: tr("Observation form"), hint: tr("Family, tutor and psychologist describe the same child, by code"), tab: "questions" },
  { id: "skills-practice", icon: "grade", tile: "tile-coral", name: tr("Skills practice"), hint: tr("Words, numbers, order and detail, with a score for each"), tab: "questions" },
];

export default function Examples() {
  const router = useRouter();
  const toast = useToast();
  const [busy, setBusy] = useState("");

  async function open(id: string, tab: string) {
    setBusy(id);
    try {
      const file = await fetch(`/examples/${id}-${locale === "es" ? "es" : "en"}.json`);
      if (!file.ok) throw new Error();
      const r = await api.post("/tests/import", await file.json());
      router.push(`/tests/${r.data.id}?tab=${tab}`);
    } catch { toast(tr("Could not open the example"), "error"); setBusy(""); }
  }

  return (
    <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5 text-left">
      {EXAMPLES.map((e) => (
        <button key={e.id} onClick={() => open(e.id, e.tab)} disabled={!!busy}
          className="card card-hover !p-3.5 flex items-center gap-3.5 text-left disabled:opacity-60">
          <span className={`tile ${e.tile} w-10 h-10 shrink-0`}><Icon name={e.icon} className="w-5 h-5" /></span>
          <span className="min-w-0">
            <span className="block font-display font-semibold text-gray-900">{busy === e.id ? tr("Opening…") : e.name}</span>
            <span className="block text-xs text-gray-500 leading-snug">{e.hint}</span>
          </span>
        </button>
      ))}
    </div>
  );
}
