import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { exigirModulo, exigirModuloParaEscribir } from "@/lib/modulos/acceso";
import { leerSaldosDeCaja, miEmpresa } from "@/lib/empresa/acceso";
import type { Caja } from "@/lib/empresa/caja";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";
import { hoyEnParaguay } from "@/lib/fecha";
import { monedaConocida } from "@/lib/finanzas/monedas";
import { leerNumeroLocal } from "@/lib/finanzas/numeroLocal";
import { leerTodas } from "@/lib/avisos-paginas";

export const dynamic = "force-dynamic";

/**
 * Las cajas del negocio: dónde tiene la plata y cuánta.
 *
 * ============================================================
 * VA CON EL CLIENTE DE SESIÓN, NO CON `adminSinTipos()`
 * ============================================================
 *
 * Acá la RLS sí está activa, y la policy de la v120 es solo por empresa. Eso
 * significa que la frontera la pone la base y esta ruta no tiene que filtrar
 * nada a mano — que es exactamente donde se cuelan los errores en las rutas
 * que usan `service_role`.
 *
 * `eos_mi_empresa_v109()` resuelve sola quién pregunta, así que tampoco hay
 * forma de pedir la caja de otro por error.
 *
 * La única excepción es el saldo por moneda, que se lee con
 * `leerSaldosDeCaja`: ver el comentario en el GET.
 */

const TIPOS = new Set(["efectivo", "banco", "cooperativa", "financiera", "billetera"]);

function noStore() {
  return { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };
}

function textoCorto(valor: unknown, max = 80): string {
  return typeof valor === "string" ? valor.trim().slice(0, max) : "";
}

/** Solo `AAAA-MM-DD`. Cualquier otra cosa se rechaza en vez de adivinarse. */
function fechaValida(valor: unknown): string | null {
  return typeof valor === "string" && /^\d{4}-\d{2}-\d{2}$/.test(valor) ? valor : null;
}

/**
 * El monto tal como lo escribe alguien en Paraguay.
 *
 * Se acepta número o texto. Confundir el punto de miles con el decimal no da un
 * error chico, da uno de mil veces: la regla está en `leerNumeroLocal`.
 */
function montoValido(valor: unknown): number | null {
  if (typeof valor === "number") return Number.isFinite(valor) ? valor : null;
  if (typeof valor !== "string") return null;

  const limpio = valor.trim();
  const n = leerNumeroLocal(limpio.replace(/^-/, ""));
  return n !== null && limpio.startsWith("-") ? -n : n;
}

export async function GET() {
  const puerta = await exigirModulo("erp");
  if (puerta.respuesta) return puerta.respuesta;

  const supabase = await createClient();
  const empresaId = await miEmpresa(supabase);

  if (empresaId === null) {
    return NextResponse.json(
      { error: "Todavía no tenés una empresa activa." },
      { status: 409, headers: noStore() },
    );
  }

  const hoy = hoyEnParaguay();

  const [cajasRes, saldos] = await Promise.all([
    supabase
      .from("eos_empresa_cajas_v120")
      .select("id,nombre,tipo,moneda,saldo_declarado,saldo_declarado_el,activa")
      .order("creado_en", { ascending: true }),
    /*
     * El saldo sale de la misma función que usan contabilidad, el pronóstico y
     * el saldo libre. Va con el cliente de servicio porque los movimientos de
     * otro miembro del equipo no los deja ver la RLS y también mueven la caja;
     * la empresa ya la resolvió la sesión, arriba.
     */
    leerSaldosDeCaja(adminSinTipos(), empresaId, hoy).catch((error: unknown) => {
      console.error("Cajas: no se pudo calcular el saldo:", error);
      return null;
    }),
  ]);

  const segunMovimientos = await calcularSegunMovimientos(supabase, cajasRes.data ?? []);

  if (cajasRes.error) {
    console.error("Cajas: no se pudieron leer:", cajasRes.error);
    return NextResponse.json(
      { error: "No pudimos leer tus cajas." },
      { status: 503, headers: noStore() },
    );
  }

  if (saldos === null) {
    // Sin los movimientos el saldo saldría igual al declarado, o sea viejo.
    // Mejor no responder que responder un saldo que se quedó en el pasado.
    return NextResponse.json(
      { error: "No pudimos calcular tus saldos." },
      { status: 503, headers: noStore() },
    );
  }

  const cajas: Caja[] = (cajasRes.data ?? []).map((c: Record<string, unknown>) => ({
    id: String(c.id),
    nombre: String(c.nombre),
    tipo: String(c.tipo),
    moneda: monedaConocida(c.moneda as string | null),
    saldo_declarado: c.saldo_declarado === null ? null : Number(c.saldo_declarado),
    saldo_declarado_el: (c.saldo_declarado_el as string | null) ?? null,
    activa: c.activa === true,
  }));

  return NextResponse.json(
    {
      hoy,
      cajas: cajas.map((c) => ({ ...c, segun_movimientos: segunMovimientos.get(c.id) ?? null })),
      saldos,
    },
    { headers: noStore() },
  );
}

