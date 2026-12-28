import { numeroParaWhatsApp } from "../erp/cobro-whatsapp.ts";
import { primerNombre } from "../email/marca.ts";
import { esFechaISOValida, hoyEnParaguay } from "../fecha.ts";
import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";
import { formatearMonto } from "./formato.ts";
import { MONEDAS, redondearMonto } from "./monedas.ts";

/**
 * Lo que le deben a la persona en Personal: a quién le prestó, cuánto falta y
 * el recordatorio ya escrito.
 *
 * EOS no le escribe a nadie: la persona abre el enlace, lo edita si quiere y lo
 * manda. Y esta plata no es disponible hasta que vuelve: no toca el Saldo Libre.
 *
 * Lo que deben los clientes de un negocio está en `lib/erp/cartera.ts`.
 */

/** La categoría del ingreso que anota la v293. Es plata propia que vuelve, no un ingreso del mes. */
export const CATEGORIA_DEVOLUCION = "Préstamo devuelto";
export const MAX_ME_DEBEN = 200;
/** Con cuántos días de anticipación se sugiere recordar. */
const DIAS_ANTES = 3;
/** Sin fecha acordada, desde cuándo se sugiere preguntar. */
const DIAS_SIN_FECHA = 30;
/** No insistir antes de esto. */
const DIAS_ENTRE_RECORDATORIOS = 7;
const MONTO_MAXIMO = 999_999_999_999;

export type FilaMeDeben = {
  id: string;
  nombre: string;
  telefono: string | null;
  moneda: string;
  monto: number;
  fecha: string;
  vence_el: string | null;
  nota: string | null;
  recordado_en: string | null;
};

export type PagoMeDeben = { id: string; deuda_id: string; monto: number; fecha: string; movimiento_id: string | null };

export type MeDeben = FilaMeDeben & {
  cobrado: number;
  saldo: number;
  situacion: "cobrado" | "vencido" | "vence_hoy" | "por_vencer" | "sin_fecha";
  /** Días de atraso; negativo si falta. `null` sin fecha acordada. */
  dias: number | null;
  pagos: Omit<PagoMeDeben, "deuda_id">[];
  /** `null` si ya pagó todo. */
  recordatorio: {
    mensaje: string;
    /** Abre WhatsApp con el mensaje escrito. `null` sin un celular paraguayo usable. */
    enlace: string | null;
    /** Es buen momento para escribirle: venció, está por vencer o pasó un mes, y no se le escribió hace poco. */
    conviene: boolean;
    ultimo: string | null;
  } | null;
};

const diasEntre = (desde: string, hasta: string) => Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000);
const diaYMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function redactar(f: FilaMeDeben, saldo: number, dias: number | null): string {
  const nombre = primerNombre(f.nombre);
  const hola = nombre ? `Hola ${nombre}, ¿cómo estás?` : "Hola, ¿cómo estás?";
  const plata = formatearMonto(saldo, f.moneda);
  const que = saldo < f.monto ? `los ${plata} que quedan de lo que te presté el ${diaYMes(f.fecha)}` : `los ${plata} que te presté el ${diaYMes(f.fecha)}`;
  if (dias === 0) return `${hola} Te escribo por ${que}. Habíamos quedado para hoy. ¿Me lo podés pasar? ¡Gracias!`;
  if (dias !== null && dias < 0) return `${hola} Te recuerdo ${que}. Habíamos quedado para el ${diaYMes(f.vence_el as string)}. ¡Gracias!`;
  const acuerdo = dias === null ? "" : ` Habíamos quedado para el ${diaYMes(f.vence_el as string)}.`;
  return `${hola} Te escribo por ${que}.${acuerdo} ¿Cuándo te queda bien pasármelo? ¡Gracias!`;
}

