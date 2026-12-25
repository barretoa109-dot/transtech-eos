"use client";

import { useState } from "react";
import { CalendarClock, CalendarDays, ChevronRight, Pencil } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import { diaConAnio } from "@/lib/eos/fecha-corta";
import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import type { Oportunidad } from "./tipos";

/**
 * Una oportunidad del embudo: se ve, se mueve de etapa y se edita en el lugar.
 *
 * Mover sigue siendo UN clic. Lo nuevo es lo que se puede decir de una oportunidad sin salir de
 * la tarjeta: qué se vende, qué probabilidad de cerrar tiene y cuándo es el próximo paso.
 *
 * PERDER PIDE EL MOTIVO. No es un trámite: es lo que EOS usa para aprender por qué se pierden
 * las ventas («se perdieron 3 de 5 por precio»). Sin motivo no hay nada que aprender, y una
 * pérdida sin motivo es una lección desperdiciada. Se elige con un toque de una lista corta, y
 * se puede escribir uno propio.
 */

/*
 * Lo que se guarda es siempre lo mismo, en español: EOS agrupa las pérdidas por
 * este texto, y "Price" y "Precio" contarían como dos motivos distintos.
 */
const MOTIVOS = [
  { guardado: "Precio", clave: "precio" },
  { guardado: "Plazo", clave: "plazo" },
  { guardado: "Eligió a otro", clave: "otro" },
  { guardado: "No contestó", clave: "silencio" },
  { guardado: "Ya no lo necesita", clave: "no_necesita" },
] as const;

type Props = {
  oportunidad: Oportunidad;
  hoy: string;
  moviendo: boolean;
  /** La etapa a la que pasa con un clic, y cómo la llama esta empresa. */
  siguiente: { clave: string; etiqueta: string };
  onMover: (etapa: string, motivo?: string) => void;
  onGuardado: () => void;
};

export default function TarjetaOportunidad({ oportunidad: o, hoy, moviendo, siguiente, onMover, onGuardado }: Props) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { dinero, porcentaje } = useFormato();
  const [modo, setModo] = useState<"ver" | "perder" | "editar">("ver");
  const [motivo, setMotivo] = useState("");

  const abierta = o.etapa !== "ganada" && o.etapa !== "perdida";
  const deLista = MOTIVOS.find((m) => m.guardado === o.motivo_perdida);
  const vencida = abierta && Boolean(o.proxima_accion_en) && (o.proxima_accion_en as string) < hoy;

  return (
    <article className="crm-oportunidad">
      <div className="neg-fila-texto">
        <strong>{o.titulo}</strong>
        <small>
          {o.contacto?.nombre ?? t("sin_cliente")}
          {o.producto_servicio ? ` · ${o.producto_servicio}` : ""}
        </small>
      </div>

      <strong className="neg-fila-monto">{dinero(o.monto, o.moneda)}</strong>

      {abierta && typeof o.probabilidad === "number" && <small className="crm-fecha">{t("probabilidad", { porcentaje: porcentaje(o.probabilidad, 0) })}</small>}

      {o.cierre_estimado && (
        <small className="crm-fecha">
          <CalendarDays size={12} /> {t("tarjeta.cierre", { fecha: diaConAnio(o.cierre_estimado, idioma) })}
        </small>
      )}

      {abierta && o.proxima_accion_en && (
        <small className="crm-fecha" style={vencida ? { color: "var(--danger, #b00020)", fontWeight: 600 } : undefined}>
          <CalendarClock size={12} /> {t("tarjeta.paso", { fecha: diaConAnio(o.proxima_accion_en, idioma), vencido: vencida ? "si" : "no" })}
        </small>
      )}

      {o.etapa === "perdida" && o.motivo_perdida && (
        <small className="crm-fecha">
          {t("tarjeta.motivo", { motivo: deLista ? t(`tarjeta.motivos.${deLista.clave}`) : o.motivo_perdida })}
        </small>
      )}

      {modo === "perder" && (
        <div style={{ marginTop: 6 }}>
          <small style={{ display: "block", marginBottom: 4 }}>{t("tarjeta.por_que")}</small>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 4, marginBottom: 6 }}>
            {MOTIVOS.map((m) => (
              <button
                key={m.clave}
                type="button"
                className={`chip ${motivo === m.guardado ? "active" : ""}`}
                onClick={() => setMotivo(m.guardado)}
              >
                {t(`tarjeta.motivos.${m.clave}`)}
              </button>
            ))}
          </div>
          <input
            className="neg-input"
            style={{ width: "100%" }}
            placeholder={t("tarjeta.otro_motivo")}
            maxLength={500}
            value={MOTIVOS.some((m) => m.guardado === motivo) ? "" : motivo}
            onChange={(e) => setMotivo(e.target.value)}
          />
          <div className="crm-acciones" style={{ marginTop: 6 }}>
            <button
              type="button"
              className="chip"
              disabled={moviendo || !motivo.trim()}
              onClick={() => {
                onMover("perdida", motivo.trim());
                setModo("ver");
              }}
            >
              {t("tarjeta.marcar_perdida")}
            </button>
            <button type="button" className="chip" onClick={() => setModo("ver")}>
              {tc("acciones.cancelar")}
            </button>
          </div>
        </div>
      )}

      {modo === "editar" && <Editar oportunidad={o} onCerrar={() => setModo("ver")} onGuardado={() => { setModo("ver"); onGuardado(); }} />}

      {abierta && modo === "ver" && (
        <div className="crm-acciones">
          <button
            type="button"
            className="chip"
            disabled={moviendo}
            onClick={() => onMover(siguiente.clave)}
            title={t("tarjeta.pasar_a", { etapa: siguiente.etiqueta })}
          >
            {siguiente.etiqueta}
            <ChevronRight size={12} style={{ verticalAlign: -2 }} />
          </button>
          <button type="button" className="chip" onClick={() => setModo("perder")}>
            {t("tarjeta.perdida")}
          </button>
          <button type="button" className="chip" onClick={() => setModo("editar")} aria-label={t("tarjeta.editar", { nombre: o.titulo })}>
            <Pencil size={11} />
          </button>
        </div>
      )}
    </article>
  );
}

