import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { hoyEnParaguay } from "@/lib/fecha";
import { monedaConocida } from "@/lib/finanzas/monedas";
import { leerTodas } from "@/lib/avisos-paginas";

export const dynamic = "force-dynamic";

/**
 * Dónde vive la plata del usuario.
 *
 * `eos_finanzas_politica.saldo_inicial` es un número único, y una PYME
 * paraguaya real tiene cuenta en un banco, algo en una cooperativa, saldo en
 * Tigo Money y efectivo en el cajón. Esta lista no reemplaza aquel saldo: lo
 * detalla, y sobre todo hace explícito **de qué cuentas EOS ve movimientos y
 * de cuáles no**.
 *
 * Ese último dato es el que sostiene la honestidad del panel: sin él, un
 * disponible real calculado sobre una sola cuenta parece el total del negocio.
 *
 * Se reemplaza la lista completa, como los fijos: el usuario piensa "estas son
 * mis cuentas", no "quiero editar la número 3".
 */

const MAX_CUENTAS = 25;
const MAXIMO_RAZONABLE = 999_999_999_999;

/*
 * Los siete que acepta la base.
 *
 * "otro" existe desde la v149, cuando el chat aprendió a declarar un saldo:
 * quien dice "tengo 3 millones en Ueno" no dijo si Ueno es un banco o una
 * financiera, y suponerlo sería inventarle un dato. La cuenta se crea sin
 * clasificar y la persona la clasifica acá.
 *
 * Tiene que estar en esta lista aunque la pantalla no lo ofrezca como opción
 * nueva: el PUT reemplaza la lista entera y descarta lo que no reconoce, así
 * que sin "otro" acá, guardar las cuentas borraría en silencio justo las que
 * creó el chat.
 */
const TIPOS = [
  "banco",
  "cooperativa",
  "financiera",
  "billetera",
  "efectivo",
  "tarjeta_credito",
  "otro",
];

const COLUMNAS =
  "id,nombre,tipo,institucion,moneda,saldo_declarado,saldo_declarado_el,recibe_avisos,activa";

export async function GET() {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Sesión no válida." }, { status: 401, headers: noStore() });
  }

  const { data, error } = await supabase
    .from("eos_finanzas_cuentas")
    .select(COLUMNAS)
    .eq("ambito", "personal")
    .eq("usuario_id", user.id)
    .eq("activa", true)
    .order("nombre");

  if (error) {
    console.error("No se pudieron leer las cuentas:", error);
    return NextResponse.json(
      { error: "No pudimos cargar tus cuentas." },
      { status: 500, headers: noStore() },
    );
  }

  const cuentas = data ?? [];
  const conAvisos = cuentas.filter(
    (c) => (c as unknown as { recibe_avisos: boolean }).recibe_avisos,
  ).length;

  const segunMovimientos = await calcularSegunMovimientos(
    supabase,
    cuentas as unknown as { id: string; moneda: string | null; saldo_declarado: number | null; saldo_declarado_el: string | null }[],
  );

  return NextResponse.json(
    {
      cuentas: cuentas.map((c) => ({
        ...c,
        segun_movimientos: segunMovimientos.get((c as unknown as { id: string }).id) ?? null,
      })),
      // Lo que EOS puede afirmar sobre su propia cobertura, sin adornos.
      cobertura: {
        total: cuentas.length,
        con_avisos: conAvisos,
        ciegas: cuentas.length - conAvisos,
      },
    },
    { headers: noStore() },
  );
}

/**
 * "Según tus movimientos": el saldo declarado + lo que se anotó después,
 * para cada cuenta que tiene `cuenta_id` en al menos un movimiento (v240).
 *
 * No reemplaza `saldo_declarado` — es un segundo número al lado, para que un
 * desvío se note y se pueda corregir. Misma aritmética que ya usa
 * `lib/finanzas/conciliacion.ts` a nivel global (ingreso suma, gasto resta,
 * compromiso no cuenta), acá filtrada por cuenta en vez de colapsada.
 *
 * `null` cuando la cuenta no tiene saldo declarado con fecha: sin un punto de
 * partida, no hay desde cuándo sumar.
 */
async function calcularSegunMovimientos(
  supabase: Awaited<ReturnType<typeof createClient>>,
  cuentas: { id: string; moneda: string | null; saldo_declarado: number | null; saldo_declarado_el: string | null }[],
): Promise<Map<string, number>> {
  const conPunto = cuentas.filter((c) => c.saldo_declarado !== null && c.saldo_declarado_el !== null);
  const hoy = hoyEnParaguay();
  const resultado = new Map<string, number>();
  if (conPunto.length === 0) return resultado;

  const { data: movimientos, error } = await leerTodas((a, b) =>
    supabase
      .from("eos_movimientos_financieros")
      .select("cuenta_id, tipo, monto, moneda, fecha")
      .eq("ambito", "personal")
      .in(
        "cuenta_id",
        conPunto.map((c) => c.id),
      )
      .order("fecha", { ascending: true })
      .order("id")
      .range(a, b),
  );

  if (error) {
    console.error("No se pudieron leer los movimientos para conciliar cuentas:", error);
    return resultado;
  }

  for (const c of conPunto) {
    const neto = (movimientos ?? [])
      .filter(
        (m) =>
          m.cuenta_id === c.id &&
          m.tipo !== "compromiso" &&
          // Otra moneda no se suma, y lo que está anotado para adelante todavía no pasó.
          monedaConocida(m.moneda as string | null) === monedaConocida(c.moneda) &&
          m.fecha > (c.saldo_declarado_el as string) &&
          m.fecha <= hoy,
      )
      .reduce((total, m) => total + (m.tipo === "ingreso" ? m.monto : -m.monto), 0);

    resultado.set(c.id, (c.saldo_declarado as number) + neto);
  }

  return resultado;
}

