import { NextResponse } from "next/server";

import { registrarVarias, resumirMovimiento, type EntradaAuditoria } from "@/lib/auditoria/registrar";
import { hoyEnParaguay } from "@/lib/fecha";
import { idDeMovimiento } from "@/lib/finanzas/captura";
import { leerEscudo, type Hallazgo } from "@/lib/finanzas/escudo";
import { guardarCaptura, leerPedido, type Pedido } from "@/lib/finanzas/guardarCaptura";
import { aprenderAmbito } from "@/lib/finanzas/reglasAmbito";
import { exigirModuloParaEscribir } from "@/lib/modulos/acceso";
import { createAdminClient } from "@/lib/supabase-admin";
import type { ClienteSinTipos } from "@/lib/supabase/sin-tipos";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Guardar lo que la persona confirmó de una captura.
 *
 * `{ captura, movimientos: [{ indice, tipo, monto, moneda, fecha, descripcion,
 * ambito, categoria?, aunque_repetido? }] }`. Repetir el pedido no duplica nada.
 *
 * `escudo` trae lo que el Escudo señala de estos movimientos, por ámbito; `null`
 * si no se pudo revisar, que no es lo mismo que no haber encontrado nada.
 */
export async function POST(request: Request) {
  const supabase = (await createClient()) as ClienteSinTipos;
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) return responder({ error: "Sesión no válida." }, 401);

  const pedido = leerPedido(await request.json().catch(() => null), hoyEnParaguay());
  if ("error" in pedido) return responder({ error: pedido.error }, 400);

  // Lo del negocio es del ERP (v263), y un rol de solo lectura no carga nada.
  if (pedido.movimientos.some((m) => m.ambito === "negocio")) {
    const puerta = await exigirModuloParaEscribir("erp");
    if (puerta.respuesta) return puerta.respuesta;
  }

  try {
    const { guardados, ya_guardados, repetidos } = await guardarCaptura(supabase, user.id, pedido);
    await aprenderAmbito(supabase, guardados);

    await registrarVarias(
      createAdminClient() as never,
      guardados.map(
        (m): EntradaAuditoria => ({
          usuarioId: user.id,
          evento: "movimiento_confirmado",
          origen: "documento",
          resumen: resumirMovimiento({ ...m, fuente: "un archivo que subiste y confirmaste" }),
          referencia: m.id,
          detalle: { tipo: m.tipo, monto: m.monto, moneda: m.moneda, fecha: m.fecha, ambito: m.ambito },
        }),
      ),
    );

    return responder({
      ok: true,
      guardados: guardados.map((m) => ({ indice: m.indice, id: m.id })),
      ya_guardados,
      repetidos,
      escudo: await revisarConEscudo(supabase, user.id, pedido),
    });
  } catch (error) {
    console.error("Captura: no se pudo guardar:", error);
    return responder({ error: "No pudimos guardarlo. Probá de nuevo: lo que ya entró no se duplica." }, 503);
  }
}

async function revisarConEscudo(
  supabase: ClienteSinTipos,
  usuarioId: string,
  pedido: Pedido,
): Promise<(Hallazgo & { ambito: "personal" | "negocio" })[] | null> {
  const ids = new Set(pedido.movimientos.map((m) => idDeMovimiento(usuarioId, pedido.captura, m.indice)));
  const ambitos = [...new Set(pedido.movimientos.map((m) => m.ambito))];
  try {
    const escudos = await Promise.all(ambitos.map((a) => leerEscudo(supabase, usuarioId, a, hoyEnParaguay())));
    return escudos.flatMap((e, i) =>
      e.hallazgos.filter((h) => h.movimientos.some((id) => ids.has(id))).map((h) => ({ ...h, ambito: ambitos[i] })),
    );
  } catch (error) {
    // Los movimientos ya quedaron guardados: esto no puede hacer fallar el pedido.
    console.error("Captura: el Escudo no pudo revisar lo guardado:", error);
    return null;
  }
}

function responder(cuerpo: unknown, status = 200) {
  return NextResponse.json(cuerpo, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" },
  });
}
