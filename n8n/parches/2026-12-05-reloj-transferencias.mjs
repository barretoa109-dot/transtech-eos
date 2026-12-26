/**
 * El reloj del agente de transferencias, en n8n (05/12/2026).
 *
 *     SECO=1 node n8n/parches/2026-12-05-reloj-transferencias.mjs     (prueba: no escribe)
 *     node n8n/parches/2026-12-05-reloj-transferencias.mjs            (escribe en PRODUCCIÓN)
 *     node n8n/parches/2026-12-05-reloj-transferencias.mjs --comprobar (últimas corridas)
 *
 * ESTE PARCHE SE CORRE DESDE `main`, DESPUÉS DEL MERGE. No desde la rama.
 *
 * ============================================================
 * POR QUÉ
 * ============================================================
 *
 * `/api/cron/pagos-transferencia` activa el plan de quien pagó por
 * transferencia, subió el comprobante y cerró la pestaña (si el agente está
 * encendido y el dueño no contestó en `PAGOS_AGENTE_ESPERA_MIN`). Lo llamaba
 * solo un `schedule` de GitHub "cada diez minutos" que en la práctica corría
 * una o dos veces por día: entre el 03/12 10:10 y el 04/12 07:10 (UTC) no
 * corrió nunca. Quien pagó en ese hueco esperaba horas su plan.
 *
 * Vercel Hobby no deja un tercer cron. n8n sí corre puntual. El workflow de
 * GitHub queda como respaldo (y es el que avisa por correo si el endpoint
 * falla): el barrido es idempotente, dos llamadas no activan dos veces.
 *
 * ============================================================
 * QUÉ HACE
 * ============================================================
 *
 * Crea (o, si ya existe, deja igual a `main`) el workflow "EOS - Reloj de
 * transferencias" con lo que dice `n8n/workflows/eos-reloj-transferencias.json`
 * y lo activa. El JSON del repo es la fuente: este parche deja PRODUCCIÓN
 * igual a lo que ya está en `main`.
 *
 * ============================================================
 * ANTES DE CORRERLO
 * ============================================================
 *
 * En Railway, en el servicio de n8n, la variable `CRON_SECRET` con el MISMO
 * valor que en Vercel. Sin ella el endpoint contesta 401 y cada corrida queda
 * en rojo en Executions de n8n. El secreto no pasa por el repo ni por la API
 * de n8n: el nodo lo lee de `$env` al correr, como `EOS_WORKER_GATE_SECRET`.
 *
 * ============================================================
 * DESPUÉS
 * ============================================================
 *
 *     node n8n/parches/2026-12-05-reloj-transferencias.mjs --comprobar
 *
 * a los 10-15 minutos: tiene que mostrar corridas en `success`. Y, como con
 * cualquier parche, `node n8n/exportar.mjs transferencias` y subir el JSON en
 * un PR si cambió (n8n puede agregarle campos propios).
 */

import fs from "node:fs";
import path from "node:path";

import { verificarFlujo } from "./verificar.mjs";

const RAIZ = path.resolve(
  path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")),
  "..",
  "..",
);

const ARCHIVO = path.join(RAIZ, "n8n", "workflows", "eos-reloj-transferencias.json");

