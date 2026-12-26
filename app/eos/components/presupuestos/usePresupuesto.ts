"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { hoyEnParaguay } from "@/lib/fecha";
import type { Clase, FilaComparada, Partida, Presupuesto } from "@/lib/finanzas/presupuestosMensuales";
import type { Espacio } from "../espacios";

/*
 * El presupuesto del mes, tal como lo da `/api/finanzas/presupuestos`. Lo real
 * ya viene comparado: la pantalla no hace esa cuenta.
 */

export type { FilaComparada, Partida } from "@/lib/finanzas/presupuestosMensuales";

export type Detalle = {
  presupuesto: Presupuesto;
  partidas: Partida[];
  comparado: FilaComparada[];
  sin_presupuestar: Record<Clase, number>;
  /** No se convierten ni se suman a lo demás. */
  otras_monedas: { moneda: string; gasto: number; ingreso: number }[];
};

/** De dónde sale uno nuevo. */
export type Desde = { desde: "propuesta" | "cero" } | { desde: "copia"; copiado_de: string };

export type CambioPartida = {
  clase: Clase;
  nombre: string;
  categoria: string | null;
  costo_unitario: number;
  aviso_pct: number;
};

type Carga =
  | { tipo: "cargando" }
  | { tipo: "error"; sinConexion: boolean }
  | { tipo: "sin_permiso" }
  | { tipo: "sin_modulo" }
  | {
      tipo: "listo";
      permiso: "editar" | "ver";
      /** Los del mes en adelante y atrás, en orden. */
      meses: Presupuesto[];
      detalle: Detalle | null;
      leidoA: Date;
      /** No se pudo volver a leer: se sigue mostrando lo último. */
      viejo: null | "sin_conexion" | "error";
    };

export type Falla = "no_se_guardo" | "sin_historial" | "repetida" | "cambio";

const RUTA = "/api/finanzas/presupuestos";

class RespuestaMala extends Error {
  constructor(
    public estado: number,
    public codigo: string | null,
  ) {
    super(codigo ?? String(estado));
  }
}

async function pedir<T>(ruta: string, opciones?: RequestInit): Promise<T> {
  const r = await fetch(ruta, { cache: "no-store", ...opciones });
  const cuerpo = await r.json().catch(() => null);
  if (!r.ok || !cuerpo) throw new RespuestaMala(r.status, cuerpo?.codigo ?? null);
  return cuerpo as T;
}

const mandar = (metodo: string, cuerpo: object): RequestInit => ({
  method: metodo,
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(cuerpo),
});

export const esDelMes = (p: Presupuesto, hoy: string) => p.desde <= hoy && hoy <= p.hasta;

export function usePresupuesto(espacio: Espacio) {
  const [carga, setCarga] = useState<Carga>({ tipo: "cargando" });
  /** `null` = el de este mes. */
  const [elegido, setElegido] = useState<string | null>(null);
  const vuelta = useRef(0);

  const cargar = useCallback(async () => {
    const mia = ++vuelta.current;
    const poner = (nueva: Carga | ((antes: Carga) => Carga)) => {
      if (vuelta.current === mia) setCarga(nueva);
    };
    try {
      const { permiso, presupuestos } = await pedir<{ permiso: "editar" | "ver"; presupuestos: Presupuesto[] }>(
        `${RUTA}?ambito=${espacio}`,
      );
      const meses = presupuestos.filter((p) => p.tipo === "mensual").sort((a, b) => a.desde.localeCompare(b.desde));
      const hoy = hoyEnParaguay();
      const cual = elegido ? meses.find((p) => p.id === elegido) : meses.find((p) => esDelMes(p, hoy));
      const detalle = cual ? await pedir<Detalle>(`${RUTA}/${cual.id}`) : null;
      poner({ tipo: "listo", permiso, meses, detalle, leidoA: new Date(), viejo: null });
    } catch (error) {
      const estado = error instanceof RespuestaMala ? error : null;
      if (estado?.estado === 402 || estado?.codigo === "sin_empresa") return poner({ tipo: "sin_modulo" });
      if (estado?.estado === 403) return poner({ tipo: estado.codigo === "sin_permiso" ? "sin_permiso" : "sin_modulo" });
      const sinConexion = !navigator.onLine;
      poner((antes) =>
        antes.tipo === "listo"
          ? { ...antes, viejo: sinConexion ? "sin_conexion" : "error" }
          : { tipo: "error", sinConexion },
      );
    }
  }, [espacio, elegido]);

  useEffect(() => {
    void cargar();
    const alCortarse = () => setCarga((c) => (c.tipo === "listo" ? { ...c, viejo: "sin_conexion" } : c));
    const alVolver = () => void cargar();
    window.addEventListener("online", alVolver);
    window.addEventListener("offline", alCortarse);
    return () => {
      window.removeEventListener("online", alVolver);
      window.removeEventListener("offline", alCortarse);
    };
  }, [cargar]);

  const reintentar = useCallback(() => {
    setCarga((c) => (c.tipo === "listo" ? c : { tipo: "cargando" }));
    void cargar();
  }, [cargar]);

  /** Manda un cambio y vuelve a leer. Si alguien lo cambió antes, se ve lo último y no se pisa. */
  async function guardar(ruta: string, opciones: RequestInit): Promise<Falla | null> {
    try {
      await pedir(ruta, opciones);
      await cargar();
      return null;
    } catch (error) {
      if (error instanceof RespuestaMala) {
        if (error.codigo === "sin_historial") return "sin_historial";
        if (error.codigo === "partida_repetida") return "repetida";
        if (error.estado === 409 || error.estado === 404) {
          await cargar();
          return "cambio";
        }
      }
      return "no_se_guardo";
    }
  }

  const actual = carga.tipo === "listo" ? carga.detalle?.presupuesto : undefined;
  const partidas = (metodo: string, partida: object) =>
    guardar(`${RUTA}/${actual?.id}/partidas`, mandar(metodo, { version: actual?.version, partidas: [partida] }));

  return {
    carga,
    reintentar,
    verMes: setElegido,
    crear: (desde: Desde) => guardar(RUTA, mandar("POST", { ambito: espacio, tipo: "mensual", mes: hoyEnParaguay().slice(0, 7), ...desde })),
    activar: () => guardar(`${RUTA}/${actual?.id}`, mandar("PATCH", { version: actual?.version, estado: "activo" })),
    /** Hay uno solo por mes: para armarlo de otra forma, primero se borra. */
    borrar: () => guardar(`${RUTA}/${actual?.id}`, { method: "DELETE" }),
    sumar: (cambio: CambioPartida) => partidas("POST", { ...cambio, cantidad: 1 }),
    cambiar: (id: string, cambio: Partial<CambioPartida>) => partidas("PATCH", { id, ...cambio }),
    quitar: (id: string) => partidas("DELETE", { id }),
  };
}
