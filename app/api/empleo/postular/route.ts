import { NextResponse } from "next/server";
import { Resend } from "resend";

import {
  contenidoCoincide,
  extensionDeCv,
  leerPostulacion,
  mimeDeCv,
  nombreDelAdjunto,
  problemaDelCv,
  textoDelCorreo,
} from "@/lib/empleo/postulacion";
import { consumirCupo, respuestaSinCupo, secretoDelEntorno } from "@/lib/seguridad/limite";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";

export const runtime = "nodejs";

/** La casilla que eligió el dueño (26/12/2026). No se muestra en la página. */
const DESTINO = "transtecheos@gmail.com";
const CONTACTO = "ventas@transtech.com.py";

/**
 * Sale de no-reply@ y no de la persona: el flujo de n8n que contesta solo lee
 * esa misma casilla y saltea los correos del propio dominio. Así el CV no va
 * al modelo ni el postulante recibe una respuesta comercial.
 */
const REMITENTE = "TransTech EOS <no-reply@transtech.com.py>";

const NO_SE_PUDO = `No pudimos enviar tu postulación. Probá de nuevo o escribinos a ${CONTACTO} con tu CV.`;

/**
 * Recibe una postulación de /trabaja-con-nosotros y la manda por correo con el
 * CV adjunto. No se guarda en la base ni en el almacenamiento: queda en la
 * casilla de la empresa. Es pública, así que tiene cupo por visitante.
 */
export async function POST(request: Request) {
  let datos: FormData;
  try {
    datos = await request.formData();
  } catch {
    return fallo("No pudimos leer el formulario. Probá de nuevo.", 400);
  }

  // Campo invisible: una persona no lo completa, un bot simple sí.
  if (datos.get("website")) return NextResponse.json({ ok: true });

  const lectura = leerPostulacion(datos);
  if (!lectura.ok) return fallo(lectura.error, 400);
  const { postulacion } = lectura;

  const cv = datos.get("cv");
  if (!(cv instanceof File)) return fallo("Falta tu CV.", 400);
  const problema = problemaDelCv(cv);
  if (problema) return fallo(problema, 400);

  const extension = extensionDeCv(cv.name)!;
  const contenido = Buffer.from(await cv.arrayBuffer());
  if (!contenidoCoincide(contenido, extension)) {
    return fallo("No pudimos abrir ese archivo. Subí tu CV en PDF o Word.", 400);
  }

  if (!process.env.RESEND_API_KEY) {
    console.error("Postulación: falta RESEND_API_KEY.");
    return fallo(NO_SE_PUDO, 503);
  }

  try {
    // Después de validar, para que un error de tipeo no gaste cupo; antes del correo, que es lo que cuesta.
    const cupo = await consumirCupo(adminSinTipos(), {
      ruta: "/api/empleo/postular",
      cabeceras: request.headers,
      ventanaSegundos: 3600,
      maximo: 5,
      secreto: secretoDelEntorno(),
    });
    if (!cupo.permitido) {
      return respuestaSinCupo(cupo, "Ya recibimos varias postulaciones desde tu conexión. Probá de nuevo en una hora.");
    }

    const { error } = await new Resend(process.env.RESEND_API_KEY).emails.send({
      from: REMITENTE,
      to: [DESTINO],
      replyTo: postulacion.email,
      subject: `Postulación para vender EOS: ${postulacion.nombre}`,
      text: textoDelCorreo(postulacion),
      attachments: [
        {
          filename: nombreDelAdjunto(postulacion.nombre, extension),
          // En base64: como Buffer, el SDK lo escribe byte por byte y pesa cuatro veces más.
          content: contenido.toString("base64"),
          contentType: mimeDeCv(extension),
        },
      ],
    });
    if (error) {
      console.error("Postulación: Resend no la aceptó:", error.message);
      return fallo(NO_SE_PUDO, 502);
    }
    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error("Postulación: error inesperado:", error);
    return fallo(NO_SE_PUDO, 500);
  }
}

function fallo(error: string, status: number) {
  return NextResponse.json({ error }, { status, headers: { "Cache-Control": "no-store" } });
}
