"use client";

import { useEffect, useState } from "react";

import type { TarjetaAja } from "@/lib/erp/primer-aja";
import { decidirAjaPersonal } from "@/lib/finanzas/primer-aja-personal";

/**
 * La tarjeta del primer "ajá" de Personal, debajo de la respuesta de EOS.
 * Misma idea y mismos estilos que la del negocio: lee el mes real, decide con
 * `decidirAjaPersonal`, sale una sola vez por dispositivo y, ante cualquier
 * falla, no muestra nada.
 */
const CLAVE = "eos_primer_aja_personal";

export default function PrimerAjaPersonal() {
  const [tarjeta, setTarjeta] = useState<TarjetaAja | null>(null);

  useEffect(() => {
    try {
      if (window.localStorage.getItem(CLAVE) === "1") return;
    } catch {
      /* sin almacenamiento: puede repetirse, no se rompe nada */
    }

    let activo = true;
    (async () => {
      try {
        const r = await fetch("/api/finanzas/periodo", { cache: "no-store" });
        if (!r.ok) return;
        const cuerpo = (await r.json()) as { resumen?: { movimientos?: unknown[] } };
        const movimientos = (cuerpo.resumen?.movimientos ?? []) as Parameters<typeof decidirAjaPersonal>[0];
        const resultado = decidirAjaPersonal(movimientos);
        if (!activo || !resultado) return;
        try {
          window.localStorage.setItem(CLAVE, "1");
        } catch {
          /* idem */
        }
        setTarjeta(resultado);
      } catch {
        /* sin tarjeta */
      }
    })();
    return () => {
      activo = false;
    };
  }, []);

  if (!tarjeta || tarjeta.tipo !== "venta") return null;

  return (
    <div className="aja-card" role="status">
      <b className="aja-titulo">{tarjeta.titulo}</b>
      <dl className="aja-filas">
        {tarjeta.filas.map((f) => (
          <div key={f.etiqueta} className={f.tono === "alerta" ? "aja-fila is-alerta" : "aja-fila"}>
            <dt>{f.etiqueta}</dt>
            <dd>{f.valor}</dd>
          </div>
        ))}
      </dl>
      <p className="aja-cierre">{tarjeta.cierre}</p>
    </div>
  );
}
