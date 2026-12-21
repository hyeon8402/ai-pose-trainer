// Copies the web app (../web) into www/ for the Android app and writes app-files.json:
// every file with its SHA-1, so the app can later download only the files that changed
// on GitHub Pages (see web/js/app-update.js). The same script runs in CI for the site.
// Before that it puts a version on every link between the files (stamp.mjs), the same way in
// both places, so the app's files and the site's files are byte for byte the same.
//   node scripts/prepare-www.mjs [outDir=www] [--manifest-only <dir>]
// --manifest-only changes the files in <dir> (the versions): it is for CI's checkout, not for web/ here.
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";
import { stampDir } from "./stamp.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const web = path.resolve(here, "../../web");
const SKIP = [/^tests\//, /^sensor\/fw\//, /(^|\/)\./];

export function listFiles(root) {
  const out = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      const rel = path.relative(root, full).split(path.sep).join("/");
      if (SKIP.some((r) => r.test(rel))) continue;
      if (e.isDirectory()) walk(full);
      else out.push(rel);
    }
  };
  walk(root);
  return out.sort();
}

export function manifest(root, version) {
  const files = {};
  for (const rel of listFiles(root)) files[rel] = crypto.createHash("sha1").update(fs.readFileSync(path.join(root, rel))).digest("hex");
  // the version is a hash of all the files: it changes exactly when something changed
  const all = crypto.createHash("sha1").update(JSON.stringify(files)).digest("hex").slice(0, 12);
  return { version: version || all, files };
}

/** Versions on the links; a broken link or a hand-written version stops the build. */
function stamp(dir) {
  const r = stampDir(dir);
  if (r.problems.length) {
    console.error(r.problems.join("\n"));
    process.exit(1);
  }
  console.log(`versions put on the links in ${r.stamped} of ${r.files} files`);
}

const args = process.argv.slice(2);
if (args[0] === "--manifest-only") {
  // CI: write app-files.json into the built site
  const dir = path.resolve(args[1]);
  stamp(dir);
  fs.writeFileSync(path.join(dir, "app-files.json"), JSON.stringify(manifest(dir)));
  console.log("app-files.json", manifest(dir).version);
} else {
  const out = path.resolve(here, "..", args[0] || "www");
  fs.rmSync(out, { recursive: true, force: true });
  for (const rel of listFiles(web)) {
    fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
    fs.copyFileSync(path.join(web, rel), path.join(out, rel));
  }
  stamp(out);
  const m = manifest(out);
  fs.writeFileSync(path.join(out, "app-files.json"), JSON.stringify(m));
  console.log(`www: ${Object.keys(m.files).length} files, version ${m.version}`);
}
