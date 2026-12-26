#!/usr/bin/env node
/**
 * Los movimientos que se guardaron con el importe, la moneda o el signo mal.
 *
 *   npm run movimientos-mal-leidos
 *
 * Hasta diciembre de 2026 "compré 3 remeras por 150 mil" se guardaba como ₲ 3 y
 * "12.50 usd" como US$ 1.250. El lector ya está corregido, pero lo guardado
 * sigue ahí. Esto vuelve a leer el texto original de cada movimiento y lista
 * los que hoy darían otra cosa.
 *
 * También lista las ventas y compras en dólares que perdieron los centavos
 * (US$ 13,75 guardado como US$ 14), que es lo que corrige la v288.
 *
 * SOLO LEE. No corrige ninguna fila: la lista es para que el dueño la revise y
 * decida. Los que ya corrigió la persona no aparecen.
 *
 * Lee PRODUCCIÓN por la Management API, con el mismo SUPABASE_ACCESS_TOKEN de
 * `npm run piloto`. MUESTRA GASTOS DE PERSONAS REALES: no pegarlo en ningún
 * lado público.
 */

import fs from "node:fs";

import { compararLectura } from "../lib/finanzas/releer.ts";
import { consultar } from "./lib/api-supabase.mjs";

const REF = "dirugpkamzgvyshcnsxs";
const PAGINA = 1000;

function leer(nombre) {
  if (process.env[nombre]) return process.env[nombre].trim();
  try {
    return fs
      .readFileSync(".env.local", "utf8")
      .match(new RegExp(`^${nombre}=(.*)$`, "m"))?.[1]
      ?.trim()
      .replace(/^["']|["']$/g, "");
  } catch {
    return undefined;
  }
}

/** La bitácora guarda el id del movimiento, o el del correo si vino de un aviso. */
const consulta = (despuesDe) => `
select
  m.id, m.usuario_id, m.origen, m.tipo, m.monto, m.moneda, m.fecha::text as fecha, m.descripcion,
  m.metadata->>'texto_original' as texto,
  m.metadata->>'evidencia' as evidencia,
  m.metadata->>'confianza' as confianza,
  (select a.detalle
     from public.eos_auditoria_v60 a
    where a.usuario_id = m.usuario_id
      and ((a.evento = 'movimiento_confirmado' and a.referencia = m.id::text)
        or (a.evento = 'movimiento_ingerido' and a.referencia = m.metadata->>'email_id'))
    order by a.numero
    limit 1) as original
from public.eos_movimientos_financieros m
where m.id > '${despuesDe}'
  and ((m.origen = 'chat' and m.metadata ? 'texto_original')
    or (m.origen = 'correo' and m.metadata ? 'evidencia'))
order by m.id
limit ${PAGINA}`;

const documentos = `
with items as (
  select 'venta' as tipo, venta_id as id, cantidad, precio_unitario, total from public.eos_erp_venta_items
  union all
  select 'compra', compra_id, cantidad, precio_unitario, total from public.eos_erp_compra_items
), docs as (
  select 'venta' as tipo, id, usuario_id, fecha, moneda, total, estado from public.eos_erp_ventas
  union all
  select 'compra', id, usuario_id, fecha, moneda, total, estado from public.eos_erp_compras
)
select d.tipo, d.id, d.usuario_id, d.fecha::text as fecha, d.moneda, d.total,
       sum(round(i.cantidad * i.precio_unitario, 2)) as deberia
from docs d join items i on i.tipo = d.tipo and i.id = d.id
where d.moneda <> 'PYG' and d.estado <> 'anulada'
group by d.tipo, d.id, d.usuario_id, d.fecha, d.moneda, d.total
having d.total <> sum(round(i.cantidad * i.precio_unitario, 2))
order by d.fecha, d.id`;

const token = leer("SUPABASE_ACCESS_TOKEN");
if (!token) {
  console.error("Falta SUPABASE_ACCESS_TOKEN (en el entorno o en .env.local).");
  process.exit(1);
}

const filas = [];
for (let ultimo = "00000000-0000-0000-0000-000000000000"; ; ) {
  const pagina = await consultar(REF, token, consulta(ultimo));
  filas.push(...pagina);
  if (pagina.length < PAGINA) break;
  ultimo = pagina.at(-1).id;
}

const diferencias = filas
  .map((f) =>
    compararLectura({
      ...f,
      monto: Number(f.monto),
      confianza: f.confianza === null ? null : Number(f.confianza),
      original: typeof f.original === "string" ? JSON.parse(f.original) : f.original,
    }),
  )
  .filter(Boolean);

const TITULOS = {
  monto: "Importe o moneda mal guardados",
  tipo: "Puede que sea ingreso en vez de gasto (o al revés): preguntar",
  dudoso: "El texto no alcanza para saberlo: preguntar",
};

const como = (x) => `${x.tipo} ${x.moneda ?? "PYG"} ${x.monto}`;

console.log(`Se revisaron ${filas.length} movimientos. ${diferencias.length} no coinciden.`);
for (const [motivo, titulo] of Object.entries(TITULOS)) {
  const grupo = diferencias.filter((d) => d.motivo === motivo);
  if (grupo.length === 0) continue;
  console.log(`\n${titulo} (${grupo.length})`);
  for (const { movimiento: m, deberia } of grupo) {
    console.log(`  ${m.fecha}  ${m.id}  cuenta ${m.usuario_id.slice(0, 8)}`);
    console.log(`    escrito:  ${m.texto ?? m.evidencia}`);
    console.log(`    guardado: ${como(m)}${deberia ? `  ->  debería: ${como(deberia)}` : ""}`);
  }
}
const sinCentavos = await consultar(REF, token, documentos);
if (sinCentavos.length > 0) {
  console.log(`\nVentas y compras que perdieron los centavos (${sinCentavos.length})`);
  for (const d of sinCentavos) {
    console.log(`  ${d.fecha}  ${d.tipo} ${d.id}  cuenta ${d.usuario_id.slice(0, 8)}`);
    console.log(`    guardado: ${d.moneda} ${d.total}  ->  debería: ${d.moneda} ${d.deberia}`);
  }
}
console.log("\nNo se cambió nada.");
