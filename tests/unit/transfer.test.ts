/**
 * Conector a la ficha clínica: traspaso de la anamnesis finalizada a la
 * extensión y armado de propuestas por perfil de formulario (extension/perfiles.js).
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { after, before, describe, it } from "node:test";
import { runInNewContext } from "node:vm";
import { nextDailyCutoff } from "../../shared/cutoff";
import type { InterviewSnapshot, SessionInfo, TransferPayload } from "../../shared/types";
import { type App, createApp } from "../../server/app";
import { loadConfig } from "../../server/config";
import { setLogSink } from "../../server/log";

const logs: string[] = [];
let app: App;
let base: string;
before(async () => {
  setLogSink((l) => logs.push(l));
  app = createApp(loadConfig({ DEMO_SPEED: "100", STATIC_DIR: "public" }));
  await new Promise<void>((r) => app.server.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(app.server.address() as AddressInfo).port}`;
});
after(() => app.close());

async function client(perfil: string) {
  const res = await fetch(`${base}/api/demo/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ perfil }),
  });
  const cookie = res.headers.get("set-cookie")!.split(";")[0];
  return async <T = InterviewSnapshot>(method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, {
      method,
      headers: { Cookie: cookie, ...(body !== undefined ? { "Content-Type": "application/json" } : {}) },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    return { status: r.status, body: (await r.json()) as T & { error?: string } };
  };
}

async function finalized(c: Awaited<ReturnType<typeof client>>) {
  const { body } = await c("POST", "/api/interviews", {});
  await c("POST", `/api/interviews/${body.id}/consent`, { givenBy: "paciente" });
  await c("POST", `/api/interviews/${body.id}/command`, { command: "iniciar" });
  for (let i = 0; i < 200; i++) {
    if ((await c("GET", `/api/interviews/${body.id}`)).body.status === "detenida") break;
    await new Promise((r) => setTimeout(r, 50));
  }
  for (const [speaker, role] of [[1, "profesional"], [2, "paciente"], [3, "acompanante"]] as const)
    await c("POST", `/api/interviews/${body.id}/speakers`, { speaker, role });
  const snap = (await c("GET", `/api/interviews/${body.id}`)).body;
  const before = await c<TransferPayload>("GET", `/api/interviews/${body.id}/traspaso`);
  for (const [fid, f] of Object.entries(snap.fields))
    if (f.status === "propuesto" || f.status === "requiere_revision")
      await c("POST", `/api/interviews/${body.id}/fields/${fid}/confirm`, { value: f.professionalValue ?? f.proposedValue });
  await c("POST", `/api/interviews/${body.id}/fields/motivo/confirm`, { value: "DEMO-TRASPASO sed y poliuria" });
  assert.equal((await c("POST", `/api/interviews/${body.id}/finalize`, { attested: true })).status, 200);
  return { id: body.id, before };
}

describe("traspaso a la extensión de la ficha clínica", () => {
  it("solo para anamnesis finalizadas, con valores revisados y sin transcripción ni respaldos", async () => {
    const a = await client("demo-a");
    const { id, before } = await finalized(a);
    assert.equal(before.status, 409, "sin finalizar no hay traspaso");
    assert.equal((await a("PATCH", "/api/settings", { idleMinutes: 5 })).status, 200);
    const { status, body } = await a<TransferPayload>("GET", `/api/interviews/${id}/traspaso`);
    assert.equal(status, 200);
    assert.equal(body.kind, "anamnesis-automatica/traspaso");
    const motivo = body.fields.find((f) => f.id === "motivo")!;
    assert.equal(motivo.value, "DEMO-TRASPASO sed y poliuria");
    assert.equal(motivo.editedByProfessional, true);
    assert.ok(body.fields.some((f) => f.notReported && f.value === "No referido"));
    const json = JSON.stringify(body);
    assert.ok(!json.includes('"evidence"') && !json.includes('"segments"') && !json.includes('"quote"'));
    // La inactividad puede acortar el plazo. La sesión no se renueva al verificarla.
    const exp = Date.parse(body.expiresAt);
    const session = (await a<SessionInfo>("GET", "/api/session")).body;
    assert.ok(exp <= Date.now() + 5 * 60_000 + 1000 && exp <= nextDailyCutoff(Date.now()));
    assert.equal(exp, Date.parse(session.expiresAt));
    assert.ok(body.sessionMark && body.sessionMark === session.sessionMark);
    const otherLogin = await client("demo-a");
    assert.notEqual(body.sessionMark, (await otherLogin<SessionInfo>("GET", "/api/session")).body.sessionMark);
    assert.ok(!logs.join("\n").includes("DEMO-TRASPASO"), "sin contenido clínico en registros");
  });

  it("otro profesional no obtiene el traspaso", async () => {
    const a = await client("demo-a");
    const b = await client("demo-b");
    const { id } = await finalized(a);
    assert.equal((await b("GET", `/api/interviews/${id}/traspaso`)).status, 404);
  });

  it("sirve el simulador de ficha y la página de la extensión", async () => {
    const r = await fetch(`${base}/simulador-ficha/`);
    assert.equal(r.status, 200);
    assert.match(await r.text(), /Datos ficticios\. No es Rayen/);
    const redir = await fetch(`${base}/simulador-ficha`, { redirect: "manual" });
    assert.equal(redir.status, 301);
    assert.equal((await fetch(`${base}/extension/`)).status, 200);
  });
});

describe("extensión: propuestas por perfil de formulario", () => {
  const ctx: Record<string, unknown> = {};
  runInNewContext(readFileSync("extension/perfiles.js", "utf8") + "\nthis.P = AA_PERFILES; this.f = aaPropuestas;", ctx);
  const perfil = (ctx.P as { id: string; campos: { clave: string }[] }[])[0];
  const propuestas = ctx.f as (p: unknown, t: unknown, n: boolean) => { filas: { clave: string; valor: string | null }[]; sinDestino: { label: string }[] };
  const t = {
    fields: [
      { id: "motivo", concept: "motivo", label: "Motivo de consulta", value: "DEMO sed", notReported: false },
      { id: "alergias", concept: "alergias", label: "Alergias", value: "No referido", notReported: true },
      { id: "tabaco", concept: "tabaco", label: "Tabaco", value: "No fuma", notReported: false },
      { id: "alcohol", concept: "alcohol", label: "Alcohol", value: "Ocasional", notReported: false },
      { id: "gineco", concept: "gineco", label: "Gineco-obstétricos", value: "DEMO G1P1", notReported: false },
    ],
  };
  const fila = (r: ReturnType<typeof propuestas>, k: string) => r.filas.find((f) => f.clave === k)!.valor;

  it("usa selectores verificables, nunca coordenadas", () => {
    const src = readFileSync("extension/perfiles.js", "utf8") + readFileSync("extension/ficha.js", "utf8");
    assert.ok(!/elementFromPoint|clientX|offsetLeft|getBoundingClientRect/.test(src));
    assert.ok(!/\.click\(\)|requestSubmit|\.submit\(/.test(readFileSync("extension/ficha.js", "utf8")), "nunca presiona botones");
  });

  it("solo el texto de la anamnesis: «No referido» se omite salvo que se pida y varios campos se unen con su etiqueta", () => {
    const r = propuestas(perfil, t, false);
    assert.equal(fila(r, "motivo"), "DEMO sed");
    assert.equal(fila(r, "alergias"), null);
    assert.equal(fila(r, "habitos"), "Tabaco: No fuma\nAlcohol: Ocasional");
    assert.deepEqual(r.sinDestino.map((f) => f.label), ["Gineco-obstétricos"]);
    assert.equal(fila(propuestas(perfil, t, true), "alergias"), "No referido");
  });

  it("permisos mínimos: sin cookies, pestañas, scripting ni sitios ajenos", () => {
    const m = JSON.parse(readFileSync("extension/manifest.json", "utf8"));
    assert.equal(m.incognito, "split");
    assert.deepEqual([...m.permissions].sort(), ["alarms", "sidePanel", "storage"]);
    for (const h of m.host_permissions) assert.match(h, /^(https:\/\/anamnesis-automatica\.onrender\.com|http:\/\/localhost)\/\*$/);
  });
});
