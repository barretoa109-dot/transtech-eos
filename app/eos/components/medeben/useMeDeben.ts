"use client";

import { useCallback, useEffect, useState } from "react";

import type { MeDeben } from "@/lib/finanzas/meDeben";

export type DatosMeDeben = { hoy: string; me_deben: MeDeben[]; totales: { moneda: string; total: number }[] };
export type Carga = { tipo: "cargando" } | { tipo: "error"; delServidor?: string } | { tipo: "listo"; datos: DatosMeDeben };

export type Respuesta =
  | { ok: true; datos: Record<string, unknown> }
  /** `codigo` vacío: no hubo respuesta, y no se sabe si se guardó. */
  | { ok: false; codigo: string; error?: string; datos: Record<string, unknown> };

const RUTA = "/api/finanzas/me-deben";

export async function pedir(metodo: "POST" | "PATCH" | "DELETE", camino = "", cuerpo?: object): Promise<Respuesta> {
  try {
    const r = await fetch(RUTA + camino, {
      method: metodo,
      ...(cuerpo ? { headers: { "Content-Type": "application/json" }, body: JSON.stringify(cuerpo) } : {}),
    });
    const datos = ((await r.json().catch(() => null)) ?? {}) as Record<string, unknown>;
    if (r.ok) return { ok: true, datos };
    return { ok: false, codigo: String(datos.codigo ?? r.status), error: datos.error as string | undefined, datos };
  } catch {
    return { ok: false, codigo: "", datos: {} };
  }
}

export function useMeDeben() {
  const [carga, setCarga] = useState<Carga>({ tipo: "cargando" });

  const cargar = useCallback(async () => {
    try {
      const r = await fetch(RUTA, { cache: "no-store" });
      const datos = await r.json().catch(() => null);
      setCarga(r.ok && datos ? { tipo: "listo", datos } : { tipo: "error", delServidor: datos?.error });
    } catch {
      setCarga({ tipo: "error" });
    }
  }, []);

  useEffect(() => {
    const timeout = window.setTimeout(() => void cargar(), 0);
    return () => window.clearTimeout(timeout);
  }, [cargar]);

  return { carga, cargar };
}
