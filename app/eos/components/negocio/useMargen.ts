"use client";

import { useTranslations } from "use-intl";

import type { Margen } from "@/lib/erp/margen";

import { useFormato } from "../regional/ProveedorRegional";

/** "30% de margen · 43% sobre el costo". Un decimal: más es precisión falsa. */
export function useMargen() {
  const t = useTranslations("negocio.margen");
  const { numero, dinero } = useFormato();

  return {
    texto(margen: Margen): string {
      if (!margen.conocido) return t(margen.motivo === "sin-costo" ? "sin_costo" : "sin_precio");
      return margen.pierde
        ? t("pierde", { margen: numero(Math.abs(margen.margen), 1) })
        : t("gana", { margen: numero(margen.margen, 1), marcaje: numero(margen.marcaje, 1) });
    },
    porUnidad(margen: Extract<Margen, { conocido: true }>, moneda: string): string {
      return t("por_unidad", {
        pierde: margen.pierde ? "si" : "no",
        monto: dinero(Math.abs(margen.ganancia), moneda),
      });
    },
  };
}
