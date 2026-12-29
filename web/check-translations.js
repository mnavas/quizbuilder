// Every sentence passed to tr() or plural() must have its Spanish in src/lib/es.ts.
// Run by `npm run lint`, so a new sentence can't be forgotten.
const fs = require("fs"), path = require("path"), ts = require("typescript");
const src = path.join(__dirname, "src"), es = {};
const parse = (f) => ts.createSourceFile(f, fs.readFileSync(f, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
(function walk(n) { if (ts.isPropertyAssignment(n)) es[n.name.text] = n.initializer.text; ts.forEachChild(n, walk); })(parse(path.join(src, "lib/es.ts")));
const missing = [], holes = (s) => (s.match(/\{\d\}/g) || []).sort().join();
for (const [k, v] of Object.entries(es)) if (holes(k) !== holes(v)) missing.push(`es.ts: the {0} marks differ in "${k}"`);
const files = fs.readdirSync(src, { recursive: true }).map(String).filter((f) => /\.tsx?$/.test(f) && !/lib[\\/](es|i18n)\.ts$/.test(f));
for (const f of files) {
  const need = (k) => { if (!(k in es) && /\p{L}/u.test(k)) missing.push(`${f}: "${k}"`); };
  const texts = (n, then) => {
    if (ts.isStringLiteralLike(n)) then(n.text);
    else if (ts.isConditionalExpression(n)) { texts(n.whenTrue, then); texts(n.whenFalse, then); }
  };
  (function walk(n) {
    if (ts.isCallExpression(n)) {
      const c = n.expression.getText();
      if (c === "tr") texts(n.arguments[0], need);
      if (c === "plural") { texts(n.arguments[1], (w) => { need(w); if (!n.arguments[2]) need(w + "s"); }); if (n.arguments[2]) texts(n.arguments[2], need); }
    }
    ts.forEachChild(n, walk);
  })(parse(path.join(src, f)));
}
if (missing.length) { console.error("No Spanish for:\n  " + [...new Set(missing)].join("\n  ")); process.exit(1); }
console.log(`Spanish: ${Object.keys(es).length} sentences, none missing`);
