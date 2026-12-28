// The links between the app's files (imports, scripts, styles, models). The source has no
// versions; the build puts each file's own hash on them (android-app/scripts/stamp.mjs).
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { stampDir } from "../../android-app/scripts/stamp.mjs";

const web = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const copy = () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "stamp-"));
  fs.cpSync(web, dir, { recursive: true, filter: (f) => !/[\\/]tests([\\/]|$)/.test(f) });
  return dir;
};
/** Every address a built file uses for one of our scripts, grouped by the script (two folders may hold a file of the same name). */
const addresses = (dir) => {
  const by = {};
  const go = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) e.name === "vendor" || go(f);
      else if (/\.(js|html)$/.test(e.name)) for (const m of fs.readFileSync(f, "utf8").matchAll(/["']((?:\.{1,2}\/|js\/)[\w./-]+\.js)(\?v=\w+)?["']/g)) (by[path.relative(dir, m[1].startsWith(".") ? path.resolve(d, m[1]) : path.join(dir, m[1]))] ??= new Set()).add(m[2] ?? "(none)");
    }
  };
  go(dir);
  return by;
};

test("source: no hand-written versions, no broken imports, no import loops", () => {
  assert.deepEqual(stampDir(web, { write: false }).problems, []);
});

test("built: every script has exactly one address, so no page loads a module twice", () => {
  const dir = copy();
  assert.deepEqual(stampDir(dir).problems, []);
  for (const [name, set] of Object.entries(addresses(dir))) assert.deepEqual([[...set].length, [...set][0] !== "(none)"], [1, true], name);
  fs.rmSync(dir, { recursive: true });
});

test("every imported name exists in the file it comes from", () => {
  const names = (list) => list.replace(/\/\/.*/g, "").split(",").map((x) => x.trim()).filter(Boolean).map((x) => x.split(/\s+as\s+/));
  const exported = (f) => {
    const text = fs.readFileSync(f, "utf8");
    const out = new Set([...text.matchAll(/^export (?:async )?(?:function\*?|const|let|class) ([\w$]+)/gm)].map((m) => m[1]));
    for (const m of text.matchAll(/^export \{([^}]*)\}/gm)) for (const n of names(m[1])) out.add(n.at(-1));
    return out;
  };
  const missing = [];
  const go = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) go(f);
      else if (/\.js$/.test(e.name)) for (const m of fs.readFileSync(f, "utf8").matchAll(/^(?:import|export) \{([^}]*)\} from "(\.[^"]+)"/gm)) {
        if (m[2].includes("vendor/")) continue;
        const has = exported(path.resolve(d, m[2]));
        for (const [n] of names(m[1])) if (!has.has(n)) missing.push(`${path.relative(web, f)}: ${n} from ${m[2]}`);
      }
    }
  };
  go(path.join(web, "js"));
  assert.deepEqual(missing, []);
});

test("no file grows back into one that holds everything", () => {
  const big = {};
  const go = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const f = path.join(d, e.name);
      if (e.isDirectory()) go(f);
      else if (/\.(js|css)$/.test(e.name)) {
        const n = fs.readFileSync(f, "utf8").split("\n").length;
        if (n > 700) big[path.relative(web, f)] = n;
      }
    }
  };
  for (const d of ["js", "css"]) go(path.join(web, d));
  assert.deepEqual(big, {}, "split it: see docs/코드지도.md");
});

test("built: the same source gives the same files, and only a changed file's importers change", () => {
  const read = (dir, f) => fs.readFileSync(path.join(dir, f), "utf8");
  const a = copy();
  const b = copy();
  stampDir(a);
  fs.appendFileSync(path.join(b, "js/log/coach.js"), "\n// changed\n");
  stampDir(b);
  assert.equal(read(a, "js/sensor.js"), read(b, "js/sensor.js")); // does not use coach.js
  assert.equal(read(a, "js/log/calc.js"), read(b, "js/log/calc.js"));
  assert.notEqual(read(a, "js/log/app.js"), read(b, "js/log/app.js")); // imports coach.js
  assert.notEqual(read(a, "index.html"), read(b, "index.html")); // loads app.js
  const c = copy();
  stampDir(c);
  assert.equal(read(a, "index.html"), read(c, "index.html"));
  for (const d of [a, b, c]) fs.rmSync(d, { recursive: true });
});
