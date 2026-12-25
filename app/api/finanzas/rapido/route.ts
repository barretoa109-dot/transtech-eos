import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase-admin";
import { registrarAuditoria, resumirMovimiento } from "@/lib/auditoria/registrar";
import { hoyEnParaguay, horaEnParaguay } from "@/lib/fecha";
import { etiquetar } from "@/lib/finanzas/ambito";
import { leerReglasAmbito } from "@/lib/finanzas/reglasAmbito";
import { confirmar, interpretar, noEsGastoSuelto } from "@/lib/finanzas/gastoRapido";
import { limpiarCategoria } from "@/lib/finanzas/destinos";

export const dynamic = "force-dynamic";

/**
 * El efectivo, en una línea.
 *
 * La única entrada manual que la doctrina permite: "entrada mínima por
 * excepción, nunca como flujo principal". Todo el diseño de esta ruta apunta a
 * que cueste lo mínimo posible.
 *
 * **No pide confirmación a propósito.** Un paso de "¿es correcto?" duplica la
 * fricción de la única vía que existe para tapar el punto ciego del efectivo, y
 * una vía que no se usa es igual a no tenerla. A cambio, la respuesta devuelve
 * lo que EOS entendió —"Salió ₲ 50.000 — nafta"— para que un error de lectura
 * se vea en el momento, cuando el usuario todavía se acuerda de cuánto gastó.
 *
 * Queda asentado en la bitácora inmutable como cualquier otro movimiento, con
 * su origen: es el único que dice "lo cargó el usuario a mano".
 */
