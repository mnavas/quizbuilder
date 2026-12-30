"use client";

import { useCallback, useEffect, useState } from "react";
import { api } from "@/lib/api";
import { useToast } from "@/components/Toast";
import { SkeletonCard } from "@/components/ui";
import { tr } from "@/lib/i18n";

type User = { id: string; email: string; role: string; is_active: boolean };

const ROLES = [
  { value: "manager", label: tr("Makes tests"), hint: tr("Makes tests, runs them and grades them") },
  { value: "reviewer", label: tr("Grader"), hint: tr("Sees results and grades written answers") },
  { value: "candidate", label: tr("Takes tests, with an account"), hint: tr("Only takes tests. Most people don't need one: they join with a code") },
  { value: "admin", label: tr("Administrator"), hint: tr("Makes tests too, and looks after this page") },
];
const roleName = (r: string) => ROLES.find((x) => x.value === r)?.label ?? r;

/** Easy to read aloud and to type: no 0/O or 1/l. */
function newPassword(): string {
  const abc = "abcdefghjkmnpqrstuvwxyz23456789";
  const n = crypto.getRandomValues(new Uint32Array(10));
  return Array.from(n, (x) => abc[x % abc.length]).join("");
}

export default function UsersPage() {
  const toast = useToast();
  const [users, setUsers] = useState<User[] | null>(null);
  const [form, setForm] = useState<{ email: string; password: string; role: string } | null>(null);
  const [reset, setReset] = useState<{ user: User; password: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const load = useCallback(() => api.get("/users").then((r) => setUsers(r.data)).catch(() => { setUsers([]); toast(tr("Could not load the users"), "error"); }), [toast]);
  useEffect(() => { load(); }, [load]);
  const why = (e: any) => { const d = e?.response?.data?.detail; return typeof d === "string" ? d : tr("Could not save. Check the connection and try again."); };

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true); setError("");
    try { await api.post("/users", form); setForm(null); load(); toast(tr("Account created. Give them the password; they choose their own when they sign in.")); }
    catch (x) { setError(why(x)); }
    finally { setSaving(false); }
  }
  async function setPassword(e: React.FormEvent) {
    e.preventDefault();
    if (!reset) return;
    setSaving(true); setError("");
    try { await api.post(`/users/${reset.user.id}/password`, { password: reset.password }); setReset(null); toast(tr("New password set. They choose their own when they sign in.")); }
    catch (x) { setError(why(x)); }
    finally { setSaving(false); }
  }
  async function setActive(u: User, on: boolean) {
    try {
      if (on) await api.post(`/users/${u.id}/reactivate`); else await api.delete(`/users/${u.id}`);
      load();
      toast(on ? tr("{0} can sign in again", u.email) : tr("{0} can't sign in any more", u.email), "success", on ? undefined : { action: { label: tr("Undo"), run: () => setActive(u, true) } });
    } catch (x) { toast(why(x), "error"); }
  }

  return (
    <div className="max-w-3xl">
      <div className="flex items-center justify-between gap-4 mb-6">
        <div><h1 className="page-title">{tr("Users")}</h1><p className="text-sm text-gray-500 mt-1">{tr("The people who make tests on this QuizBuilder. Nobody needs an account to take one.")}</p></div>
        <button onClick={() => { setError(""); setForm({ email: "", password: newPassword(), role: "manager" }); }} className="btn-primary shrink-0">＋ {tr("Add a person")}</button>
      </div>
      {!users ? <SkeletonCard /> : (
        <div className="space-y-2">
          {users.map((u) => (
            <div key={u.id} className={`card flex flex-wrap items-center justify-between gap-3 ${u.is_active ? "" : "opacity-70"}`}>
              <div className="min-w-0"><p className="text-sm font-medium text-gray-900 truncate">{u.email}</p>
                <p className="text-xs text-gray-500">{roleName(u.role)}{!u.is_active && ` · ${tr("Can't sign in")}`}</p></div>
              <div className="flex gap-4 text-xs font-medium">
                <button onClick={() => { setError(""); setReset({ user: u, password: newPassword() }); }} className="text-gray-600 hover:text-gray-900">{tr("New password")}</button>
                {u.is_active ? <button onClick={() => setActive(u, false)} className="text-red-600 hover:underline">{tr("Close the account")}</button>
                  : <button onClick={() => setActive(u, true)} className="text-amber-700 hover:underline">{tr("Open it again")}</button>}
              </div>
            </div>
          ))}
        </div>
      )}

      {(form || reset) && (
        <div className="fixed inset-0 bg-black/40 flex items-center justify-center z-50 p-4">
          <form onSubmit={form ? create : setPassword} role="dialog" aria-modal="true" className="bg-white rounded-2xl shadow-lift w-full max-w-md p-6 space-y-4">
            <h2 className="font-display text-xl font-bold">{form ? tr("Add a person") : tr("New password for {0}", reset!.user.email)}</h2>
            {error && <p role="alert" className="text-sm text-red-600 bg-red-50 rounded-lg px-3 py-2">{error}</p>}
            {form && <>
              <label className="block"><span className="label">{tr("Email")}</span><input type="email" required autoFocus value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} className="input w-full" /></label>
              <fieldset className="space-y-1.5"><legend className="label">{tr("What they do")}</legend>
                {ROLES.map((r) => (
                  <label key={r.value} className="flex gap-2.5 text-sm cursor-pointer"><input type="radio" name="role" checked={form.role === r.value} onChange={() => setForm({ ...form, role: r.value })} className="mt-1" />
                    <span><span className="font-medium text-gray-900">{r.label}</span><span className="block text-xs text-gray-500">{r.hint}</span></span></label>
                ))}
              </fieldset>
            </>}
            <label className="block"><span className="label">{tr("Password to start with")}</span>
              <input required minLength={8} autoComplete="off" value={form ? form.password : reset!.password} className="input w-full font-mono"
                onChange={(e) => form ? setForm({ ...form, password: e.target.value }) : setReset({ ...reset!, password: e.target.value })} />
              <span className="text-xs text-gray-500">{tr("Write it down for them: it isn't shown again.")}</span></label>
            <div className="flex justify-end gap-3">
              <button type="button" onClick={() => { setForm(null); setReset(null); }} className="btn-ghost">{tr("Cancel")}</button>
              <button disabled={saving} className="btn-primary">{saving ? tr("Saving…") : tr("Save")}</button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
