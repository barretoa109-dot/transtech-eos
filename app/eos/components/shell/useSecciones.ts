"use client";

import { useMemo } from "react";
import { useMessages } from "use-intl";

import { traducirSeccion, type TextosDeSecciones } from "@/lib/regional/secciones";
import {
  buscarFunciones,
  SECCIONES,
  seccionesDe,
  type Espacio,
  type FuncionOcultable,
  type SeccionEOS,
  type SeccionId,
} from "../espacios";

/** El mapa de `espacios.ts` con los textos en el idioma de la persona. */
export function useSecciones() {
  const { secciones } = useMessages();

  return useMemo(() => {
    const traducir = (seccion: SeccionEOS) => traducirSeccion(seccion, (secciones ?? {}) as TextosDeSecciones);
    return {
      seccion: (id: SeccionId) => traducir(SECCIONES[id]),
      delEspacio: (espacio: Espacio, ocultas: FuncionOcultable[]) => seccionesDe(espacio, ocultas).map(traducir),
      buscar: (texto: string, espacio: Espacio, ocultas: FuncionOcultable[]) =>
        buscarFunciones(texto, espacio, ocultas, traducir),
    };
  }, [secciones]);
}
