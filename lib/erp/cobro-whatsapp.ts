/**
 * Cobrarle a un cliente por WhatsApp, con el recordatorio ya escrito.
 *
 * Módulo chico y sin dependencias de servidor a propósito: lo usan el correo de avisos
 * (`riesgos-negocio.ts`) y la pantalla de Cartera, y esta no tiene por qué
 * cargar todo el detector de riesgos del servidor.
 */

import { nombreParaSaludar } from "./saludo.ts";

/** Quién debe, cuánto y desde hace cuántos días: lo que hace falta para ir a cobrarle. */
export type Deudor = { nombre: string; tipo?: string | null; monto: number; dias: number; telefono: string | null };

/**
 * El número listo para wa.me (solo dígitos, con el 595 de Paraguay), o null si
 * no se puede dejar seguro.
 *
 * Acepta "0981 123 456", "+595 981 123456", "981123456" y "595981123456". Lo
 * que no encaja en un celular o línea de Paraguay devuelve null: un enlace a un
 * número equivocado le llega a un desconocido, y no mandar el enlace es mejor.
 */
export function numeroParaWhatsApp(telefono: string | null | undefined): string | null {
  const digitos = (telefono ?? "").replace(/\D/g, "");
  if (!digitos) return null;

  let nacional: string;
  if (digitos.startsWith("595")) nacional = digitos.slice(3);
  else if (digitos.startsWith("0")) nacional = digitos.slice(1);
  else nacional = digitos;

  // Un celular paraguayo: 9 dígitos que empiezan en 9 (981 123 456).
  return /^9\d{8}$/.test(nacional) ? `595${nacional}` : null;
}

/** El enlace que abre WhatsApp con el recordatorio ya escrito. Null si no hay un número usable. */
export function enlaceDeCobro(
  deudor: Deudor,
  moneda: string,
  formatear: (monto: number, moneda: string) => string,
): string | null {
  const numero = numeroParaWhatsApp(deudor.telefono);
  if (!numero) return null;

  const nombre = nombreParaSaludar(deudor.nombre, deudor.tipo);
  const mensaje =
    `Hola${nombre ? ` ${nombre}` : ""}, te escribo para recordarte que tenés pendiente ${formatear(deudor.monto, moneda)}. ` +
    "¿Cuándo podés abonarlo? Gracias.";

  return `https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}`;
}
