import { createClient } from "@/lib/supabase/server";
import { MAX_ADJUNTOS, MAX_BASE64_TOTAL } from "@/lib/eos/adjuntos";
import {
  procesarMensajeEOS,
  normalizarArchivo,
  textoSeguro,
  MAX_MESSAGE_LENGTH,
  type ArchivoEOS,
} from "@/lib/eos/procesar-mensaje";
import { anotarLlegada, guardarRespuesta } from "@/lib/eos/respuestas-guardadas";
import { espacioDelPedido } from "@/lib/eos/espacio";
import { esAppNativa } from "@/lib/app-nativa/plataforma";
import { codificarEvento, type EventoDelCable, type EventoVivo } from "@/lib/eos/stream-eventos";

/*
 * Explícito, y no el valor por defecto de la plataforma: la app espera una
 * respuesta hasta un poco más que esto antes de rendirse (330 s), y las filas
 * "en proceso" del buzón vencen a los 320 s. Los tres números van juntos.
 */
export const maxDuration = 300;

function noStoreHeaders() {
  return {
    "Cache-Control": "private, no-store, max-age=0",
    Vary: "Cookie",
  };
}

/**
 * Los adjuntos del mensaje, ya validados.
 *
 * Acepta el campo nuevo (`archivos`, una lista) y el viejo (`archivo`, uno
 * solo). Los dos porque durante el despliegue conviven clientes de las dos
 * versiones: alguien con la pestaña abierta desde antes sigue mandando el
 * campo viejo, y su foto tiene que llegar igual.
 *
 * Cuando llegan los dos —que es lo que manda el cliente nuevo, a propósito,
 * para que n8n siga viendo el suyo— gana la lista y el suelto se ignora: es el
 * primero de la lista, así que sumarlo lo duplicaría.
 */
function normalizarArchivos(cuerpo: Record<string, unknown>): ArchivoEOS[] {
  const crudos = Array.isArray(cuerpo.archivos)
    ? cuerpo.archivos
    : cuerpo.archivo
      ? [cuerpo.archivo]
      : [];

  if (crudos.length > MAX_ADJUNTOS) {
    throw new Error(`Podés mandar hasta ${MAX_ADJUNTOS} archivos por mensaje.`);
  }

  const archivos: ArchivoEOS[] = [];

  for (const crudo of crudos) {
    const archivo = normalizarArchivo(crudo);
    if (archivo) archivos.push(archivo);
  }

  const total = archivos.reduce((suma, a) => suma + a.base64.length, 0);

  if (total > MAX_BASE64_TOTAL) {
    throw new Error("Los archivos adjuntos superan el tamaño máximo del mensaje.");
  }

  return archivos;
}

