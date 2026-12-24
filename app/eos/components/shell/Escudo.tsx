"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";

import { relativo } from "@/lib/eos/fecha-corta";
import type { Escudo as DatosEscudo, Hallazgo } from "@/lib/finanzas/escudo";
import { formatearMonto } from "@/lib/finanzas/formato";
import type { Espacio } from "../espacios";
import { NegocioSinLeer, SinGestion } from "../NegocioView";
import { NumeroGrande } from "./piezas";
import { useShell } from "./ShellContext";

/**
 * En condicional a propósito: EOS ve lo que se anotó o se leyó, no el banco. Un
 * cobro doble puede ser un gasto anotado dos veces.
 */
function explicar(h: Hallazgo): { titulo: string; detalle: string } {
  const cuando = relativo(h.fecha).toLowerCase();
  switch (h.tipo) {
    case "debito_duplicado":
      return {
        titulo: "Puede ser un cobro doble",
        detalle: `Aparece dos veces por el mismo monto, ${/^\d/.test(cuando) ? `el ${cuando}` : cuando}.`,
      };
    case "cobro_repetido":
      return { titulo: "Puede ser un cobro repetido", detalle: "Venía una vez por mes y esta vez vino dos." };
    case "suscripcion":
      return {
        titulo: "Se cobra todos los meses",
        detalle: `No está en tus pagos fijos.${h.por_anio ? ` Son unos ${formatearMonto(h.por_anio, h.moneda)} al año.` : ""}`,
      };
    case "comision":
      return h.habitual === null
        ? { titulo: "Cargo nuevo del banco", detalle: `Apareció por primera vez, ${/^\d/.test(cuando) ? `el ${cuando}` : cuando}.` }
        : { titulo: "Cargo del banco que subió", detalle: `Antes eran ${formatearMonto(h.habitual, h.moneda)}.` };
  }
}

/** Escudo Anti-Comisiones: los cobros que conviene mirar dos veces. EOS señala y la persona decide. */
export default function Escudo({ espacio, onCambio }: { espacio: Espacio; onCambio: () => void }) {
  const { irA } = useShell();
  const [datos, setDatos] = useState<DatosEscudo | null>(null);
  const [error, setError] = useState("");
  const [sinModulo, setSinModulo] = useState(false);
  const [ocupada, setOcupada] = useState<string | null>(null);
  const [callado, setCallado] = useState<Hallazgo | null>(null);

  const cargar = useCallback(
    () =>
      fetch(`/api/finanzas/escudo?ambito=${espacio}`, { cache: "no-store" })
        .then(async (r) => {
          if (r.status === 403) return setSinModulo(true);
          const cuerpo = await r.json().catch(() => null);
          if (!r.ok || !cuerpo) throw new Error(cuerpo?.error || "No pudimos revisar tus cobros.");
          setDatos(cuerpo);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : "No pudimos revisar tus cobros.")),
    [espacio],
  );

  useEffect(() => {
    void cargar();
  }, [cargar]);

  async function responder(hallazgo: Hallazgo, accion: "reconocer" | "volver_a_mostrar") {
    setOcupada(hallazgo.clave);
    try {
      const r = await fetch("/api/finanzas/escudo", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ clave: hallazgo.clave, ambito: espacio, accion }),
      });
      const cuerpo = await r.json().catch(() => null);
      if (!r.ok) throw new Error(cuerpo?.error || "No pudimos guardar tu respuesta.");
      setCallado(accion === "reconocer" ? hallazgo : null);
      await cargar();
      onCambio();
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos guardar tu respuesta.");
    } finally {
      setOcupada(null);
    }
  }

  if (sinModulo) return <SinGestion />;
  if (error && !datos) return <NegocioSinLeer error={error} onReintentar={() => void cargar()} />;
  if (!datos) {
    return (
      <p className="empty-note" role="status">
        Revisando tus cobros…
      </p>
    );
  }

  const [comisiones, ...otras] = datos.comisiones_90_dias;

  return (
    <>
      {comisiones ? (
        <div className="eo-dato">
          <h2>Comisiones de los últimos 90 días</h2>
          <NumeroGrande valor={comisiones.total} moneda={comisiones.moneda} />
          <p>
            {comisiones.cantidad === 1 ? "Un cargo del banco" : `${comisiones.cantidad} cargos del banco`}
            {otras.length > 0 ? `. También: ${otras.map((o) => formatearMonto(o.total, o.moneda)).join(" · ")}` : ""}
          </p>
        </div>
      ) : null}

      {error ? (
        <p className="eo-nota eo-error" role="alert">
          {error}
        </p>
      ) : null}
      {callado ? (
        <p className="eo-nota" role="status">
          No te mostramos más {callado.descripcion || "ese cobro"}.{" "}
          <button type="button" className="eo-ver" onClick={() => void responder(callado, "volver_a_mostrar")}>
            Deshacer
          </button>
        </p>
      ) : null}

      {datos.hallazgos.length === 0 ? (
        <div className="eo-nada">
          <ShieldCheck size={28} />
          <b>No encontramos cobros para revisar</b>
          <p>EOS mira lo que anotás y lo que lee de tus extractos y correos. Cuanto más cargás, más encuentra.</p>
        </div>
      ) : (
        datos.hallazgos.map((h) => {
          const { titulo, detalle } = explicar(h);
          const aFijos = h.tipo === "suscripcion";
          return (
            <div className="card" key={h.clave}>
              <small className="eo-suave">{titulo}</small>
              <div className="eo-cobro">
                <b>{h.descripcion || "Sin detalle"}</b>
                <b>{formatearMonto(h.monto, h.moneda)}</b>
              </div>
              <div className="card-sub">{detalle}</div>
              <div className="eo-par-botones">
                {aFijos ? (
                  <button
                    type="button"
                    className="eo-pildora"
                    onClick={() => irA(espacio === "personal" ? "pagos" : "compras", "fijos")}
                  >
                    Sumar a mis fijos
                  </button>
                ) : espacio === "personal" ? (
                  <button type="button" className="eo-pildora" onClick={() => irA("movimientos", "movimientos")}>
                    Ver movimientos
                  </button>
                ) : null}
                <button
                  type="button"
                  className="eo-pildora"
                  disabled={ocupada === h.clave}
                  onClick={() => void responder(h, "reconocer")}
                >
                  {ocupada === h.clave ? "Un momento…" : "Está bien"}
                </button>
              </div>
            </div>
          );
        })
      )}
    </>
  );
}
