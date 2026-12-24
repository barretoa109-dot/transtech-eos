import { NextResponse } from "next/server";

import { miEmpresa } from "@/lib/empresa/acceso";
import { hoyEnParaguay } from "@/lib/fecha";
import { COLUMNAS_OFERTA, leerTopes, ofertaDesdeFila, validarOferta } from "@/lib/finanzas/ofertasPrestamo";
import { exigirModulo, exigirModuloParaEscribir } from "@/lib/modulos/acceso";
import { createClient } from "@/lib/supabase/server";
import type { ClienteSinTipos } from "@/lib/supabase/sin-tipos";

export const dynamic = "force-dynamic";

/**
 * Las ofertas de préstamo que la persona está comparando.
 *
 * EOS no manda nada a ningún banco: guarda lo que le ofrecieron y calcula.
 * `ambito=negocio` trabaja sobre la empresa activa. Todo va con el cliente de
 * la sesión, así que quién ve y quién edita lo decide la base (v287).
 */

const MAX_OFERTAS = 60;
const HEADERS = { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };

type Ambito = "personal" | "negocio";
type Acceso = {
  supabase: ClienteSinTipos;
  ambito: Ambito;
  /** La columna y el valor que dicen de quién son las ofertas. */
  duenio: { columna: "usuario_id" | "empresa_id"; id: string };
  permiso: "editar" | "ver";
};

function fallo(status: number, codigo: string, error: string, extra: object = {}) {
  return NextResponse.json({ codigo, error, ...extra }, { status, headers: HEADERS });
}

async function entrar(
  valorAmbito: unknown,
  escribir: boolean,
): Promise<{ respuesta: NextResponse; acceso?: undefined } | { respuesta?: undefined; acceso: Acceso }> {
  const ambito = valorAmbito ?? "personal";
  if (ambito !== "personal" && ambito !== "negocio") {
    return { respuesta: fallo(400, "ambito_invalido", "Elegí Personal o Negocio.") };
  }

  // En Personal no se mira el rol en la empresa: un contador invitado a un
  // negocio sigue pudiendo cargar lo suyo.
  const puerta =
    ambito === "personal"
      ? await exigirModulo("dashboard")
      : await (escribir ? exigirModuloParaEscribir : exigirModulo)("erp");
  if (puerta.respuesta) return { respuesta: puerta.respuesta };

  const supabase = (await createClient()) as ClienteSinTipos;
  if (ambito === "personal") {
    return {
      acceso: { supabase, ambito, duenio: { columna: "usuario_id", id: puerta.usuarioId }, permiso: "editar" },
    };
  }

  const empresaId = await miEmpresa(supabase);
  if (!empresaId) return { respuesta: fallo(409, "sin_empresa", "Todavía no tenés una empresa activa.") };

  const { data, error } = await supabase.rpc("eos_prestamos_permiso_v287", { p_empresa_id: empresaId });
  if (error) {
    console.error("Préstamos: no se pudo leer el permiso:", error);
    return { respuesta: fallo(503, "no_disponible", "No pudimos confirmar tus permisos. Probá de nuevo.") };
  }
  if (data !== "editar" && (escribir || data !== "ver")) {
    return { respuesta: fallo(403, "sin_permiso", "Tu rol en esta empresa no te da acceso a esto.") };
  }

  return { acceso: { supabase, ambito, duenio: { columna: "empresa_id", id: empresaId }, permiso: data } };
}

async function leerCuerpo(request: Request): Promise<Record<string, unknown> | null> {
  const body = await request.json().catch(() => null);
  return body && typeof body === "object" && !Array.isArray(body) ? body : null;
}

function esUuid(valor: unknown): valor is string {
  return typeof valor === "string" && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(valor);
}

const mesActual = () => hoyEnParaguay().slice(0, 7);

/** `?ambito=personal|negocio`. Trae también los topes, para la calculadora en vivo. */
export async function GET(request: Request) {
  const { respuesta, acceso } = await entrar(new URL(request.url).searchParams.get("ambito"), false);
  if (respuesta) return respuesta;
  const { supabase, ambito, duenio, permiso } = acceso;

  try {
    const [topes, ofertas] = await Promise.all([
      leerTopes(supabase),
      supabase
        .from("eos_prestamo_ofertas_v287")
        .select(COLUMNAS_OFERTA)
        .eq("ambito", ambito)
        .eq(duenio.columna, duenio.id)
        .order("creado_en", { ascending: false }),
    ]);
    if (ofertas.error) throw ofertas.error;

    const mes = mesActual();
    return NextResponse.json(
      {
        ambito,
        permiso,
        mes_actual: mes,
        topes,
        ofertas: ofertas.data.map((f: Record<string, unknown>) => ofertaDesdeFila(f, topes, mes)),
      },
      { headers: HEADERS },
    );
  } catch (error) {
    console.error("Préstamos: no se pudieron leer las ofertas:", error);
    return fallo(503, "no_disponible", "No pudimos cargar tus ofertas.");
  }
}