/**
 * "Según tus movimientos", por CAJA (no por moneda como `saldoDeHoy`):
 * declarado + lo anotado después con `caja_id` (v240/v242) en esa caja
 * puntual. `saldoDeHoy` de arriba sigue siendo el número principal — éste es
 * un segundo dato al lado, posible recién desde que los movimientos empezaron
 * a guardar a qué caja pertenecen.
 */
async function calcularSegunMovimientos(
  supabase: Awaited<ReturnType<typeof createClient>>,
  cajas: { id: unknown; moneda: unknown; saldo_declarado: unknown; saldo_declarado_el: unknown }[],
): Promise<Map<string, number>> {
  const conPunto = cajas
    .map((c) => ({
      id: String(c.id),
      moneda: monedaConocida(c.moneda as string | null),
      saldo_declarado: c.saldo_declarado === null ? null : Number(c.saldo_declarado),
      saldo_declarado_el: c.saldo_declarado_el as string | null,
    }))
    .filter((c): c is { id: string; moneda: string; saldo_declarado: number; saldo_declarado_el: string } =>
      c.saldo_declarado !== null && c.saldo_declarado_el !== null,
    );

  const hoy = hoyEnParaguay();
  const resultado = new Map<string, number>();
  if (conPunto.length === 0) return resultado;

  const { data: movs, error } = await leerTodas((a, b) =>
    supabase
      .from("eos_movimientos_financieros")
      .select("caja_id, tipo, monto, moneda, fecha")
      .eq("ambito", "negocio")
      .in(
        "caja_id",
        conPunto.map((c) => c.id),
      )
      .order("fecha", { ascending: true })
      .order("id")
      .range(a, b),
  );

  if (error) {
    console.error("Cajas: no se pudo calcular según movimientos:", error);
    return resultado;
  }

  for (const c of conPunto) {
    const neto = (movs ?? [])
      .filter(
        (m) =>
          m.caja_id === c.id &&
          m.tipo !== "compromiso" &&
          // Otra moneda no se suma, y lo que está anotado para adelante todavía no pasó.
          monedaConocida(m.moneda as string | null) === c.moneda &&
          m.fecha > c.saldo_declarado_el &&
          m.fecha <= hoy,
      )
      .reduce((total, m) => total + (m.tipo === "ingreso" ? m.monto : -m.monto), 0);

    resultado.set(c.id, c.saldo_declarado + neto);
  }

  return resultado;
}

