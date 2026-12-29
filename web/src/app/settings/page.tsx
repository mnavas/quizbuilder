"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { LanguageSwitch } from "@/components/Language";
import { useRouter } from "next/navigation";
import { clearAuthCookies } from "@/lib/api";
import { tr } from "@/lib/i18n";

const LS_BASE_URL_KEY = "qb_base_url";

export default function SettingsPage() {
  const router = useRouter();
  const [baseUrl, setBaseUrl] = useState("");
  const [draft, setDraft] = useState("");
  const [saved, setSaved] = useState(false);
  const [origin, setOrigin] = useState("");  // read after mount: the server has no window

  function handleLogout() {
    clearAuthCookies();
    router.push("/login");
  }

  useEffect(() => {
    setOrigin(window.location.origin);
    const stored = localStorage.getItem(LS_BASE_URL_KEY) || window.location.origin;
    setBaseUrl(stored);
    setDraft(stored);
  }, []);

  function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const clean = draft.trim().replace(/\/$/, "");
    setBaseUrl(clean);
    localStorage.setItem(LS_BASE_URL_KEY, clean);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  function handleReset() {
    const origin = window.location.origin;
    setDraft(origin);
    setBaseUrl(origin);
    localStorage.setItem(LS_BASE_URL_KEY, origin);
    setSaved(true);
    setTimeout(() => setSaved(false), 2500);
  }

  return (
    <div className="max-w-xl">
      <h1 className="page-title mb-1">{tr("Settings")}</h1>
      <p className="text-sm text-gray-500 mb-8">{tr("These are kept in this browser.")}</p>

      <div className="bg-white rounded-2xl border border-gray-200 p-6 space-y-6">

        {/* Base URL */}
        <div>
          <h2 className="text-sm font-semibold text-gray-800 mb-1">{tr("Address students use")}</h2>
          <p className="text-xs text-gray-500 mb-3">{tr("Links and QR codes start with this address. Students' phones must be able to open it, so it can't be “localhost”.")}</p>
          <form onSubmit={handleSave} className="flex gap-2">
            <input
              type="url"
              value={draft}
              onChange={(e) => { setDraft(e.target.value); setSaved(false); }}
              placeholder="https://quizbuilder.yourdomain.com"
              className="flex-1 border border-gray-200 rounded-lg px-3 py-2 text-sm font-mono
                         focus:outline-none focus:ring-2 focus:ring-amber-300"
            />
            <button type="submit" className="btn-primary text-sm shrink-0">
              {saved ? tr("✓ Saved") : tr("Save")}
            </button>
          </form>
          <button
            onClick={handleReset}
            className="mt-2 text-xs text-gray-400 hover:text-gray-600"
          >{tr("Reset to this browser's address ({0})", origin)}</button>
        </div>

        {/* Join URL info */}
        <div className="border-t border-gray-100 pt-4">
          <h2 className="text-sm font-semibold text-gray-800 mb-1">{tr("Where students type their code")}</h2>
          <p className="text-xs text-gray-500 mb-2">{tr("Write this address on the board. Students open it and type the test code.")}</p>
          <p className="text-sm font-mono bg-gray-50 border border-gray-200 rounded-lg px-3 py-2 text-amber-700 select-all">
            {tr("{0}/join", baseUrl)}</p>
        </div>

        <div className="border-t border-gray-100 pt-4">
          <h2 className="text-sm font-semibold text-gray-800 mb-2">{tr("Language")}</h2>
          <LanguageSwitch />
        </div>

        {/* Change password */}
        <div className="border-t border-gray-100 pt-4">
          <h2 className="text-sm font-semibold text-gray-800 mb-1">{tr("Password")}</h2>
          <p className="text-xs text-gray-500 mb-3">{tr("Choose a new password for your account.")}</p>
          <Link href="/change-password" className="btn-ghost text-sm">{tr("Change password")}{" →"}</Link>
        </div>

        {/* Sign out */}
        <div className="border-t border-gray-100 pt-4">
          <h2 className="text-sm font-semibold text-gray-800 mb-1">{tr("Sign out")}</h2>
          <p className="text-xs text-gray-500 mb-3">{tr("On a shared computer, sign out when you finish.")}</p>
          <button
            onClick={handleLogout}
            className="text-sm px-4 py-2 rounded-lg border border-red-200 text-red-600 hover:bg-red-50 transition"
          >{tr("Sign out")}</button>
        </div>

        {/* About */}
        <div className="border-t border-gray-100 pt-4">
          <h2 className="text-sm font-semibold text-gray-800 mb-1">{tr("About")}</h2>
          <p className="text-xs text-gray-500 mb-1">{tr("QuizBuilder 0.5.0. Tests for your class, on your own computer.")}</p>
          <a
            href="https://mnavas.github.io/quizbuilder-page"
            target="_blank"
            rel="noopener noreferrer"
            className="text-xs text-amber-600 hover:underline"
          >{tr("mnavas.github.io/quizbuilder-page")}{" →"}</a>
        </div>

      </div>
    </div>
  );
}