export function armarMeDeben(filas: FilaMeDeben[], pagos: PagoMeDeben[], hoy: string): MeDeben[] {
  const porDeuda = new Map<string, PagoMeDeben[]>();
  for (const p of pagos) porDeuda.set(p.deuda_id, [...(porDeuda.get(p.deuda_id) ?? []), p]);

  return filas
    .map((f): MeDeben => {
      const suyos = [...(porDeuda.get(f.id) ?? [])].sort((a, b) => b.fecha.localeCompare(a.fecha) || a.id.localeCompare(b.id));
      const cobrado = redondearMonto(suyos.reduce((t, p) => t + p.monto, 0), f.moneda);
      const saldo = Math.max(0, redondearMonto(f.monto - cobrado, f.moneda));
      const dias = f.vence_el ? diasEntre(f.vence_el, hoy) : null;
      const ultimo = f.recordado_en ? hoyEnParaguay(new Date(f.recordado_en)) : null;
      const numero = numeroParaWhatsApp(f.telefono);
      const mensaje = redactar(f, saldo, dias);

      return {
        ...f,
        cobrado,
        saldo,
        dias,
        situacion:
          saldo === 0 ? "cobrado" : dias === null ? "sin_fecha" : dias > 0 ? "vencido" : dias === 0 ? "vence_hoy" : "por_vencer",
        pagos: suyos.map(({ id, monto, fecha, movimiento_id }) => ({ id, monto, fecha, movimiento_id })),
        recordatorio:
          saldo === 0
            ? null
            : {
                mensaje,
                enlace: numero ? `https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}` : null,
                conviene:
                  (dias === null ? diasEntre(f.fecha, hoy) >= DIAS_SIN_FECHA : dias >= -DIAS_ANTES) &&
                  (ultimo === null || diasEntre(ultimo, hoy) >= DIAS_ENTRE_RECORDATORIOS),
                ultimo,
              },
      };
    })
    .sort(
      (a, b) =>
        Number(a.saldo === 0) - Number(b.saldo === 0) ||
        (b.dias ?? -Infinity) - (a.dias ?? -Infinity) ||
        a.fecha.localeCompare(b.fecha),
    );
}

/** Lo que falta cobrar, por moneda. No se suman entre sí. */
export function totalesMeDeben(lista: MeDeben[]): { moneda: string; total: number }[] {
  const totales = new Map<string, number>();
  for (const d of lista) if (d.saldo > 0) totales.set(d.moneda, (totales.get(d.moneda) ?? 0) + d.saldo);
  return [...totales].map(([moneda, total]) => ({ moneda, total: redondearMonto(total, moneda) }));
}

/** Lo pendiente en Personal, para el chat. Vacío si no hay nada. */
export function redactarMeDeben(lista: MeDeben[]): string {
  const pendientes = lista.filter((d) => d.saldo > 0);
  if (pendientes.length === 0) return "";

  const cuando = (d: MeDeben) => {
    if (d.dias === null) return `desde el ${diaYMes(d.fecha)}`;
    if (d.dias === 0) return "quedaron para hoy";
    return `${d.dias > 0 ? "quedaron" : "quedan"} para el ${diaYMes(d.vence_el as string)}`;
  };
  const total = totalesMeDeben(pendientes).map((t) => formatearMonto(t.total, t.moneda)).join(" y ");
  const lineas = pendientes.slice(0, 8).map((d) => `• ${d.nombre}: ${formatearMonto(d.saldo, d.moneda)}, ${cuando(d)}.`);
  if (pendientes.length > 8) lineas.push(`• Y ${pendientes.length - 8} más.`);

  return [
    `De lo que prestaste en Personal, te deben ${total}:`,
    ...lineas,
    "",
    `Para escribirle a ${pendientes[0].nombre}, podés reenviarle esto:`,
    `"${pendientes[0].recordatorio?.mensaje}"`,
  ].join("\n");
}

const COLUMNAS = "id,nombre,telefono,moneda,monto,fecha,vence_el,nota,recordado_en";