/** `{ ambito, entidad, entrada }`. */
export async function POST(request: Request) {
  const body = await leerCuerpo(request);
  if (!body) return fallo(400, "cuerpo_invalido", "Cuerpo inválido.");

  const { respuesta, acceso } = await entrar(body.ambito, true);
  if (respuesta) return respuesta;
  const { supabase, ambito, duenio } = acceso;

  const oferta = validarOferta(body);
  if ("codigo" in oferta) return fallo(400, oferta.codigo, oferta.error);

  try {
    const { count, error: errorConteo } = await supabase
      .from("eos_prestamo_ofertas_v287")
      .select("id", { count: "exact", head: true })
      .eq("ambito", ambito)
      .eq(duenio.columna, duenio.id);
    if (errorConteo) throw errorConteo;
    if ((count ?? 0) >= MAX_OFERTAS) {
      return fallo(400, "demasiadas_ofertas", `Ya tenés ${MAX_OFERTAS} ofertas guardadas. Borrá alguna para sumar otra.`);
    }

    const { data, error } = await supabase
      .from("eos_prestamo_ofertas_v287")
      .insert({ ...oferta.fila, ambito, [duenio.columna]: duenio.id })
      .select(COLUMNAS_OFERTA)
      .single();
    if (error) throw error;

    return NextResponse.json(
      { oferta: ofertaDesdeFila(data, await leerTopes(supabase), mesActual()) },
      { status: 201, headers: HEADERS },
    );
  } catch (error) {
    console.error("Préstamos: no se pudo guardar la oferta:", error);
    return fallo(503, "no_disponible", "No pudimos guardar la oferta.");
  }
}

/** `{ ambito, id, version, entidad, entrada }`. La oferta entera, no un parche. */
export async function PATCH(request: Request) {
  const body = await leerCuerpo(request);
  if (!body) return fallo(400, "cuerpo_invalido", "Cuerpo inválido.");
  if (!esUuid(body.id)) return fallo(400, "id_invalido", "Oferta inválida.");
  if (!Number.isInteger(body.version)) return fallo(400, "version_invalida", "Falta la versión de la oferta.");

  const { respuesta, acceso } = await entrar(body.ambito, true);
  if (respuesta) return respuesta;
  const { supabase, ambito, duenio } = acceso;

  const oferta = validarOferta(body);
  if ("codigo" in oferta) return fallo(400, oferta.codigo, oferta.error);

  try {
    const topes = await leerTopes(supabase);
    const { data, error } = await supabase
      .from("eos_prestamo_ofertas_v287")
      .update(oferta.fila)
      .eq("id", body.id)
      .eq("ambito", ambito)
      .eq(duenio.columna, duenio.id)
      .eq("version", body.version)
      .select(COLUMNAS_OFERTA)
      .maybeSingle();
    if (error) throw error;
    if (data) {
      return NextResponse.json({ oferta: ofertaDesdeFila(data, topes, mesActual()) }, { headers: HEADERS });
    }

    // No cambió nada: o no existe, o alguien la editó antes.
    const { data: actual, error: errorActual } = await supabase
      .from("eos_prestamo_ofertas_v287")
      .select(COLUMNAS_OFERTA)
      .eq("id", body.id)
      .eq("ambito", ambito)
      .eq(duenio.columna, duenio.id)
      .maybeSingle();
    if (errorActual) throw errorActual;
    if (!actual) return fallo(404, "no_encontrada", "Esa oferta ya no está.");

    return fallo(409, "version_vieja", "Esta oferta cambió mientras la editabas.", {
      oferta: ofertaDesdeFila(actual, topes, mesActual()),
    });
  } catch (error) {
    console.error("Préstamos: no se pudo actualizar la oferta:", error);
    return fallo(503, "no_disponible", "No pudimos guardar los cambios.");
  }
}

/** `?id=…&ambito=…`. */
export async function DELETE(request: Request) {
  const parametros = new URL(request.url).searchParams;
  const id = parametros.get("id");
  if (!esUuid(id)) return fallo(400, "id_invalido", "Oferta inválida.");

  const { respuesta, acceso } = await entrar(parametros.get("ambito"), true);
  if (respuesta) return respuesta;
  const { supabase, ambito, duenio } = acceso;

  const { data, error } = await supabase
    .from("eos_prestamo_ofertas_v287")
    .delete()
    .eq("id", id)
    .eq("ambito", ambito)
    .eq(duenio.columna, duenio.id)
    .select("id");
  if (error) {
    console.error("Préstamos: no se pudo borrar la oferta:", error);
    return fallo(503, "no_disponible", "No pudimos borrar la oferta.");
  }
  if (data.length === 0) return fallo(404, "no_encontrada", "Esa oferta ya no está.");
  return NextResponse.json({ ok: true }, { headers: HEADERS });
}