export async function POST(request: Request) {
  const puerta = await exigirModuloParaEscribir("erp");
  if (puerta.respuesta) return puerta.respuesta;

  const supabase = await createClient();
  const empresaId = await miEmpresa(supabase);

  if (empresaId === null) {
    return NextResponse.json(
      { error: "Todavía no tenés una empresa activa." },
      { status: 409, headers: noStore() },
    );
  }

  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const nombre = textoCorto(body?.nombre);
  const tipo = textoCorto(body?.tipo) || "efectivo";

  if (!nombre) {
    return NextResponse.json(
      { error: "Poné un nombre para reconocerla." },
      { status: 400, headers: noStore() },
    );
  }
  if (!TIPOS.has(tipo)) {
    return NextResponse.json({ error: "Ese tipo no existe." }, { status: 400, headers: noStore() });
  }

  const saldo = montoValido(body?.saldo_declarado);
  const fecha = fechaValida(body?.saldo_declarado_el);
  const hoy = hoyEnParaguay();

  /*
   * O van los dos o no va ninguno. Un saldo sin fecha no se puede arrastrar y
   * envejece sin avisar; la base lo rechaza igual, pero acá el mensaje puede
   * decir qué falta en vez de devolver un error de constraint.
   */
  if (saldo !== null && fecha === null) {
    return NextResponse.json(
      { error: "Falta desde cuándo vale ese saldo." },
      { status: 400, headers: noStore() },
    );
  }
  if (fecha !== null && fecha > hoy) {
    return NextResponse.json(
      { error: "La fecha del saldo no puede ser futura." },
      { status: 400, headers: noStore() },
    );
  }

  const { data, error } = await supabase
    .from("eos_empresa_cajas_v120")
    .insert({
      empresa_id: empresaId,
      nombre,
      tipo,
      moneda: monedaConocida(textoCorto(body?.moneda, 3) || null),
      saldo_declarado: saldo,
      saldo_declarado_el: saldo === null ? null : fecha,
    })
    .select("id")
    .single();

  if (error) {
    console.error("Cajas: no se pudo crear:", error);
    return NextResponse.json(
      { error: "No pudimos crear la caja." },
      { status: 503, headers: noStore() },
    );
  }

  return NextResponse.json({ id: data.id }, { headers: noStore() });
}

/** Actualizar el saldo declarado, o cerrar la caja. */
export async function PATCH(request: Request) {
  const puerta = await exigirModuloParaEscribir("erp");
  if (puerta.respuesta) return puerta.respuesta;

  const supabase = await createClient();
  const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
  const id = textoCorto(body?.id, 40);

  if (!id) {
    return NextResponse.json({ error: "Falta la caja." }, { status: 400, headers: noStore() });
  }

  const cambios: Record<string, unknown> = {};

  if ("activa" in (body ?? {})) cambios.activa = body?.activa === true;

  if ("saldo_declarado" in (body ?? {})) {
    const saldo = montoValido(body?.saldo_declarado);
    const fecha = fechaValida(body?.saldo_declarado_el) ?? hoyEnParaguay();

    if (saldo === null) {
      return NextResponse.json(
        { error: "Ese monto no se entiende." },
        { status: 400, headers: noStore() },
      );
    }
    if (fecha > hoyEnParaguay()) {
      return NextResponse.json(
        { error: "La fecha del saldo no puede ser futura." },
        { status: 400, headers: noStore() },
      );
    }

    cambios.saldo_declarado = saldo;
    cambios.saldo_declarado_el = fecha;
  }

  if (Object.keys(cambios).length === 0) {
    return NextResponse.json({ error: "No hay nada que cambiar." }, { status: 400, headers: noStore() });
  }

  // Sin filtro por empresa a mano: la RLS ya impide tocar la de otro.
  const { error } = await supabase.from("eos_empresa_cajas_v120").update(cambios).eq("id", id);

  if (error) {
    console.error("Cajas: no se pudo actualizar:", error);
    return NextResponse.json(
      { error: "No pudimos guardar el cambio." },
      { status: 503, headers: noStore() },
    );
  }

  return NextResponse.json({ ok: true }, { headers: noStore() });
}
