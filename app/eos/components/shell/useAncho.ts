"use client";

import { useSyncExternalStore } from "react";

/** El mismo corte que `escritorio.css`: desde acá el menú está siempre a la vista. */
const CONSULTA = "(min-width: 1000px)";

function escuchar(avisar: () => void) {
  const consulta = window.matchMedia(CONSULTA);
  consulta.addEventListener("change", avisar);
  return () => consulta.removeEventListener("change", avisar);
}

/**
 * Si la pantalla es de computadora. Solo para lo que cambia de orden o pide
 * datos de más; lo que cambia de forma va en la hoja de estilos.
 */
export function useAncho(): boolean {
  return useSyncExternalStore(
    escuchar,
    () => window.matchMedia(CONSULTA).matches,
    () => false,
  );
}
