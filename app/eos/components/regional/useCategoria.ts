"use client";

import { useCallback } from "react";
import { useTranslations } from "use-intl";

import { claveDeCategoria } from "@/lib/regional/textos";

/** El nombre de una categoría. Una que escribió la persona se muestra como la escribió. */
export function useCategoria(): (clave: string, etiqueta: string) => string {
  const t = useTranslations("common");
  return useCallback(
    (clave, etiqueta) => (t.has(claveDeCategoria(clave)) ? t(claveDeCategoria(clave)) : etiqueta),
    [t],
  );
}
