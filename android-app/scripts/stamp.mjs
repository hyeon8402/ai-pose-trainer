// Puts a version on every link between the app's own files, automatically:
//   "./store.js"  ->  "./store.js?v=3f9a1c2b7d"      (the first 10 letters of that file's SHA-1)
// The source (web/) carries no versions at all; this runs on the built copy (the site in CI,
// www/ for the Android app). Because the version is the file's own content:
//   - a file that did not change keeps its address, so browsers and the app keep their copy;
//   - a file that changed gets a new address everywhere at once, so a page can never mix an
//     old and a new copy, or load one module twice under two addresses.
// A file's version includes the versions of what it links to, so it is worked out bottom-up.
//   node scripts/stamp.mjs <dir>           stamp in place
//   node scripts/stamp.mjs --check <dir>   only check the source: no hand-written versions,
//                                          every link points at a real file, no import loops
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const TEXT = /\.(js|mjs|html|css)$/;
const LINKED = "js|mjs|css|json|png|jpg|jpeg|webp|svg|glb|u8|wasm|task|ico|webmanifest";
// a quoted path to one of our files, with or without a version: "./a.js", 'models/body.glb?v=1'
const QUOTED = new RegExp(`(["'\`])((?:\\.{1,2}/)?[A-Za-z0-9_@./-]+\\.(?:${LINKED}))(\\?v=[A-Za-z0-9._-]*)?\\1`, "g");
// url(img/x.png) in CSS, with no quotes
const CSS_URL = new RegExp(`url\\(((?:\\.{1,2}/)?[A-Za-z0-9_@./-]+\\.(?:${LINKED}))(\\?v=[A-Za-z0-9._-]*)?\\)`, "g");
const SKIP = [/^tests\//, /^sensor\/fw\//, /^vendor\//, /(^|\/)\./];

function walk(root) {
  const out = [];
  const go = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) go(full);
      else out.push(path.relative(root, full).split(path.sep).join("/"));
    }
  };
  go(root);
  return out.sort();
}

/**
 * Which file a quoted path in `from` means. Imports ("./x", "../x") are relative to the file
 * itself; in CSS everything is; other paths in JS and HTML ("models/body.glb") are relative to
 * the page, and every page is at the top of the site.
 */
function target(from, spec, all) {
  const own = path.posix.normalize(path.posix.join(path.posix.dirname(from), spec));
  if (spec.startsWith(".") || from.endsWith(".css")) return all.has(own) ? own : null;
  const top = path.posix.normalize(spec);
  return all.has(top) ? top : null;
}

/** Every link in one file: { start, end, spec, to, version }. */
function links(rel, text, all) {
  const found = [];
  const take = (m, spec, version, at) => {
    const to = target(rel, spec, all);
    if (to && to !== rel) found.push({ start: at, end: at + spec.length + (version?.length ?? 0), spec, to, version: version ?? "" });
  };
  for (const m of text.matchAll(QUOTED)) take(m, m[2], m[3], m.index + 1);
  if (rel.endsWith(".css")) for (const m of text.matchAll(CSS_URL)) take(m, m[1], m[2], m.index + 4);
  return found;
}

export function stampDir(root, { write = true } = {}) {
  const files = walk(root);
  const all = new Set(files);
  const texts = new Map();
  const version = new Map();
  const out = new Map();
  const open = new Set();
  const problems = [];
  const sha = (buf) => crypto.createHash("sha1").update(buf).digest("hex").slice(0, 10);
  const stampable = (rel) => TEXT.test(rel) && !SKIP.some((r) => r.test(rel));

  const versionOf = (rel) => {
    if (version.has(rel)) return version.get(rel);
    if (!stampable(rel)) {
      version.set(rel, sha(fs.readFileSync(path.join(root, rel))));
      return version.get(rel);
    }
    if (open.has(rel)) {
      problems.push(`import loop through ${rel}`);
      return "loop";
    }
    open.add(rel);
    const text = fs.readFileSync(path.join(root, rel), "utf8");
    texts.set(rel, text);
    let done = "";
    let at = 0;
    for (const l of links(rel, text, all)) {
      if (l.version) problems.push(`${rel}: hand-written version on "${l.spec}${l.version}"`);
      done += text.slice(at, l.start) + l.spec + "?v=" + versionOf(l.to);
      at = l.end;
    }
    done += text.slice(at);
    open.delete(rel);
    out.set(rel, done);
    version.set(rel, sha(done));
    return version.get(rel);
  };

  for (const rel of files) if (stampable(rel)) versionOf(rel);

  // an import that points at nothing is a broken screen: say so here, not on the phone
  for (const [rel, text] of texts) {
    if (!/\.m?js$/.test(rel)) continue;
    for (const m of text.matchAll(/(?:from\s*|import\s*\(\s*|import\s+)["'](\.{1,2}\/[^"'?]+)(?:\?[^"']*)?["']/g)) {
      if (!target(rel, m[1], all)) problems.push(`${rel}: imports "${m[1]}", which does not exist`);
    }
  }
  if (write && !problems.length) for (const [rel, text] of out) if (text !== texts.get(rel)) fs.writeFileSync(path.join(root, rel), text);
  return { problems, stamped: [...out].filter(([rel, t]) => t !== texts.get(rel)).length, files: out.size };
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const check = args[0] === "--check";
  const dir = path.resolve(args[check ? 1 : 0] ?? ".");
  const r = stampDir(dir, { write: !check });
  if (r.problems.length) {
    console.error(r.problems.join("\n"));
    process.exit(1);
  }
  console.log(check ? `links OK (${r.files} files)` : `versions put on the links in ${r.stamped} of ${r.files} files`);
}
