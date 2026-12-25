"use client";

import { useState } from "react";
import { ArrowDown, ArrowUp, Settings2 } from "lucide-react";
import { useTranslations } from "use-intl";
import { etiquetaDeEtapa } from "@/lib/crm/embudo";
import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import { useEtapas } from "./useEtapas";

/**
 * Cómo llama esta empresa a las etapas de su embudo.
 *
 * Se puede cambiar el NOMBRE, el ORDEN, si se muestra, y qué PROBABILIDAD lleva por defecto. No se
 * pueden agregar ni quitar etapas: los indicadores, el aviso de oportunidades estancadas y el
 * paso automático a «ganada» al registrar una venta dependen de que existan estas seis. «Ganada»
 * y «perdida» son el final del camino: solo se les puede cambiar el nombre.
 *
 * Una etapa oculta que todavía tiene oportunidades sigue apareciendo: ocultarla no las borra, y
 * un embudo donde desaparecen tarjetas es peor que uno con una columna de más.
 */

export type EtapaCfg = {
  clave: string;
  etiqueta: string;
  orden: number;
  visible: boolean;
  /** De 0 a 1. */
  probabilidad: number;
  personalizada: boolean;
};

const FINALES = new Set(["ganada", "perdida"]);

export default function ConfigurarEtapas({ etapas, onGuardado }: { etapas: EtapaCfg[]; onGuardado: () => void }) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { porcentaje } = useFormato();
  const { delServidor } = useErrores();
  const nombreDeEtapa = useEtapas();
  const aFilas = () =>
    etapas.map((e) => ({
      ...e,
      etiqueta: nombreDeEtapa(e.clave, e.etiqueta),
      prob: String(Math.round(e.probabilidad * 100)),
    }));
  const [abierto, setAbierto] = useState(false);
  const [filas, setFilas] = useState(aFilas);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  if (!abierto) {
    return (
      <button
        type="button"
        className="chip"
        onClick={() => {
          setFilas(aFilas());
          setError("");
          setAbierto(true);
        }}
      >
        <Settings2 size={12} /> {t("configurar.abrir")}
      </button>
    );
  }

  const mover = (i: number, d: -1 | 1) =>
    setFilas((prev) => {
      const j = i + d;
      // Las finales quedan siempre al final: no se mueven ni se les pasa por encima.
      if (j < 0 || j >= prev.length || FINALES.has(prev[i].clave) || FINALES.has(prev[j].clave)) return prev;
      const copia = [...prev];
      [copia[i], copia[j]] = [copia[j], copia[i]];
      return copia;
    });

  const cambiar = (i: number, cambios: Partial<(typeof filas)[number]>) =>
    setFilas((prev) => prev.map((f, k) => (k === i ? { ...f, ...cambios } : f)));

  async function guardar() {
    if (guardando) return;
    setGuardando(true);
    setError("");

    try {
      const r = await fetch("/api/crm/etapas", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          etapas: filas.map((f, indice) => ({
            etapa: f.clave,
            // Si dejó el nombre de fábrica se guarda ese, y no su traducción: así cada persona lo ve en su idioma.
            etiqueta: f.etiqueta.trim() === nombreDeEtapa(f.clave) ? etiquetaDeEtapa(f.clave) : f.etiqueta,
            orden: indice,
            visible: f.visible,
            probabilidad: FINALES.has(f.clave) || f.prob === "" ? null : Number(f.prob),
          })),
        }),
      });
      const cuerpo = await r.json().catch(() => null);
      if (!r.ok) throw new Error(delServidor(cuerpo?.error, t("configurar.no_guardo")));
      setAbierto(false);
      onGuardado();
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : t("sin_red"));
    } finally {
      setGuardando(false);
    }
  }

  async function restablecer() {
    if (guardando) return;
    setGuardando(true);
    setError("");

    try {
      const r = await fetch("/api/crm/etapas", { method: "DELETE" });
      const cuerpo = await r.json().catch(() => null);
      if (!r.ok) throw new Error(delServidor(cuerpo?.error, t("configurar.no_restablecio")));
      setAbierto(false);
      onGuardado();
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : t("sin_red"));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="card" style={{ marginBottom: 12 }}>
      <div className="card-title">{t("configurar.titulo")}</div>
      <div className="card-sub">
        {t("configurar.detalle")}
      </div>

      <div className="neg-lista">
        {filas.map((f, i) => {
          const final = FINALES.has(f.clave);
          return (
            <div className="neg-fila" key={f.clave} style={{ flexWrap: "wrap", gap: 6 }}>
              <div style={{ display: "flex", flexDirection: "column" }}>
                <button type="button" className="chip" disabled={final} onClick={() => mover(i, -1)} aria-label={t("configurar.subir", { etapa: f.etiqueta })}>
                  <ArrowUp size={11} />
                </button>
                <button type="button" className="chip" disabled={final} onClick={() => mover(i, 1)} aria-label={t("configurar.bajar", { etapa: f.etiqueta })}>
                  <ArrowDown size={11} />
                </button>
              </div>

              <input
                className="neg-input"
                style={{ flex: "1 1 140px" }}
                maxLength={40}
                value={f.etiqueta}
                onChange={(e) => cambiar(i, { etiqueta: e.target.value })}
                aria-label={t("configurar.nombre_de", { etapa: nombreDeEtapa(f.clave) })}
              />

              {final ? (
                <small style={{ flex: "0 0 auto" }}>{t("configurar.fijo", { porcentaje: porcentaje(f.clave === "ganada" ? 100 : 0, 0) })}</small>
              ) : (
                <>
                  <label style={{ fontSize: 12, display: "flex", alignItems: "center", gap: 4 }}>
                    <input
                      className="neg-input neg-cantidad"
                      inputMode="numeric"
                      value={f.prob}
                      onChange={(e) => cambiar(i, { prob: e.target.value.replace(/[^\d]/g, "").slice(0, 3) })}
                      aria-label={t("configurar.probabilidad_de", { etapa: f.etiqueta })}
                    />
                    %
                  </label>
                  <label className="neg-check">
                    <input type="checkbox" checked={f.visible} onChange={(e) => cambiar(i, { visible: e.target.checked })} />
                    {t("configurar.mostrar")}
                  </label>
                </>
              )}
            </div>
          );
        })}
      </div>

      {error && <p className="neg-error" role="alert">{error}</p>}

      <div className="chip-row">
        <button type="button" className="reco-btn" disabled={guardando} onClick={guardar}>
          {guardando ? tc("acciones.guardando") : t("configurar.guardar")}
        </button>
        <button type="button" className="chip" disabled={guardando} onClick={restablecer}>
          {t("configurar.fabrica")}
        </button>
        <button type="button" className="chip" disabled={guardando} onClick={() => setAbierto(false)}>
          {tc("acciones.cancelar")}
        </button>
      </div>
    </div>
  );
}
