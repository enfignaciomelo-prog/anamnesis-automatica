/**
 * Empaqueta la extensión (carpeta extension/) en dist/extension/anamnesis-ficha-extension.zip
 * para descargarla desde la app. El ZIP publicado no incluye permisos de
 * localhost (solo se usan en las pruebas automáticas).
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import JSZip from "jszip";

const src = "extension";
const outDir = process.argv[2] ?? "dist/extension";
const zip = new JSZip();

function walk(dir) {
  for (const name of readdirSync(dir).sort()) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p);
    else zip.file(relative(src, p).split("\\").join("/"), readFileSync(p), { date: new Date("2026-01-01T00:00:00Z") });
  }
}
walk(src);

const manifest = JSON.parse(readFileSync(join(src, "manifest.json"), "utf8"));
const noLocal = (list) => list.filter((m) => !m.startsWith("http://localhost"));
manifest.host_permissions = noLocal(manifest.host_permissions);
for (const cs of manifest.content_scripts) {
  cs.matches = noLocal(cs.matches);
  if (cs.exclude_matches) cs.exclude_matches = noLocal(cs.exclude_matches);
}
zip.file("manifest.json", JSON.stringify(manifest, null, 2) + "\n", { date: new Date("2026-01-01T00:00:00Z") });

mkdirSync(outDir, { recursive: true });
const buf = await zip.generateAsync({ type: "nodebuffer", compression: "DEFLATE" });
writeFileSync(join(outDir, "anamnesis-ficha-extension.zip"), buf);
console.log(`Extensión empaquetada: ${join(outDir, "anamnesis-ficha-extension.zip")} (${buf.length} bytes)`);
