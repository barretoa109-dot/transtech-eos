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