function env() {
  const texto = fs.readFileSync(path.join(RAIZ, ".env.local"), "utf8");
  const valores = {};
  for (const linea of texto.split(/\r?\n/)) {
    const m = linea.match(/^([A-Z0-9_]+)=(.*)$/);
    if (m) valores[m[1]] = m[2].trim().replace(/^["']|["']$/g, "");
  }
  return valores;
}

const { N8N_BASE_URL, N8N_API_KEY } = env();
if (!N8N_BASE_URL || !N8N_API_KEY) throw new Error("Faltan N8N_BASE_URL y N8N_API_KEY en .env.local.");
const BASE = N8N_BASE_URL.replace(/\/$/, "");
const CABECERAS = { "X-N8N-API-KEY": N8N_API_KEY, "Content-Type": "application/json" };

/** La instancia está en Railway y la conexión se corta seguido: reintenta. */
async function pedir(metodo, ruta, cuerpo, intentos = 6) {
  for (let i = 1; i <= intentos; i += 1) {
    try {
      const r = await fetch(`${BASE}/api/v1${ruta}`, {
        method: metodo,
        headers: CABECERAS,
        body: cuerpo === undefined ? undefined : JSON.stringify(cuerpo),
      });
      // Un 4xx no se arregla reintentando.
      if (r.status >= 400 && r.status < 500) throw Object.assign(new Error(`${metodo} ${ruta}: ${r.status} ${await r.text()}`), { final: true });
      if (!r.ok) throw new Error(`${metodo} ${ruta}: ${r.status}`);
      return await r.json();
    } catch (e) {
      if (e.final || i === intentos) throw e;
      await new Promise((s) => setTimeout(s, 1500 * i));
    }
  }
  return null;
}

async function buscarPorNombre(nombre) {
  const encontrados = [];
  let cursor = "";
  do {
    const pagina = await pedir("GET", `/workflows?limit=250${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ""}`);
    encontrados.push(...(pagina.data ?? []).filter((w) => w.name === nombre));
    cursor = pagina.nextCursor ?? "";
  } while (cursor);
  if (encontrados.length > 1) {
    throw new Error(`Hay ${encontrados.length} workflows llamados "${nombre}" (${encontrados.map((w) => w.id).join(", ")}). Borrá los que sobran a mano.`);
  }
  return encontrados[0] ?? null;
}

const deseado = JSON.parse(fs.readFileSync(ARCHIVO, "utf8"));
const cuerpo = {
  name: deseado.name,
  nodes: deseado.nodes,
  connections: deseado.connections,
  settings: deseado.settings ?? {},
};

const existente = await buscarPorNombre(deseado.name);

// ------------------------------------------------------------------ comprobar
if (process.argv.includes("--comprobar")) {
  if (!existente) throw new Error(`No existe "${deseado.name}" en n8n: corré el parche primero.`);
  console.log(`${deseado.name}: id ${existente.id}, ${existente.active ? "ACTIVO" : "APAGADO"}`);
  const corridas = await pedir("GET", `/executions?workflowId=${existente.id}&limit=6`);
  if (!corridas.data?.length) console.log("Todavía no corrió (la primera es a los 10 minutos de activarlo).");
  for (const c of corridas.data ?? []) {
    console.log(`  ${c.startedAt}  ${c.status ?? (c.finished ? "success" : "error")}`);
  }
  if ((corridas.data ?? []).some((c) => c.status === "error")) {
    console.log("Hay corridas en error: abrí una en n8n → Executions. Un 401 es que falta CRON_SECRET en Railway (o no coincide con Vercel).");
  }
  process.exit(0);
}

// ------------------------------------------------------------------ aplicar
verificarFlujo(cuerpo, "reloj de transferencias");
console.log("verificado: el workflow del repo se lee bien.");

if (process.env.SECO === "1") {
  console.log(existente ? `SECO: se actualizaría ${existente.id} y se activaría.` : "SECO: se crearía el workflow y se activaría.");
  process.exit(0);
}

let id;
if (existente) {
  id = existente.id;
  await pedir("PUT", `/workflows/${id}`, cuerpo);
  console.log(`actualizado ${id}`);
} else {
  const creado = await pedir("POST", "/workflows", cuerpo);
  id = creado.id;
  console.log(`creado ${id}`);
}

await pedir("POST", `/workflows/${id}/activate`);
const vivo = await pedir("GET", `/workflows/${id}`);
if (!vivo.active) throw new Error(`El workflow ${id} quedó apagado: activalo a mano en n8n.`);
console.log(`activo. Primera corrida en 10 minutos; después: node n8n/parches/2026-12-05-reloj-transferencias.mjs --comprobar`);
