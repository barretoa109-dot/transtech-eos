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
  budgets: typeof import("../../mensajes/es/budgets.json");
  cambio: typeof import("../../mensajes/es/cambio.json");
  cobros: typeof import("../../mensajes/es/cobros.json");
  cierre: typeof import("../../mensajes/es/cierre.json");
  extracto: typeof import("../../mensajes/es/extracto.json");
  medeben: typeof import("../../mensajes/es/medeben.json");
  marco: typeof import("../../mensajes/es/marco.json");
  secciones: typeof import("../../mensajes/es/secciones.json");
  inicio: typeof import("../../mensajes/es/inicio.json");
  finanzas: typeof import("../../mensajes/es/finanzas.json");
  agenda: typeof import("../../mensajes/es/agenda.json");
  negocio: typeof import("../../mensajes/es/negocio.json");
  crm: typeof import("../../mensajes/es/crm.json");
  empresa: typeof import("../../mensajes/es/empresa.json");
  indicadores: typeof import("../../mensajes/es/indicadores.json");
  aprendizaje: typeof import("../../mensajes/es/aprendizaje.json");
  chat: typeof import("../../mensajes/es/chat.json");
  cuenta: typeof import("../../mensajes/es/cuenta.json");
  planes: typeof import("../../mensajes/es/planes.json");
  entrada: typeof import("../../mensajes/es/entrada.json");
  pago: typeof import("../../mensajes/es/pago.json");
  servidor: typeof import("../../mensajes/es/servidor.json");
  bienvenida: typeof import("../../mensajes/es/bienvenida.json");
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

/**
 * La clave de una categoría de gastos. Puede ser una que escribió la persona:
 * se pregunta antes con `t.has`, y si no está se muestra tal cual.
 */
export const claveDeCategoria = (clave: string) => `categorias.${clave}` as "categorias.otros";