export async function POST(req: Request) {
  const supabase = await createClient();
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return Response.json(
      { respuesta: "Tu sesión no es válida o venció. Iniciá sesión nuevamente." },
      { status: 401, headers: noStoreHeaders() },
    );
  }

  let body: Record<string, unknown>;
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    return Response.json(
      { respuesta: "La solicitud enviada no es válida." },
      { status: 400, headers: noStoreHeaders() },
    );
  }

  let archivos: ArchivoEOS[];
  try {
    archivos = normalizarArchivos(body);
  } catch (error) {
    return Response.json(
      {
        respuesta:
          error instanceof Error ? error.message : "El archivo adjunto no es válido.",
      },
      { status: 400, headers: noStoreHeaders() },
    );
  }

  const mensaje = typeof body.mensaje === "string" ? body.mensaje.trim() : "";

  if (!mensaje && archivos.length === 0) {
    return Response.json(
      { respuesta: "Necesito recibir un mensaje o un archivo para poder ayudarte." },
      { status: 400, headers: noStoreHeaders() },
    );
  }

  if (mensaje.length > MAX_MESSAGE_LENGTH) {
    return Response.json(
      { respuesta: "El mensaje es demasiado extenso. Reducilo e intentá nuevamente." },
      { status: 413, headers: noStoreHeaders() },
    );
  }

  // El nombre que se usa si `usuarios.nombre` está vacío. El motor
  // compartido no sabe nada de la sesión de Supabase, así que se resuelve
  // acá con lo que ya tenemos del `user` autenticado.
  const nombreFallback =
    textoSeguro(user.user_metadata?.nombre, 120) ||
    textoSeguro(user.user_metadata?.name, 120) ||
    textoSeguro(user.email?.split("@")[0], 120);

  /*
   * Anotar que llegó, antes de trabajar (27/09/2026). Si la conexión del
   * teléfono se corta, la app pregunta si el pedido llegó y lo reenvía con el
   * mismo `request_id` si no. Un reenvío de algo que ya está acá no se procesa
   * otra vez: se contesta lo que hay. Ver `lib/eos/envio-confiable.ts`.
   */
  const llegada = await anotarLlegada(user.id, body.request_id);

  if (llegada.tipo === "terminado") {
    return Response.json(llegada.guardada.cuerpo, {
      status: llegada.guardada.estado_http,
      headers: noStoreHeaders(),
    });
  }

  if (llegada.tipo === "en_proceso") {
    return Response.json(
      { en_proceso: true, respuesta: "Ya recibí tu mensaje y lo estoy trabajando." },
      { status: 202, headers: noStoreHeaders() },
    );
  }

  if (llegada.tipo === "ajeno") {
    return Response.json(
      { respuesta: "La solicitud enviada no es válida." },
      { status: 400, headers: noStoreHeaders() },
    );
  }

  /*
   * Procesar el mensaje y dejar la respuesta en el buzón. Es lo mismo con y sin
   * streaming: la diferencia es solo si alguien escucha mientras tanto.
   */
  const trabajar = async (alEvento?: (evento: EventoVivo) => void) => {
    let resultado: Awaited<ReturnType<typeof procesarMensajeEOS>>;
    try {
      resultado = await procesarMensajeEOS(user.id, {
        mensaje,
        archivos,
        conversacionId: textoSeguro(body.conversacion_id, 120),
        historial: body.historial,
        origen: textoSeguro(body.origen, 50) || "eos-web",
        nuevoChat: body.nuevo_chat === true,
        cita: body.cita,
        requestId: body.request_id,
        nombreFallback,
        requestOrigin: new URL(req.url).origin,
        appNativa: esAppNativa(req.headers.get("user-agent")),
        /*
         * Desde qué espacio escribe: lo que decide si este mensaje lleva la
         * plata del negocio o la de la persona (v259).
         *
         * Lo manda el cliente porque es él quien lo sabe: la sesión no lo dice
         * y leerlo de la conversación costaría un viaje más a la base antes de
         * poder pedir el contexto, justo en el camino crítico del chat. Un
         * cliente viejo no lo manda, y entonces queda null — el contexto sale
         * mezclado, como hasta la v258, que es lo que ese cliente espera.
         *
         * No abre nada: todo lo que se lee sigue filtrado por `usuario_id`, y
         * lo único que elige este campo es cuál de los dos lados de la plata de
         * esa misma persona viaja en el prompt.
         */
        espacio: espacioDelPedido(body.ambito),
        alEvento,
      });
    } catch (error) {
      // Sin esto la fila quedaba "en proceso" y la app esperaba minutos por nada.
      console.error("EOS: el procesamiento del mensaje falló:", error);
      resultado = {
        status: 500,
        body: {
          respuesta:
            "EOS recibió tu mensaje, pero tuvo un problema procesándolo. Probá de nuevo en unos segundos.",
        },
      };
    }

    /*
     * Al buzón ANTES de responder (v196). Si el teléfono ya cortó la conexión,
     * esta es la única copia de la respuesta: la app la va a pedir a
     * `/api/eos/resultado` en vez de mostrar "no pude conectarme".
     *
     * Menos un "ese pedido ya está en curso / ya se procesó": pisaría la
     * respuesta de verdad del mismo `request_id`.
     */
    const code = (resultado.body as { code?: unknown }).code;
    const esRepeticion =
      code === "EOS_MESSAGE_REQUEST_IN_PROGRESS" || code === "EOS_MESSAGE_REQUEST_ALREADY_CONSUMED";

    if (!esRepeticion) {
      await guardarRespuesta(user.id, body.request_id, resultado.status, resultado.body);
    }

    return resultado;
  };

  /*
   * Streaming (opt-in en los dos lados): el servidor tiene que tener
   * `EOS_STREAMING=1` Y el cliente tiene que pedirlo con `stream: true`. Un
   * cliente viejo, o el servidor sin la bandera, siguen con el JSON de siempre.
   *
   * El cuerpo final y el buzón son EXACTAMENTE los de siempre (`trabajar`);
   * el stream solo agrega la vista previa de lo que va saliendo. Si el
   * teléfono corta la conexión, el trabajo sigue y la app recupera la
   * respuesta del buzón como antes.
   */
  if (body.stream === true && process.env.EOS_STREAMING === "1") {
    return respuestaEnStreaming(trabajar);
  }

  const resultado = await trabajar();

  return Response.json(resultado.body, {
    status: resultado.status,
    headers: noStoreHeaders(),
  });
}

/**
 * La respuesta como `text/event-stream`. Ver `lib/eos/stream-eventos.ts` para
 * el formato; el último evento (`final`) trae lo mismo que el JSON de siempre.
 */
function respuestaEnStreaming(
  trabajar: (alEvento: (evento: EventoVivo) => void) => Promise<{ status: number; body: unknown }>,
): Response {
  const codificador = new TextEncoder();
  let abierto = true;
  let latido: ReturnType<typeof setInterval> | undefined;

  const stream = new ReadableStream<Uint8Array>({
    async start(controlador) {
      // Si la persona cerró la pestaña, escribir falla: el trabajo sigue igual
      // (la respuesta ya va al buzón) y los avisos se descartan en silencio.
      const enviar = (evento: EventoDelCable) => {
        if (!abierto) return;
        try {
          controlador.enqueue(codificador.encode(codificarEvento(evento)));
        } catch {
          abierto = false;
        }
      };

      // Un comentario SSE cada 15 s: que ningún intermediario cierre la
      // conexión por quieta mientras n8n o una acción tardan.
      latido = setInterval(() => {
        if (!abierto) return;
        try {
          controlador.enqueue(codificador.encode(": ping\n\n"));
        } catch {
          abierto = false;
        }
      }, 15_000);

      enviar({ tipo: "paso", texto: "Leyendo tu mensaje" });

      try {
        const resultado = await trabajar(enviar);
        enviar({ tipo: "final", status: resultado.status, body: resultado.body });
      } catch (error) {
        console.error("EOS: el stream falló:", error);
        enviar({
          tipo: "final",
          status: 500,
          body: { respuesta: "EOS recibió tu mensaje, pero tuvo un problema procesándolo. Probá de nuevo en unos segundos." },
        });
      } finally {
        if (latido) clearInterval(latido);
        if (abierto) {
          try {
            controlador.close();
          } catch {
            // Ya cerrado por el cliente.
          }
        }
      }
    },
    cancel() {
      abierto = false;
      if (latido) clearInterval(latido);
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      // `no-transform`: que ninguna capa comprima o junte los pedazos.
      "Cache-Control": "private, no-store, no-transform, max-age=0",
      "X-Accel-Buffering": "no",
      Vary: "Cookie",
    },
  });
}
