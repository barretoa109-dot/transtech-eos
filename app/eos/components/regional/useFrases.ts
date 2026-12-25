"use client";

import { useMemo } from "react";
import { useLocale, useTranslations } from "use-intl";

import { diaConAnio, diaYMes } from "@/lib/eos/fecha-corta";
import { escribirFrase, type Frase, type Nombrado } from "@/lib/regional/frases";
import { useFormato } from "./ProveedorRegional";

/** Escribe en el idioma de la persona lo que redactó la lógica. Ver `lib/regional/frases.ts`. */
export function useFrases(): (f: Frase) => string {
  const t = useTranslations("servidor");
  const idioma = useLocale();
  const formato = useFormato();

  return useMemo(() => {
    const traducir = t as unknown as Parameters<typeof escribirFrase>[1];
    return (f) => escribirFrase(f, traducir, { ...formato, dia: (iso) => diaYMes(iso, idioma), fecha: (iso) => diaConAnio(iso, idioma) });
  }, [t, idioma, formato]);
}

/** El nombre de algo: lo que escribió la persona queda como está. */
export function useNombre(): (x: Nombrado) => string {
  const escribir = useFrases();
  return (x) => (x.frase ? escribir(x.frase) : x.descripcion);
}
