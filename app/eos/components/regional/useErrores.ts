"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "use-intl";

import { MontoIlegible } from "@/lib/regional/formato";

/** Qué decir cuando algo no se pudo guardar o leer, en el idioma de la persona. */
export function useErrores() {
  const t = useTranslations("common");
  const idioma = useLocale();

  return useMemo(
    () => ({
      /** Al guardar un formulario: si fue un monto que no se entiende, dice cuál. */
      deGuardado: (e: unknown) =>
        e instanceof MontoIlegible
          ? t("monto.ilegible_texto", { texto: e.texto, ejemplo: e.ejemplo })
          : t("errores.no_guardo"),
      /** El servidor explica en español: en otro idioma se muestra el aviso general de la pantalla. */
      delServidor: (mensaje: unknown, respaldo: string) =>
        idioma === "es" && typeof mensaje === "string" && mensaje !== "" ? mensaje : respaldo,
    }),
    [t, idioma],
  );
}

/**
 * Un aviso guardado en el estado de una pantalla: se escribe al mostrarlo, así
 * cambia con el idioma. `delServidor` es la explicación de la API, si vino.
 */
export type Dicho<Clave extends string> = { clave: Clave; delServidor?: string };

/** Para un `catch`: la explicación de la API si el error la trae, y si no la clave. */
export function dichoDe<Clave extends string>(clave: Clave, e: unknown): Dicho<Clave> {
  return esExplicado(e) ? { clave, delServidor: e.message } : { clave };
}

/**
 * ¿El error trae un motivo escrito para la persona? Un corte de conexión llega como
 * `TypeError` y una respuesta rota como `SyntaxError`, los dos con el texto del navegador.
 */
export function esExplicado(e: unknown): e is Error {
  return e instanceof Error && !(e instanceof TypeError) && !(e instanceof SyntaxError);
}
