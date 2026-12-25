"use client";

import { useCallback } from "react";
import { useTranslations } from "use-intl";

import type { Unidad } from "@/lib/kpi/tipos";

import { useFormato } from "./regional/ProveedorRegional";

/** El nombre de un indicador en el idioma de la persona; el del servidor si es uno nuevo sin traducir. */
export function useNombreKPI() {
  const t = useTranslations("indicadores");

  return useCallback(
    (id: string, delServidor: string) => {
      const clave = `nombre.${id}` as "nombre.ganancia";
      return t.has(clave) ? t(clave) : delServidor;
    },
    [t],
  );
}

/** Lo mismo que `formatearValor` de `lib/kpi/formato`, con el formato y el idioma de la persona. */
export function useValorKPI() {
  const t = useTranslations("indicadores");
  const { dinero, numero, porcentaje } = useFormato();

  return useCallback(
    (valor: number, unidad: Unidad, moneda: string): string => {
      switch (unidad) {
        case "moneda":
          return dinero(valor, moneda);
        case "porcentaje":
          return porcentaje(valor, 1);
        case "dias":
          return t("dias", { dias: numero(valor, 1) });
        case "ratio":
          return numero(valor, 2);
        case "cantidad":
          return numero(valor, 1);
      }
    },
    [t, dinero, numero, porcentaje],
  );
}
