import type { SeccionEOS } from "../../app/eos/components/espacios.ts";

type TextosDeParte = { etiqueta: string; explica?: string; busca?: string };
export type TextosDeSecciones = Record<
  string,
  { etiqueta: string; detalle: string; partes: Record<string, TextosDeParte> } | undefined
>;

/**
 * Una sección con los textos de `mensajes/<idioma>/secciones.json`. Lo que
 * todavía no esté ahí queda como en `espacios.ts`, en español.
 */
export function traducirSeccion(seccion: SeccionEOS, textos: TextosDeSecciones): SeccionEOS {
  const propios = textos[seccion.id];
  if (!propios) return seccion;
  return {
    ...seccion,
    etiqueta: propios.etiqueta,
    detalle: propios.detalle,
    partes: seccion.partes.map((parte) => ({ ...parte, ...propios.partes[parte.clave] })),
  };
}
