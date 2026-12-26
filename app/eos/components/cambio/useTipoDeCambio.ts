"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import type { TipoDeCambio } from "@/lib/finanzas/tipoDeCambio";

type Carga =
  | { tipo: "cargando" }
  | { tipo: "error"; sinConexion: boolean }
  /** `sinActualizar`: no se pudo volver a leer y se sigue mostrando lo último. */
  | { tipo: "listo"; datos: TipoDeCambio; sinActualizar: boolean };

const RUTA = "/api/tipo-de-cambio";

export function useTipoDeCambio() {
  const [carga, setCarga] = useState<Carga>({ tipo: "cargando" });
  const vuelta = useRef(0);

  const cargar = useCallback(async () => {
    const mia = ++vuelta.current;
    let nueva: TipoDeCambio | null = null;
    try {
      const r = await fetch(RUTA);
      const cuerpo = r.ok ? ((await r.json()) as TipoDeCambio) : null;
      if (cuerpo && cuerpo.cotizaciones.length > 0) nueva = cuerpo;
    } catch {
      // Sin conexión o respuesta ilegible: abajo se decide qué mostrar.
    }
    if (vuelta.current !== mia) return;
    const datos = nueva;
    setCarga((antes) => {
      if (datos) return { tipo: "listo", datos, sinActualizar: false };
      return antes.tipo === "listo" ? { ...antes, sinActualizar: true } : { tipo: "error", sinConexion: !navigator.onLine };
    });
  }, []);

  useEffect(() => {
    const alVolver = () => {
      if (document.visibilityState === "visible") void cargar();
    };
    void cargar();
    window.addEventListener("online", alVolver);
    // Quien deja la app abierta de un día para el otro ve la nueva al volver.
    document.addEventListener("visibilitychange", alVolver);
    return () => {
      window.removeEventListener("online", alVolver);
      document.removeEventListener("visibilitychange", alVolver);
    };
  }, [cargar]);

  const reintentar = useCallback(() => {
    setCarga({ tipo: "cargando" });
    void cargar();
  }, [cargar]);

  return { carga, reintentar };
}