export async function POST(request: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return NextResponse.json({ error: "Sesión no válida." }, { status: 401, headers: noStore() });
  }

  let body: { texto?: unknown; tipo?: unknown; categoria?: unknown; fecha?: unknown; cuenta_id?: unknown };
  try {
    body = (await request.json()) as {
      texto?: unknown;
      tipo?: unknown;
      categoria?: unknown;
      fecha?: unknown;
      cuenta_id?: unknown;
    };
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido." }, { status: 400, headers: noStore() });
  }

  const texto = typeof body.texto === "string" ? body.texto : "";

  // Una corrección o un fijo con importe no es un gasto nuevo (caso del 27/09).
  const alChat = noEsGastoSuelto(texto);
  if (alChat) {
    return NextResponse.json({ error: alChat, entendido: null }, { status: 400, headers: noStore() });
  }

  /*
   * Una transferencia entre cuentas propias no es ingreso ni gasto: el saldo
   * total no cambia. Esa va por el chat, que sabe registrar los dos lados.
   * Anotarla acá como gasto o ingreso inflaría uno de los dos totales.
   */
  if (/\btransfe/i.test(texto)) {
    return NextResponse.json(
      {
        error:
          "Una transferencia entre tus cuentas no es ingreso ni gasto. Decímela por el chat y la registro en las dos cuentas.",
        entendido: null,
      },
      { status: 400, headers: noStore() },
    );
  }

  /*
   * El botón "Anotar gasto" o "Anotar ingreso" decide el signo. La persona lo
   * eligió antes de escribir, así que no se lo discute el parser.
   */
  const tipoElegido: "gasto" | "ingreso" | null =
    body.tipo === "gasto" ? "gasto" : body.tipo === "ingreso" ? "ingreso" : null;
  const leido = interpretar(texto, hoyEnParaguay());
  const gasto = leido && tipoElegido ? { ...leido, tipo: tipoElegido } : leido;

  // Sin importe no se guarda nada. Mejor pedir de nuevo que inventar un
  // movimiento que después contamina el disponible real.
  if (!gasto) {
    return NextResponse.json(
      {
        error: "No me quedó claro el importe. Escribí uno solo, por ejemplo “gasté 50 mil en nafta”.",
        entendido: null,
      },
      { status: 400, headers: noStore() },
    );
  }

  /*
   * Categoría y fecha siguen siendo opcionales — "el usuario no categoriza"
   * (`destinos.ts`) sigue valiendo por defecto. Pero si la persona sí las
   * tocó en la ficha, esa elección manda sobre lo que EOS infirió del texto:
   * mismo criterio que ya rige la corrección manual desde "Movimientos".
   */
  const hoy = hoyEnParaguay();
  const fechaElegida = typeof body.fecha === "string" && /^\d{4}-\d{2}-\d{2}$/.test(body.fecha)
    ? body.fecha
    : null;
  if (fechaElegida && fechaElegida > hoy) {
    return NextResponse.json(
      { error: "La fecha no puede ser futura.", entendido: null },
      { status: 400, headers: noStore() },
    );
  }
  if (fechaElegida) gasto.fecha = fechaElegida;

  const categoriaElegida = typeof body.categoria === "string" ? limpiarCategoria(body.categoria) : "";

  /*
   * Cuenta: igual de opcional, igual criterio que categoría y fecha. La
   * ficha ya ofrece un `<select>` con las cuentas reales de la persona, así
   * que acá llega un id exacto, no un nombre a adivinar (eso es lo que hace
   * el resolver del lado del chat, donde sí hay que interpretar lo que
   * alguien dijo). Se valida que exista, sea personal y suya — RLS ya lo
   * garantiza porque esta consulta usa el cliente de la sesión, no el admin.
   * Un id viejo o ajeno simplemente no resuelve nada: el movimiento se
   * guarda igual, sin cuenta asignada, en vez de fallar por un dato que no
   * es indispensable.
   */
  const cuentaIdPedida =
    typeof body.cuenta_id === "string" && /^[0-9a-f-]{36}$/i.test(body.cuenta_id) ? body.cuenta_id : null;
  let cuentaId: string | null = null;
  if (cuentaIdPedida) {
    const { data: cuenta } = await supabase
      .from("eos_finanzas_cuentas")
      .select("id")
      .eq("id", cuentaIdPedida)
      .eq("ambito", "personal")
      .eq("activa", true)
      .maybeSingle();
    cuentaId = cuenta?.id ?? null;
  }

  const { data, error } = await supabase
    .from("eos_movimientos_financieros")
    .insert({
      usuario_id: user.id,
      tipo: gasto.tipo,
      monto: gasto.monto,
      moneda: gasto.moneda,
      descripcion: gasto.descripcion,
      fecha: gasto.fecha,
      categoria: categoriaElegida || null,
      cuenta_id: cuentaId,
      origen: "chat",
      metadata: { texto_original: texto.slice(0, 200), confianza: gasto.confianza },
    })
    .select("id")
    .single();

  if (error) {
    console.error("No se pudo guardar el movimiento rápido:", error);
    return NextResponse.json(
      { error: "No pudimos guardarlo. Probá de nuevo." },
      { status: 500, headers: noStore() },
    );
  }

  await registrarAuditoria(createAdminClient() as never, {
    usuarioId: user.id,
    evento: "movimiento_confirmado",
    origen: "chat",
    resumen: resumirMovimiento({
      tipo: gasto.tipo,
      monto: gasto.monto,
      moneda: gasto.moneda,
      descripcion: gasto.descripcion,
      fuente: "cargado por vos en una línea",
    }),
    referencia: (data?.id as string) ?? null,
    detalle: {
      tipo: gasto.tipo,
      monto: gasto.monto,
      moneda: gasto.moneda,
      fecha: gasto.fecha,
      confianza: gasto.confianza,
    },
  });

  // Se escribió en Personal y ahí queda. Si las reglas dicen que es del negocio,
  // se ofrece moverlo (`PATCH /api/finanzas/ambito/[id]`), no se lo mueve solo.
  const reglas = await leerReglasAmbito(supabase, user.id);
  const etiqueta = etiquetar(
    { descripcion: gasto.descripcion, fecha: gasto.fecha, hora: gasto.fecha === hoy ? horaEnParaguay() : null },
    reglas ?? [],
  );

  return NextResponse.json(
    {
      ok: true,
      ambito_sugerido: etiqueta?.ambito === "negocio" ? "negocio" : null,
      id: data?.id ?? null,
      // Lo que EOS entendió, en palabras. Es el mecanismo de corrección, no
      // una cortesía: sin confirmación previa, esto es la única defensa contra
      // una lectura equivocada.
      entendido: confirmar(gasto),
      movimiento: gasto,
    },
    { status: 201, headers: noStore() },
  );
}

function noStore() {
  return { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };
}
