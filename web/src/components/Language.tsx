"use client";

import { useEffect, useState } from "react";
import { lang, setLang } from "@/lib/i18n";

/** Draws the page once it runs in the browser, where the reader's language is known. */
export function LanguageGate({ children }: { children: React.ReactNode }) {
  const [ready, setReady] = useState(false);
  useEffect(() => { document.documentElement.lang = lang; setReady(true); }, []);
  return ready ? <>{children}</> : null;
}

export function LanguageSwitch({ dark = false, className = "" }: { dark?: boolean; className?: string }) {
  return (
    <span className={`inline-flex rounded-lg p-0.5 text-xs font-semibold ${dark ? "bg-white/10" : "bg-gray-100"} ${className}`} role="group" aria-label="Language / Idioma">
      {([["es", "Español"], ["en", "English"]] as const).map(([k, label]) => (
        <button key={k} type="button" lang={k} aria-pressed={lang === k} onClick={() => lang !== k && setLang(k)}
          className={`px-2.5 py-1 rounded-md transition ${lang === k ? (dark ? "bg-white text-ink" : "bg-white text-gray-900 shadow-soft") : dark ? "text-ink-300 hover:text-white" : "text-gray-500 hover:text-gray-900"}`}>
          {label}
        </button>
      ))}
    </span>
  );
}
