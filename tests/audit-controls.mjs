import { createRequire } from "node:module";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
const require = createRequire(import.meta.url);
const { parse } = require("next/dist/compiled/babel/parser");

async function* files(dir) {
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* files(file);
    else if (entry.name.endsWith(".jsx")) yield file;
  }
}
async function* dashboardFiles() {
  yield* files("app/(dashboard)");
  yield* files("components");
}
for await (const file of dashboardFiles()) {
  const source = await readFile(file, "utf8");
  let ast;
  try { ast = parse(source, { sourceType: "module", plugins: ["jsx"] }); } catch { continue; }
  const findings = [];
  function visit(node) {
    if (!node || typeof node !== "object") return;
    if (node.type === "JSXOpeningElement" && node.name?.name === "button") {
      const attrs = node.attributes.filter(a => a.type === "JSXAttribute");
      const names = attrs.map(a => a.name.name);
      const submit = attrs.some(a => a.name.name === "type" && a.value?.value === "submit");
      if (!names.some(n => /^on(?:Click|Pointer|Key|Mouse)/.test(n)) && !submit && !node.attributes.some(a => a.type === "JSXSpreadAttribute"))
        findings.push(node.loc.start.line);
    }
    for (const [key, value] of Object.entries(node)) {
      if (["loc", "start", "end", "extra", "comments"].includes(key)) continue;
      if (Array.isArray(value)) value.forEach(visit);
      else if (value && typeof value === "object") visit(value);
    }
  }
  visit(ast);
  if (findings.length) console.log(file, [...new Set(findings)].join(", "));
}
