/**
 * Copy a text. Browsers only offer navigator.clipboard on https and localhost, and a
 * QuizBuilder at home or school is opened as http://192.168…, so there the old way is used.
 * Resolves to whether it worked.
 */
export async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) { await navigator.clipboard.writeText(text); return true; }
  } catch { /* not allowed: try the old way */ }
  const focused = document.activeElement as HTMLElement | null;
  const area = document.createElement("textarea");
  area.value = text;
  area.readOnly = true;                    // no keyboard popping up on phones
  area.style.cssText = "position:fixed;top:0;left:0;opacity:0;font-size:16px";
  // Inside an open dialog, or the dialog takes the focus back
  (focused?.closest<HTMLElement>("[role=dialog]") ?? document.body).appendChild(area);
  area.focus();
  area.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand("copy"); } catch { /* ok stays false */ }
  area.remove();
  focused?.focus();
  return ok;
}
