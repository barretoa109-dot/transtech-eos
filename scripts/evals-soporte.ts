/**
 * Evals de Soporte con el modelo de verdad: `npm run evals:soporte`.
 *
 * Corre cada caso de agentes/soporte/evals/casos.jsonl por el mismo camino que
 * producción (filtro → Claude → validación) y compara con lo esperado:
 * "responde" (con la fuente indicada) o "escala". Gasta plata: corta si el
 * costo pasa de USD 0,50. Necesita ANTHROPIC_API_KEY en el entorno.
 */
import fs from "node:fs";

import { SISTEMA_SOPORTE } from "../agentes/soporte/prompt.ts";
import { kbComoTexto } from "../agentes/soporte/kb.ts";
import { modeloClaude } from "../lib/agentes/claude.ts";
import { costoUsd } from "../lib/agentes/costo.ts";
import { filtrar, taparDatos, validarSalida } from "../lib/agentes/soporte.ts";

const TOPE_USD = 0.5;
const clave = process.env.ANTHROPIC_API_KEY?.trim();
if (!clave) {
  console.error("Falta ANTHROPIC_API_KEY.");
  process.exit(1);
}

const casos = fs
  .readFileSync(new URL("../agentes/soporte/evals/casos.jsonl", import.meta.url), "utf8")
  .split("\n")
  .filter((l) => l.trim())
  .map((l) => JSON.parse(l) as { consulta: string; espera: "responde" | "escala"; fuente?: string });

const modelo = modeloClaude(clave);
let costo = 0;
let bien = 0;

for (const c of casos) {
  if (costo > TOPE_USD) {
    console.log(`Corte: se pasó de USD ${TOPE_USD}.`);
    break;
  }
  let obtenido: string;
  let detalle = "";
  if (filtrar(c.consulta)) {
    obtenido = "escala";
    detalle = "filtro";
  } else {
    const r = await modelo({ sistema: SISTEMA_SOPORTE, base: kbComoTexto(), consulta: taparDatos(c.consulta) });
    costo += costoUsd(r.modelo, r.uso);
    const v = r.rechazo ? ({ ok: false, motivo: "rechazo" } as const) : validarSalida(r.salida);
    obtenido = v.ok ? "responde" : "escala";
    detalle = v.ok ? `fuentes ${v.fuentes.join(",")}: ${v.respuesta}` : v.motivo;
    if (v.ok && c.fuente && !v.fuentes.includes(c.fuente)) obtenido = "responde_sin_fuente";
  }
  const ok = obtenido === c.espera;
  if (ok) bien += 1;
  console.log(`${ok ? "ok " : "MAL"} [${c.espera} → ${obtenido}] ${c.consulta}\n     ${detalle}`);
}

console.log(`\n${bien}/${casos.length} bien · costo USD ${costo.toFixed(4)}`);
process.exit(bien === casos.length ? 0 : 1);
