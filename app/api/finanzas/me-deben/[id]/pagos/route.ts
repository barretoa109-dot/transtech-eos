import { randomUUID } from "node:crypto";

import { NextResponse } from "next/server";

import { registrarAuditoria, resumirMovimiento } from "@/lib/auditoria/registrar";
import { hoyEnParaguay, sumarDias } from "@/lib/fecha";
import { entrarPorAmbito, fallo, HEADERS } from "@/lib/finanzas/accesoPorAmbito";
import { fechaPasada, montoValido } from "@/lib/finanzas/meDeben";
import { createAdminClient } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

type Contexto = { params: Promise<{ id: string }> };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const ERRORES: Record<string, [number, string, string]> = {
  EOS_ME_DEBEN_NO_EXISTE: [404, "no_existe", "No encontramos esa deuda."],
  EOS_ME_DEBEN_MONTO_INVALIDO: [400, "monto_invalido", "El monto no es válido."],
  EOS_ME_DEBEN_EXCEDE_SALDO: [409, "excede_saldo", "Es más de lo que te debe. Anotá lo que falta o menos."],
};

function traducir(error: { message?: string }) {
  const conocido = Object.entries(ERRORES).find(([clave]) => error.message?.includes(clave));
  if (conocido) return fallo(...conocido[1]);
  console.error("Me deben: falló el pago:", error);
  return fallo(503, "no_disponible", "No pudimos guardarlo. Probá de nuevo.");
}

/**
 * Le devolvieron plata: `{ monto, fecha?, pago_id?, anotar_ingreso?, aunque_repetido? }`.
 *
 * Con `pago_id` (un uuid que elige la pantalla) repetir el pedido no cobra dos
 * veces. El ingreso se anota salvo que se mande `anotar_ingreso: false`. Si ya
 * hay un ingreso igual de esos días —el aviso del banco, un extracto—, responde
 * 409 `ingreso_repetido` sin guardar nada: la persona elige si es el mismo
 * (`anotar_ingreso: false`) o si es otro (`aunque_repetido: true`).
 */
export async function POST(request: Request, { params }: Contexto) {
  const { respuesta, acceso } = await entrarPorAmbito("", "personal", true);
  if (respuesta) return respuesta;
  const { supabase, duenio } = acceso;
  const { id } = await params;
  if (!UUID.test(id)) return fallo(...ERRORES.EOS_ME_DEBEN_NO_EXISTE);

  const body = ((await request.json().catch(() => null)) ?? {}) as Record<string, unknown>;
  const hoy = hoyEnParaguay();
  const fecha = body.fecha === undefined || body.fecha === null ? hoy : fechaPasada(body.fecha, hoy);
  if (!fecha) return fallo(400, "fecha_invalida", "La fecha no es válida, o es futura.");
  if (body.pago_id !== undefined && !(typeof body.pago_id === "string" && UUID.test(body.pago_id))) {
    return fallo(400, "pago_invalido", "El identificador del pago no es válido.");
  }
  const pagoId = (body.pago_id as string | undefined) ?? randomUUID();
  const anotar = body.anotar_ingreso !== false;

  const [deuda, previo] = await Promise.all([
    supabase.from("eos_me_deben_v293").select("nombre,moneda").eq("id", id).eq("usuario_id", duenio.id).maybeSingle(),
    supabase.from("eos_me_deben_pagos_v293").select("id").eq("id", pagoId).eq("usuario_id", duenio.id).maybeSingle(),
  ]);
  if (deuda.error || previo.error) return traducir(deuda.error ?? previo.error);
  if (!deuda.data) return fallo(...ERRORES.EOS_ME_DEBEN_NO_EXISTE);

  const { nombre, moneda } = deuda.data as { nombre: string; moneda: string };
  const monto = montoValido(body.monto, moneda);
  if (monto === null) return fallo(...ERRORES.EOS_ME_DEBEN_MONTO_INVALIDO);

  // Un reintento del mismo pago encontraría su propio ingreso.
  if (anotar && !previo.data && body.aunque_repetido !== true) {
    const { data, error } = await supabase
      .from("eos_movimientos_financieros")
      .select("id,descripcion,fecha")
      .eq("usuario_id", duenio.id)
      .eq("ambito", "personal")
      .eq("tipo", "ingreso")
      .eq("moneda", moneda)
      .eq("monto", monto)
      .gte("fecha", sumarDias(fecha, -2))
      .lte("fecha", sumarDias(fecha, 2))
      .limit(1);
    if (error) return traducir(error);
    if (data?.length) {
      return fallo(409, "ingreso_repetido", "Ya tenés anotado un ingreso igual en esos días. ¿Es este mismo?", { con: data[0] });
    }
  }

  const { data, error } = await supabase.rpc("eos_me_deben_cobrar_v293", {
    p_pago_id: pagoId,
    p_deuda_id: id,
    p_monto: monto,
    p_fecha: fecha,
    p_anotar_ingreso: anotar,
  });
  if (error) return traducir(error);

  if (data?.movimiento_id) {
    await registrarAuditoria(createAdminClient() as never, {
      usuarioId: duenio.id,
      evento: "movimiento_confirmado",
      origen: "panel",
      resumen: resumirMovimiento({
        tipo: "ingreso",
        monto,
        moneda,
        descripcion: `Devolución de ${nombre}`,
        fuente: "anotado al cobrar lo que te debían",
      }),
      referencia: String(data.movimiento_id),
      detalle: { tipo: "ingreso", monto, moneda, fecha },
    });
  }
  return NextResponse.json(data, { headers: HEADERS });
}

/** `?pago=<id>`: borra un pago mal cargado y el ingreso que se anotó con él. */
export async function DELETE(request: Request) {
  const { respuesta, acceso } = await entrarPorAmbito("", "personal", true);
  if (respuesta) return respuesta;
  const pago = new URL(request.url).searchParams.get("pago") ?? "";
  if (!UUID.test(pago)) return fallo(404, "no_existe", "No encontramos ese pago.");

  const { data, error } = await acceso.supabase.rpc("eos_me_deben_deshacer_v293", { p_pago_id: pago });
  return error ? traducir(error) : NextResponse.json(data, { headers: HEADERS });
}