/** Tira si no se pudo leer: sin los pagos diría que deben más de lo que deben. */
export async function leerMeDeben(cliente: ClienteSinTipos, usuarioId: string, hoy: string): Promise<MeDeben[]> {
  const { data, error } = await cliente
    .from("eos_me_deben_v293")
    .select(COLUMNAS)
    .eq("usuario_id", usuarioId)
    .order("creado_en")
    .limit(MAX_ME_DEBEN);
  if (error) throw error;

  const filas = ((data ?? []) as FilaMeDeben[]).map((f) => ({ ...f, monto: Number(f.monto) }));
  const pagos: PagoMeDeben[] = [];
  const PAGINA = 1000;
  for (let desde = 0; filas.length > 0; desde += PAGINA) {
    const r = await cliente
      .from("eos_me_deben_pagos_v293")
      .select("id,deuda_id,monto,fecha,movimiento_id")
      .eq("usuario_id", usuarioId)
      .order("id")
      .range(desde, desde + PAGINA - 1);
    if (r.error) throw r.error;
    const pagina = (r.data ?? []) as PagoMeDeben[];
    pagos.push(...pagina.map((p) => ({ ...p, monto: Number(p.monto) })));
    if (pagina.length < PAGINA) break;
  }
  return armarMeDeben(filas, pagos, hoy);
}

/* =========================================================
   VALIDACIÓN DE ENTRADA
========================================================= */

export type DatosMeDeben = Pick<FilaMeDeben, "nombre" | "telefono" | "moneda" | "monto" | "fecha" | "vence_el" | "nota">;

/** Un monto en número. Un texto como "1.500" se puede leer de dos maneras: lo lee la pantalla. */
export function montoValido(valor: unknown, moneda: string): number | null {
  if (typeof valor !== "number" || !Number.isFinite(valor) || valor > MONTO_MAXIMO) return null;
  const monto = redondearMonto(valor, moneda);
  return monto > 0 ? monto : null;
}

export const fechaPasada = (valor: unknown, hoy: string): string | null =>
  esFechaISOValida(valor) && /^(19|20)/.test(valor) && valor <= hoy ? valor : null;

/** Valida la fila entera; al editar, quien llama la completa con lo que ya había. */
export function validarMeDeben(body: Record<string, unknown>, hoy: string): { valor: DatosMeDeben } | { codigo: string; error: string } {
  const texto = (v: unknown) => (typeof v === "string" ? v.replace(/\s+/g, " ").trim() : "");

  const nombre = texto(body.nombre);
  if (!nombre || nombre.length > 80) return { codigo: "nombre_invalido", error: "Falta el nombre de quién te debe." };

  const telefono = texto(body.telefono) || null;
  if (telefono && telefono.length > 30) return { codigo: "telefono_invalido", error: "El teléfono no es válido." };

  const moneda = body.moneda ?? "PYG";
  if (typeof moneda !== "string" || !Object.hasOwn(MONEDAS, moneda)) {
    return { codigo: "moneda_invalida", error: "Esa moneda no está disponible." };
  }

  const monto = montoValido(body.monto, moneda);
  if (monto === null) return { codigo: "monto_invalido", error: "El monto no es válido." };

  const fecha = body.fecha === undefined || body.fecha === null ? hoy : fechaPasada(body.fecha, hoy);
  if (!fecha) return { codigo: "fecha_invalida", error: "La fecha en que le prestaste no es válida, o es futura." };

  const vence = body.vence_el || null;
  if (vence !== null && (!esFechaISOValida(vence) || vence < fecha || vence > "2100")) {
    return { codigo: "vencimiento_invalido", error: "La fecha en que quedaron no puede ser anterior al préstamo." };
  }

  const nota = texto(body.nota).slice(0, 300) || null;
  return { valor: { nombre, telefono, moneda, monto, fecha, vence_el: vence as string | null, nota } };
}
