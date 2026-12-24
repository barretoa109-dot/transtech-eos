import { after, NextResponse } from "next/server";

import { MAX_BASE64_TOTAL } from "@/lib/eos/adjuntos";
import { sumarCostoIA } from "@/lib/eos/costo-ia";
import { empresaDe } from "@/lib/empresa/acceso";
import { leerCartera } from "@/lib/erp/cartera-leer";
import { normalizarNumero, ventasDelComprobante } from "@/lib/erp/comprobante-usado";
import { conciliarComprobante } from "@/lib/erp/conciliar-cobro";
import { hoyEnParaguay } from "@/lib/fecha";
import { exigirModuloParaEscribir } from "@/lib/modulos/acceso";
import { leerComprobante } from "@/lib/pagos/comprobante-ia";
import { secretoDelEntorno } from "@/lib/seguridad/limite";
import { dentroDeRafaga } from "@/lib/seguridad/rafaga";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 60;

const TIPOS = ["image/jpeg", "image/png", "image/webp", "application/pdf"];

/**
 * Leer el comprobante que mandó un cliente y decir de qué venta parece ser.
 * `{ tipo, base64 }`.
 *
 * No guarda la imagen ni registra nada. El cobro se confirma en
 * `POST /api/erp/cobranzas` con el número de operación en `comprobante`.
 */
export async function POST(request: Request) {
  const puerta = await exigirModuloParaEscribir("erp");
  if (puerta.respuesta) return puerta.respuesta;
  const { usuarioId } = puerta;

  const cuerpo = (await request.json().catch(() => null)) as { tipo?: unknown; base64?: unknown } | null;
  const mime = typeof cuerpo?.tipo === "string" ? cuerpo.tipo.toLowerCase() : "";
  const base64 = typeof cuerpo?.base64 === "string" ? cuerpo.base64 : "";
  if (!TIPOS.includes(mime)) return responder({ error: "Subí una foto (JPG o PNG) o un PDF." }, 415);
  if (!base64) return responder({ error: "No recibí el archivo." }, 400);
  if (base64.length > MAX_BASE64_TOTAL) return responder({ error: "El archivo es muy pesado." }, 413);

  const admin = adminSinTipos();
  const rafaga = await dentroDeRafaga(admin, usuarioId, secretoDelEntorno());
  if (!rafaga.permitido) return responder({ error: "Llegaron muchos archivos seguidos. Esperá un minuto y seguimos." }, 429);

  let costoUsd = 0;
  const lectura = await leerComprobante({ mime, base64 }, { conOrigen: true, alCosto: (usd) => (costoUsd += usd) });
  if (costoUsd > 0) after(() => sumarCostoIA(usuarioId, costoUsd, { avisar: true }));

  if (!lectura) return responder({ error: "No pudimos leer el comprobante. Probá de nuevo o con una foto más nítida." }, 502);
  if (!lectura.es_comprobante) return responder({ error: "Eso no parece un comprobante de pago." }, 422);

  try {
    const numero = normalizarNumero(lectura.numero_operacion);
    const empresaId = await empresaDe(admin, usuarioId);
    const [{ documentos }, usado] = await Promise.all([
      leerCartera(admin, usuarioId, "cobrar"),
      numero && empresaId ? ventasDelComprobante(admin, empresaId, numero) : [],
    ]);

    return responder({
      comprobante: {
        numero,
        monto: lectura.monto,
        moneda: lectura.moneda ?? "PYG",
        fecha: lectura.fecha,
        pagador: lectura.titular_origen ?? null,
        entidad: lectura.entidad_origen,
        // Para que la persona vea si la plata fue a su cuenta y no a otra.
        destinatario: lectura.titular_destino,
        banco_destino: lectura.banco_destino,
      },
      ya_usado: usado,
      ...conciliarComprobante(lectura, documentos, hoyEnParaguay()),
    });
  } catch (error) {
    console.error("Cobros: no se pudo comparar el comprobante:", error);
    return responder({ error: "No pudimos compararlo con tus ventas. Probá de nuevo." }, 503);
  }
}

function responder(cuerpo: unknown, status = 200) {
  return NextResponse.json(cuerpo, {
    status,
    headers: { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" },
  });
}
