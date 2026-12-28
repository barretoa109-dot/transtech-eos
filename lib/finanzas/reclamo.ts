import { frase, type Frase } from "../regional/frases.ts";
import type { Hallazgo } from "./escudo.ts";
import { formatearMonto } from "./formato.ts";

/**
 * El reclamo por un cobro que señaló el Escudo, escrito para copiar o mandar.
 *
 * Es una plantilla por lo mismo que `negociacion.ts`: sale hacia un tercero, y
 * cada fecha y cada monto tienen que ser los que están anotados. EOS no lo
 * manda, no lo guarda y no promete que devuelvan la plata.
 *
 * Va siempre en español: lo lee un banco o un comercio de Paraguay.
 */

export type Reclamo = {
  asunto: string;
  mensaje: string;
  /** Abren el correo o WhatsApp con el texto puesto; a quién va lo elige la persona. */
  enlaces: { correo: string; whatsapp: string };
  revisar: Frase;
  primero: Frase;
  /** Dónde explica el BCP cómo reclamar después. */
  superintendencia: string;
};

export const MAX_ENTIDAD = 80;
const SUPERINTENDENCIA = "https://www.bcp.gov.py/consultas-frecuentes";

const enUnaLinea = (texto: string | null | undefined) => (texto ?? "").replace(/\s+/g, " ").trim();
const fechaLarga = (iso: string) => iso.slice(0, 10).split("-").reverse().join("/");

/** `null` para una suscripción: no es un cobro de más, se da de baja o se declara. */
export function redactarReclamo(opciones: {
  hallazgo: Hallazgo;
  entidad?: string | null;
  nombreUsuario?: string | null;
}): Reclamo | null {
  const { hallazgo: h } = opciones;
  const detalle = enUnaLinea(h.descripcion).slice(0, 120);
  const con = detalle ? ` con el detalle «${detalle}»` : "";
  const monto = formatearMonto(h.monto, h.moneda);
  const fecha = fechaLarga(h.fecha);

  let asunto: string;
  let cuerpo: string;
  switch (h.tipo) {
    case "debito_duplicado":
      asunto = `Reclamo por cobro duplicado del ${fecha}`;
      cuerpo =
        `El ${fecha} me figuran dos cobros iguales de ${monto}${con}.\n\n` +
        `Les pido que revisen el segundo y, si está duplicado, que me devuelvan ${monto}.`;
      break;
    case "cobro_repetido": {
      asunto = `Reclamo por cobro repetido del ${fecha}`;
      const antes = h.fechas.slice(0, -1).map(fechaLarga);
      cuerpo =
        `El ${fecha} me figura un cobro de ${monto}${con}. Es un cobro que me hacen una vez por mes, ` +
        `y ese mismo mes ya me habían cobrado el ${antes.join(" y el ")}.\n\n` +
        `Les pido que revisen el cobro del ${fecha} y, si está repetido, que me devuelvan ${monto}.`;
      break;
    }
    case "comision":
      asunto = `Reclamo por un cargo del ${fecha}`;
      cuerpo =
        h.habitual === null
          ? `El ${fecha} me figura un cargo de ${monto}${con}. No tengo registrado que me lo hayan cobrado en los últimos meses.\n\n` +
            `Les pido que me indiquen a qué corresponde y en qué parte del contrato o del tarifario figura. ` +
            `Si no corresponde, les pido que me devuelvan ${monto}.`
          : `El ${fecha} me figura un cargo de ${monto}${con}. Hasta ahora lo habitual era ${formatearMonto(h.habitual, h.moneda)}.\n\n` +
            `Les pido que me indiquen por qué subió y cuándo se me avisó. ` +
            `Si no corresponde, les pido que me devuelvan la diferencia.`;
      break;
    default:
      return null;
  }

  const entidad = enUnaLinea(opciones.entidad).slice(0, MAX_ENTIDAD);
  const nombre = enUnaLinea(opciones.nombreUsuario);
  const mensaje =
    `${entidad ? `Estimados de ${entidad}:` : "Estimados:"}\n\n${cuerpo}\n\n` +
    `Les pido también el número de este reclamo y la respuesta por escrito.` +
    (nombre ? `\n\nSaludos cordiales,\n${nombre}` : "");

  return {
    asunto,
    mensaje,
    enlaces: {
      correo: `mailto:?subject=${encodeURIComponent(asunto)}&body=${encodeURIComponent(mensaje.replaceAll("\n", "\r\n"))}`,
      whatsapp: `https://wa.me/?text=${encodeURIComponent(mensaje)}`,
    },
    revisar: frase("reclamo.revisar"),
    primero: frase("reclamo.primero"),
    superintendencia: SUPERINTENDENCIA,
  };
}
