"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { cercania, diaYMes } from "@/lib/eos/fecha-corta";
import type { Escudo as DatosEscudo, Hallazgo } from "@/lib/finanzas/escudo";
import type { Espacio } from "../espacios";
import { NegocioSinLeer, SinGestion } from "../NegocioView";
import { useFormato } from "../regional/ProveedorRegional";
import { NumeroGrande } from "./piezas";
import { useShell } from "./ShellContext";

/**
 * En condicional a propósito: EOS ve lo que se anotó o se leyó, no el banco. Un
 * cobro doble puede ser un gasto anotado dos veces.
 */
function useExplicar(): (h: Hallazgo) => { titulo: string; detalle: string } {
  const t = useTranslations("inicio.escudo");
  const idioma = useLocale();
  const { dinero } = useFormato();

  return (h) => {
    const cuando = { cuando: cercania(h.fecha), fecha: diaYMes(h.fecha, idioma) };
    switch (h.tipo) {
      case "debito_duplicado":
        return {
          titulo: t("doble"),
          detalle: t("doble_detalle", cuando),
        };
      case "cobro_repetido":
        return { titulo: t("repetido"), detalle: t("repetido_detalle") };
      case "suscripcion":
        return {
          titulo: t("suscripcion"),
          detalle: h.por_anio
            ? t("suscripcion_anual", { monto: dinero(h.por_anio, h.moneda) })
            : t("suscripcion_detalle"),
        };
      case "comision":
        return h.habitual === null
          ? { titulo: t("cargo_nuevo"), detalle: t("cargo_nuevo_detalle", cuando) }
          : { titulo: t("cargo_subio"), detalle: t("cargo_subio_detalle", { monto: dinero(h.habitual, h.moneda) }) };
    }
  };
}

/** Escudo Anti-Comisiones: los cobros que conviene mirar dos veces. EOS señala y la persona decide. */
export default function Escudo({ espacio, onCambio }: { espacio: Espacio; onCambio: () => void }) {
  const t = useTranslations("inicio.escudo");
  const tc = useTranslations("common");
  const { dinero } = useFormato();
  const explicar = useExplicar();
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
          if (!r.ok || !cuerpo) throw new Error(cuerpo?.error || t("error"));
          setDatos(cuerpo);
          setError("");
        })
        .catch((e) => setError(e instanceof Error ? e.message : t("error"))),
    [espacio, t],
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
      if (!r.ok) throw new Error(cuerpo?.error || t("error_guardar"));
      setCallado(accion === "reconocer" ? hallazgo : null);
      await cargar();
      onCambio();
    } catch (e) {
      setError(e instanceof Error ? e.message : t("error_guardar"));
    } finally {
      setOcupada(null);
    }
  }

  if (sinModulo) return <SinGestion />;
  if (error && !datos) return <NegocioSinLeer error={error} onReintentar={() => void cargar()} />;
  if (!datos) {
    return (
      <p className="empty-note" role="status">
        {t("revisando")}
      </p>
    );
  }

  const [comisiones, ...otras] = datos.comisiones_90_dias;

  return (
    <>
      {comisiones ? (
        <div className="eo-dato">
          <h2>{t("ultimos_90")}</h2>
          <NumeroGrande valor={comisiones.total} moneda={comisiones.moneda} />
          <p>
            {otras.length > 0
              ? t("cargos_y_otras", {
                  n: comisiones.cantidad,
                  montos: otras.map((o) => dinero(o.total, o.moneda)).join(" · "),
                })
              : t("cargos", { n: comisiones.cantidad })}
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
          {t("callado", { cobro: callado.descripcion || t("ese_cobro") })}{" "}
          <button type="button" className="eo-ver" onClick={() => void responder(callado, "volver_a_mostrar")}>
            {tc("acciones.deshacer")}
          </button>
        </p>
      ) : null}

      {datos.hallazgos.length === 0 ? (
        <div className="eo-nada">
          <ShieldCheck size={28} />
          <b>{t("nada")}</b>
          <p>{t("nada_ayuda")}</p>
        </div>
      ) : (
        datos.hallazgos.map((h) => {
          const { titulo, detalle } = explicar(h);
          const aFijos = h.tipo === "suscripcion";
          return (
            <div className="card" key={h.clave}>
              <small className="eo-suave">{titulo}</small>
              <div className="eo-cobro">
                <b>{h.descripcion || tc("estados.sin_detalle")}</b>
                <b>{dinero(h.monto, h.moneda)}</b>
              </div>
              <div className="card-sub">{detalle}</div>
              <div className="eo-par-botones">
                {aFijos ? (
                  <button
                    type="button"
                    className="eo-pildora"
                    onClick={() => irA(espacio === "personal" ? "pagos" : "compras", "fijos")}
                  >
                    {t("a_fijos")}
                  </button>
                ) : espacio === "personal" ? (
                  <button type="button" className="eo-pildora" onClick={() => irA("movimientos", "movimientos")}>
                    {t("ver_movimientos")}
                  </button>
                ) : null}
                <button
                  type="button"
                  className="eo-pildora"
                  disabled={ocupada === h.clave}
                  onClick={() => void responder(h, "reconocer")}
                >
                  {ocupada === h.clave ? tc("estados.un_momento") : t("esta_bien")}
                </button>
              </div>
            </div>
          );
        })
      )}
    </>
  );
}
