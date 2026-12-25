"use client";

import { useCallback, useEffect, useState } from "react";

import type { OfertaPrestamo } from "@/lib/finanzas/ofertasPrestamo";
import { calcularPrestamo, type EntradaPrestamo } from "@/lib/finanzas/prestamos";
import type { Espacio } from "../espacios";
import type { Oferta } from "./Comparador";

const RUTA = "/api/finanzas/prestamos/ofertas";

export type AvisoOferta = "no_se_guardo" | "no_se_quito" | "ya_no_esta" | "cambio";

type Estado =
  | { tipo: "cargando" }
  | { tipo: "error" }
  /** El rol o el plan no dan acceso: la calculadora sirve igual, sin guardar. */
  | { tipo: "sin_acceso" }
  | { tipo: "listo"; permiso: "editar" | "ver"; ofertas: Oferta[] };

const deLaApi = ({ id, version, entidad, entrada }: OfertaPrestamo): Oferta => ({
  id,
  version,
  nombre: entidad,
  entrada,
  resultado: calcularPrestamo(entrada),
});

async function pedir(espacio: Espacio, corte: AbortSignal): Promise<Estado> {
  const r = await fetch(`${RUTA}?ambito=${espacio}`, { cache: "no-store", signal: corte });
  if ([402, 403, 409].includes(r.status)) return { tipo: "sin_acceso" };
  if (!r.ok) return { tipo: "error" };
  const { permiso, ofertas } = (await r.json()) as { permiso: "editar" | "ver"; ofertas: OfertaPrestamo[] };
  // La API las da de la más nueva a la más vieja; en la pantalla se suman a la derecha.
  return { tipo: "listo", permiso, ofertas: ofertas.map(deLaApi).reverse() };
}

/** Las ofertas guardadas en la cuenta o en el negocio. */
export function useOfertas(espacio: Espacio) {
  const [estado, setEstado] = useState<Estado>({ tipo: "cargando" });
  const [intento, setIntento] = useState(0);

  useEffect(() => {
    const corte = new AbortController();
    pedir(espacio, corte.signal)
      .catch((): Estado => ({ tipo: "error" }))
      .then((nuevo) => {
        if (!corte.signal.aborted) setEstado(nuevo);
      });
    return () => corte.abort();
  }, [espacio, intento]);

  const cambiarLista = (cambio: (lista: Oferta[]) => Oferta[]) =>
    setEstado((e) => (e.tipo === "listo" ? { ...e, ofertas: cambio(e.ofertas) } : e));

  const reintentar = useCallback(() => {
    setEstado({ tipo: "cargando" });
    setIntento((n) => n + 1);
  }, []);

  /** Suma una oferta o cambia `anterior`. Si otra persona la cambió antes, `actual` es la que quedó. */
  async function guardar(
    nombre: string,
    entrada: EntradaPrestamo,
    anterior: Oferta | null,
  ): Promise<{ aviso: AvisoOferta | null; actual?: Oferta }> {
    const r = await fetch(RUTA, {
      method: anterior ? "PATCH" : "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        ambito: espacio,
        entidad: nombre,
        entrada,
        ...(anterior ? { id: anterior.id, version: anterior.version } : {}),
      }),
    }).catch(() => null);
    const cuerpo = (await r?.json().catch(() => null)) as { oferta?: OfertaPrestamo } | null;
    const oferta = cuerpo?.oferta ? deLaApi(cuerpo.oferta) : null;

    if (anterior && r?.status === 404) {
      cambiarLista((lista) => lista.filter((o) => o.id !== anterior.id));
      return { aviso: "ya_no_esta" };
    }
    if (!oferta || !(r?.ok || r?.status === 409)) return { aviso: "no_se_guardo" };
    cambiarLista((lista) => (anterior ? lista.map((o) => (o.id === oferta.id ? oferta : o)) : [...lista, oferta]));
    return r.ok ? { aviso: null } : { aviso: "cambio", actual: oferta };
  }

  async function quitar({ id }: Oferta): Promise<AvisoOferta | null> {
    const r = await fetch(`${RUTA}?id=${id}&ambito=${espacio}`, { method: "DELETE" }).catch(() => null);
    // Si ya no estaba, quedó como se quería.
    if (!r?.ok && r?.status !== 404) return "no_se_quito";
    cambiarLista((lista) => lista.filter((o) => o.id !== id));
    return null;
  }

  return { estado, reintentar, guardar, quitar };
}
