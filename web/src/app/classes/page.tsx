"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { api } from "@/lib/api";
import { useToast } from "@/components/Toast";
import { SkeletonCard } from "@/components/ui";
import Icon from "@/components/Icon";
import { plural } from "@/lib/questionTypes";
import { tr } from "@/lib/i18n";

type SchoolClass = { id: string; name: string; grade_max: number; student_count: number };

/** Class lists: who the grades belong to. */
export default function ClassesPage() {
  const router = useRouter();
  const toast = useToast();
  const [list, setList] = useState<SchoolClass[] | null>(null);
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { api.get("/classes").then((r) => setList(r.data)).catch(() => toast(tr("Could not load the groups"), "error")); }, [toast]);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) return;
    setBusy(true);
    try { router.push(`/classes/${(await api.post("/classes", { name: name.trim() })).data.id}`); }
    catch { toast(tr("Could not create the group"), "error"); setBusy(false); }
  }

  return (
    <div className="max-w-4xl">
      <h1 className="page-title">{tr("Groups")}</h1>
      <p className="text-sm text-gray-500 mt-1 mb-6">{tr("Lists of names: a class, a team, a course. With one, every test you give ends up in a grade book, by name.")}</p>
      <form onSubmit={create} className="card flex flex-wrap items-end gap-3 mb-6">
        <label className="flex-1 min-w-[14rem]"><span className="label">{tr("New group")}</span>
          <input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} className="input w-full" placeholder={tr("e.g. 8th grade B, Maths")} /></label>
        <button disabled={busy || !name.trim()} className="btn-primary !py-2.5">{tr("Create it")}</button>
      </form>
      {!list ? <SkeletonCard /> : !list.length ? (
        <p className="text-center text-sm text-gray-500 py-12 border-2 border-dashed border-gray-200 rounded-2xl bg-white">{tr("No groups yet. Create one above, then paste the names.")}</p>
      ) : (
        <div className="grid sm:grid-cols-2 gap-3">
          {list.map((c, i) => (
            <Link key={c.id} href={`/classes/${c.id}`} style={{ ["--i" as any]: i }} className="rise card card-hover flex items-center gap-4">
              <span className="tile tile-iris w-11 h-11"><Icon name="people" className="w-5 h-5" /></span>
              <span><span className="block font-display font-semibold text-lg text-gray-900">{c.name}</span>
                <span className="text-xs text-gray-500">{plural(c.student_count, "person", "people")}</span></span>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
