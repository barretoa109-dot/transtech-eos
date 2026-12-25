import { createTranslator } from "use-intl/core";

import type { Archivo, Idioma } from "./idiomas.ts";

/**
 * La forma de los textos sale de los archivos en español: una clave que no
 * existe ahí no compila.
 */
export type Textos = {
  common: typeof import("../../mensajes/es/common.json");
  ajustes: typeof import("../../mensajes/es/ajustes.json");
  loans: typeof import("../../mensajes/es/loans.json");
};

declare module "use-intl" {
  interface AppConfig {
    Locale: Idioma;
    Messages: Textos;
  }
}

type Rama = { [clave: string]: string | Rama };

/** La traducción encima del español: lo que falte queda en español. */
export function conRespaldo<T>(espanol: T, traduccion: unknown): T {
  if (typeof espanol === "string") {
    return (typeof traduccion === "string" && traduccion.trim() !== "" ? traduccion : espanol) as T;
  }
  const otra = (typeof traduccion === "object" && traduccion !== null ? traduccion : {}) as Rama;
  return Object.fromEntries(
    Object.entries(espanol as Rama).map(([clave, valor]) => [clave, conRespaldo(valor, otra[clave])]),
  ) as T;
}

/** Si aun así falta algo, nunca se muestra el nombre de una clave. */
export const sinTexto = () => "";

/** Para usar textos fuera de una pantalla (una ruta, un correo). */
export function crearTraductor<A extends Archivo>(idioma: Idioma, archivo: A, textos: Pick<Textos, A>) {
  return createTranslator({
    locale: idioma,
    messages: textos as Textos,
    namespace: archivo,
    getMessageFallback: sinTexto,
  });
}
