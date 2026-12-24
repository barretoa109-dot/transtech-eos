import { NextResponse } from "next/server";

import { leerPorPaginas } from "@/lib/avisos-paginas";
import { empresaDe } from "@/lib/empresa/acceso";
import { leerCartera } from "@/lib/erp/cartera-leer";
import { armarRecordatorios, DIAS_ENTRE_RECORDATORIOS } from "@/lib/erp/recordatorios";
import { hoyEnParaguay, sumarDias } from "@/lib/fecha";
import { formatearMonto } from "@/lib/finanzas/formato";
import { exigirModulo, exigirModuloParaEscribir } from "@/lib/modulos/acceso";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";

export const dynamic = "force-dynamic";

/**
 * A quién recordarle una deuda, con el mensaje escrito y el enlace a WhatsApp.
 *
 * EOS no le escribe a ningún cliente: la persona abre el enlace, revisa el
 * mensaje y lo manda ella. Después lo marca con el POST, para que no se le
 * insista al mismo cliente dos veces en la semana.
 */
export async function GET() {
  const puerta = await exigirModulo("erp");
  if (puerta.respuesta) return puerta.respuesta;

  const admin = adminSinTipos();
  const hoy = hoyEnParaguay();

  try {
    const empresaId = await empresaDe(admin, puerta.usuarioId);
    if (!empresaId) return responder({ recordatorios: [] });

    const [{ documentos }, enviados] = await Promise.all([
      leerCartera(admin, puerta.usuarioId, "cobrar"),
      leerPorPaginas<{ contacto_id: string; enviado_en: string }>((desde, hasta) =>
        admin
          .from("eos_erp_recordatorios_v284")
          .select("contacto_id,enviado_en")
          .eq("empresa_id", empresaId)
          .gte("enviado_en", `${sumarDias(hoy, -DIAS_ENTRE_RECORDATORIOS * 8)}T00:00:00Z`)
          .order("enviado_en")
          .order("id")
          .range(desde, hasta),
      ),
    ]);
    // Sin la historia no se sabe si ya se le escribió: se muestra igual y se dice.
    if (enviados.error) console.error("Cobros: no se pudieron leer los recordatorios:", enviados.error);

    const ultimos = new Map(enviados.filas.map((e) => [e.contacto_id, hoyEnParaguay(new Date(e.enviado_en))]));
    return responder({
      recordatorios: armarRecordatorios({ hoy, documentos, ultimos, formatear: formatearMonto }),
      sin_historial: Boolean(enviados.error),
    });
  } catch (error) {
    console.error("Cobros: no se pudieron armar los recordatorios:", error);
    return responder({ error: "No pudimos leer lo que te deben." }, 503);
  }
}

/** `{ contacto_id }`: la persona ya le escribió. */
export async function POST(request: Request) {
  const puerta = await exigirModuloParaEscribir("erp");
  if (puerta.respuesta) return puerta.respuesta;

  const cuerpo = (await request.json().catch(() => null)) as { contacto_id?: unknown } | null;
  const contactoId = typeof cuerpo?.contacto_id === "string" ? cuerpo.contacto_id : "";
  if (!/^[0-9a-f-]{36}$/i.test(contactoId)) return responder({ error: "Cliente no encontrado." }, 404);

  const admin = adminSinTipos();
  const empresaId = await empresaDe(admin, puerta.usuarioId);
  if (!empresaId) return responder({ error: "Cliente no encontrado." }, 404);

  // El cliente tiene que ser de esta empresa.
  const { data: contacto, error: contactoError } = await admin
    .from("eos_crm_contactos")
    .select("id")
    .eq("id", contactoId)
    .eq("empresa_id", empresaId)
    .maybeSingle();
  if (contactoError) {
    console.error("Cobros: no se pudo leer el cliente:", contactoError);
    return responder({ error: "No pudimos anotarlo. Probá de nuevo." }, 503);
  }
  if (!contacto) return responder({ error: "Cliente no encontrado." }, 404);

  const { error } = await admin
    .from("eos_erp_recordatorios_v284")
    .insert({ empresa_id: empresaId, contacto_id: contactoId, usuario_id: puerta.usuarioId });
  if (error) {
    console.error("Cobros: no se pudo anotar el recordatorio:", error);
    return responder({ error: "No pudimos anotarlo. Probá de nuevo." }, 503);
  }
  return responder({ ok: true });
}

function responder(cuerpo: unknown, status = 200) {
  return NextResponse.json(cuerpo, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" },
  });
}
