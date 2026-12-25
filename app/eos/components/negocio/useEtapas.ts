"use client";

import { useCallback } from "react";
import { useTranslations } from "use-intl";

import { esEtapa, etiquetaDeEtapa } from "@/lib/crm/embudo";

/**
 * Cómo se llama una etapa del embudo.
 *
 * El nombre que eligió la empresa manda y no se traduce. El servidor manda el
 * de fábrica en español cuando no eligió ninguno: ese sí va en el idioma de la persona.
 */
export function useEtapas() {
  const t = useTranslations("crm.etapas");

  return useCallback(
    (clave: string, propia?: string) => {
      if (propia && propia !== etiquetaDeEtapa(clave)) return propia;
      return esEtapa(clave) ? t(clave) : clave;
    },
    [t],
  );
}