export async function PUT(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Sesión no válida." }, { status: 401, headers: noStore() });
  }

  let body: { cuentas?: unknown };
  try {
    body = (await request.json()) as { cuentas?: unknown };
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido." }, { status: 400, headers: noStore() });
  }

  if (!Array.isArray(body.cuentas)) {
    return NextResponse.json({ error: "Formato inválido." }, { status: 400, headers: noStore() });
  }

  if (body.cuentas.length > MAX_CUENTAS) {
    return NextResponse.json(
      { error: `Son demasiadas cuentas (máximo ${MAX_CUENTAS}).` },
      { status: 400, headers: noStore() },
    );
  }

  const hoy = hoyEnParaguay();
  const limpias = [];

  for (const cruda of body.cuentas as Record<string, unknown>[]) {
    const nombre = typeof cruda.nombre === "string" ? cruda.nombre.trim() : "";
    const tipo = typeof cruda.tipo === "string" && TIPOS.includes(cruda.tipo) ? cruda.tipo : null;

    // Igual que en los fijos: la pantalla permite renglones vacíos y no tiene
    // sentido devolver un error por una fila que el usuario no llenó.
    if (!tipo || nombre.length < 2) continue;

    const saldoCrudo = cruda.saldo_declarado;
    const tieneSaldo = saldoCrudo !== null && saldoCrudo !== undefined && saldoCrudo !== "";
    const saldo = tieneSaldo ? Number(saldoCrudo) : null;

    if (saldo !== null && (!Number.isFinite(saldo) || saldo < 0 || saldo > MAXIMO_RAZONABLE)) {
      // Saltearla la borraba: abajo se reemplaza la lista entera.
      return NextResponse.json(
        { error: `El saldo de ${nombre.slice(0, 80)} no se entiende. No se guardó nada.` },
        { status: 400, headers: noStore() },
      );
    }

    limpias.push({
      id: cruda.id,
      usuario_id: user.id,
      nombre: nombre.slice(0, 80),
      tipo,
      institucion:
        typeof cruda.institucion === "string" ? cruda.institucion.trim().slice(0, 80) || null : null,
      moneda: cruda.moneda === "USD" ? "USD" : "PYG",
      saldo_declarado: saldo === null ? null : Math.round(saldo * 100) / 100,
      // La restricción de la base exige fecha si hay saldo, y con razón: un
      // saldo sin fecha no se puede interpretar dos meses después.
      //
      // Quien reenvía un saldo sin tocarlo manda su fecha: ponerle la de hoy
      // haría que lo anotado desde entonces dejara de descontarse.
      saldo_declarado_el: saldo === null ? null : fechaPasada(cruda.saldo_declarado_el, hoy) ?? hoy,
      recibe_avisos: cruda.recibe_avisos === true,
      activa: true,
    });
  }

  /*
   * Lo que ya existía se actualiza con su mismo id; lo nuevo se agrega; lo que
   * no vino se borra, y al final.
   *
   * Antes se borraba todo y se volvía a crear: cada guardado desenganchaba los
   * movimientos de su cuenta (`cuenta_id` queda en null al borrarla), y si el
   * alta fallaba la persona se quedaba sin ninguna.
   *
   * Todo va acotado al ámbito personal, que es el que esta pantalla edita. Sin
   * ese filtro, guardar las cuentas de la persona borraría las del negocio.
   */
  const { data: previas, error: previasError } = await supabase
    .from("eos_finanzas_cuentas")
    .select("id")
    .eq("ambito", "personal")
    .eq("usuario_id", user.id);

  if (previasError) return noSeGuardo("leer", previasError);

  const propias = new Set((previas ?? []).map((c) => (c as unknown as { id: string }).id));
  const quedan = new Set<string>();
  const nuevas = [];

  for (const { id, ...cuenta } of limpias) {
    if (typeof id !== "string" || !propias.has(id) || quedan.has(id)) {
      nuevas.push(cuenta);
      continue;
    }
    quedan.add(id);
    const { error } = await supabase
      .from("eos_finanzas_cuentas")
      .update(cuenta)
      .eq("id", id)
      .eq("ambito", "personal")
      .eq("usuario_id", user.id);
    if (error) return noSeGuardo("actualizar", error);
  }

  if (nuevas.length > 0) {
    const { error } = await supabase.from("eos_finanzas_cuentas").insert(nuevas);
    if (error) return noSeGuardo("agregar", error);
  }

  const sobran = [...propias].filter((id) => !quedan.has(id));
  if (sobran.length > 0) {
    const { error } = await supabase
      .from("eos_finanzas_cuentas")
      .delete()
      .in("id", sobran)
      .eq("ambito", "personal")
      .eq("usuario_id", user.id);
    if (error) return noSeGuardo("borrar", error);
  }

  return NextResponse.json({ ok: true, guardadas: limpias.length }, { headers: noStore() });
}

function noSeGuardo(paso: string, error: unknown) {
  console.error(`No se pudieron guardar las cuentas (${paso}):`, error);
  return NextResponse.json({ error: "No pudimos guardar tus cuentas." }, { status: 500, headers: noStore() });
}

function fechaPasada(valor: unknown, hoy: string): string | null {
  if (typeof valor !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(valor) || valor > hoy) return null;
  const fecha = new Date(`${valor}T00:00:00Z`);
  return !Number.isNaN(fecha.getTime()) && fecha.toISOString().startsWith(valor) ? valor : null;
}

function noStore() {
  return { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };
}