function Editar({ oportunidad: o, onCerrar, onGuardado }: { oportunidad: Oportunidad; onCerrar: () => void; onGuardado: () => void }) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { delServidor } = useErrores();
  const [producto, setProducto] = useState(o.producto_servicio ?? "");
  const [probabilidad, setProbabilidad] = useState(typeof o.probabilidad === "number" ? String(o.probabilidad) : "");
  const [proximo, setProximo] = useState(o.proxima_accion_en ?? "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  async function guardar() {
    if (guardando) return;
    setGuardando(true);
    setError("");

    try {
      const r = await fetch("/api/crm/oportunidades", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        // Vacío = «sin estimar» / «sin fecha»: el servidor lo entiende como quitar el dato.
        body: JSON.stringify({ id: o.id, producto_servicio: producto, probabilidad: probabilidad === "" ? null : Number(probabilidad), proxima_accion_en: proximo || null }),
      });
      const cuerpo = await r.json().catch(() => null);
      if (!r.ok) throw new Error(delServidor(cuerpo?.error, t("no_guardo")));
      onGuardado();
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : t("sin_red"));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div style={{ marginTop: 6, display: "grid", gap: 6 }}>
      <input className="neg-input" placeholder={t("que_se_vende")} maxLength={200} value={producto} onChange={(e) => setProducto(e.target.value)} />
      <input
        className="neg-input"
        placeholder={t("tarjeta.probabilidad")}
        inputMode="numeric"
        value={probabilidad}
        onChange={(e) => setProbabilidad(e.target.value.replace(/[^\d]/g, "").slice(0, 3))}
      />
      <label style={{ fontSize: 12 }}>
        {t("proximo_paso")}
        <input className="neg-input" type="date" value={proximo} onChange={(e) => setProximo(e.target.value)} style={{ display: "block", width: "100%" }} />
      </label>
      {error && <p className="neg-error" role="alert">{error}</p>}
      <div className="crm-acciones">
        <button type="button" className="chip" disabled={guardando} onClick={guardar}>
          {guardando ? tc("acciones.guardando") : tc("acciones.guardar")}
        </button>
        <button type="button" className="chip" onClick={onCerrar}>
          {tc("acciones.cancelar")}
        </button>
      </div>
    </div>
  );
}
