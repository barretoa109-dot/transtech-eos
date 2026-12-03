/**
 * Los eventos del chat en streaming, en el cable entre `/api/eos` y la app.
 *
 * Formato SSE (`text/event-stream`): cada evento es
 *
 *     event: <tipo>
 *     data: <json en una sola línea>
 *
 * y una línea en blanco. Lo escribe `codificarEvento` en el servidor y lo lee
 * `crearLectorDeEventos` en el cliente; los dos viven acá para que no puedan
 * diverger. No importa nada de React ni de Node: corre en los dos lados.
 *
 * El contrato, en una línea: lo que va llegando (`paso`, `texto`) es una VISTA
 * PREVIA; el evento `final` trae el mismo cuerpo y el mismo estado HTTP que
 * habría devuelto `/api/eos` sin streaming, y es lo único que cuenta.
 */

/** Lo que `procesarMensajeEOS` y `conversar` avisan mientras trabajan. */
export type EventoVivo =
  /** Una etapa del trabajo, en palabras para la persona. Solo se emite lo que de verdad pasó. */
  | { tipo: "paso"; texto: string }
  /** Texto nuevo de la respuesta (ya sin el JSON que la envuelve). */
  | { tipo: "texto"; delta: string }
  /** Lo que se mostró no va a ser la respuesta (el turno se rehace con otro modelo, o sigue en n8n): borrar. */
  | { tipo: "reiniciar" };

/** Todo lo que viaja por el cable: lo anterior más el cierre. */
export type EventoDelCable = EventoVivo | { tipo: "final"; status: number; body: unknown };

export function codificarEvento(evento: EventoDelCable): string {
  const { tipo, ...datos } = evento;
  // JSON.stringify no deja saltos de línea sin escapar, así que cabe en una línea `data:`.
  return `event: ${tipo}\ndata: ${JSON.stringify(datos)}\n\n`;
}

const TIPOS = new Set(["paso", "texto", "reiniciar", "final"]);

/**
 * Lector incremental: se le pasa cada pedazo de texto que llega y devuelve los
 * eventos que quedaron completos. Lo que está a medias espera al próximo pedazo.
 * Los comentarios (`: ping`) y los eventos de tipo desconocido se ignoran.
 */
export function crearLectorDeEventos(): (pedazo: string) => EventoDelCable[] {
  let pendiente = "";

  return (pedazo: string) => {
    pendiente += pedazo.replace(/\r\n/g, "\n");
    const bloques = pendiente.split("\n\n");
    pendiente = bloques.pop() ?? "";

    const eventos: EventoDelCable[] = [];
    for (const bloque of bloques) {
      let tipo = "";
      let dato = "";
      for (const linea of bloque.split("\n")) {
        if (linea.startsWith("event:")) tipo = linea.slice(6).trim();
        else if (linea.startsWith("data:")) dato += linea.slice(5).trim();
      }
      if (!TIPOS.has(tipo)) continue;

      let datos: Record<string, unknown> = {};
      if (dato) {
        try {
          datos = JSON.parse(dato) as Record<string, unknown>;
        } catch {
          continue;
        }
      }

      if (tipo === "paso" && typeof datos.texto === "string") {
        eventos.push({ tipo: "paso", texto: datos.texto });
      } else if (tipo === "texto" && typeof datos.delta === "string") {
        eventos.push({ tipo: "texto", delta: datos.delta });
      } else if (tipo === "reiniciar") {
        eventos.push({ tipo: "reiniciar" });
      } else if (tipo === "final" && typeof datos.status === "number") {
        eventos.push({ tipo: "final", status: datos.status, body: datos.body });
      }
    }
    return eventos;
  };
}
