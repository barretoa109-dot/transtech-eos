"use client";

import { useEffect, useState } from "react";
import { ArrowLeft, ArrowRight, Check, Loader2, ShieldCheck } from "lucide-react";

import { useTranslations } from "use-intl";

import { simboloDe } from "@/lib/finanzas/monedas";
import { leerCasilla, MontoIlegible } from "@/lib/regional/formato";

import { useFormato } from "./regional/ProveedorRegional";
import { useErrores } from "./regional/useErrores";

type Paso = {
  key: "saldo_inicial" | "reserva_minima" | "porcentaje_ahorro" | "umbral_autorizacion";
  sufijo?: string;
  opcional?: boolean;
};

/** Las preguntas de la "Constitución Financiera" tal como las definió el
 *  usuario en su doctrina: se hacen UNA vez y EOS no vuelve a preguntarlas.
 *  Las palabras están en `finanzas.base`. */
const PASOS: Paso[] = [
  { key: "saldo_inicial" },
  { key: "reserva_minima" },
  { key: "porcentaje_ahorro", sufijo: "%" },
  { key: "umbral_autorizacion", opcional: true },
];

type Valores = Record<Paso["key"], string>;

export default function FinanzasSetup({
  onListo,
  onCancelar,
}: {
  onListo: () => void;
  onCancelar?: () => void;
}) {
  const t = useTranslations("finanzas.base");
  const tc = useTranslations("common");
  const { deGuardado, delServidor } = useErrores();
  const [paso, setPaso] = useState(0);
  const [valores, setValores] = useState<Valores>({
    saldo_inicial: "",
    reserva_minima: "",
    porcentaje_ahorro: "",
    umbral_autorizacion: "",
  });
  const [moneda, setMoneda] = useState("PYG");
  const formato = useFormato();
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(true);

  // Si ya existe una política, precargamos para que "editar" no obligue a
  // recordar todo de nuevo.
  useEffect(() => {
    let activo = true;

    fetch("/api/finanzas/politica", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : null))
      .then((payload) => {
        if (!activo) return;
        const p = payload?.politica;
        if (p) {
          setMoneda(p.moneda ?? "PYG");
          setValores({
            saldo_inicial: formato.paraEditar(p.saldo_inicial, p.moneda),
            reserva_minima: formato.paraEditar(p.reserva_minima, p.moneda),
            porcentaje_ahorro: String(p.porcentaje_ahorro ?? ""),
            umbral_autorizacion: formato.paraEditar(p.umbral_autorizacion, p.moneda),
          });
        }
      })
      .catch(() => {})
      .finally(() => {
        if (activo) setCargando(false);
      });

    return () => {
      activo = false;
    };
  }, [formato]);

  const actual = PASOS[paso];
  const esUltimo = paso === PASOS.length - 1;
  const valor = valores[actual.key];
  const puedeAvanzar = actual.opcional || valor.trim() !== "";

  function cambiar(v: string) {
    // Solo dígitos y separadores, para no ensuciar el monto.
    const limpio = v.replace(/[^\d.,]/g, "");
    setValores((prev) => ({ ...prev, [actual.key]: limpio }));
  }

  async function guardar() {
    setGuardando(true);
    setError("");

    try {
      const respuesta = await fetch("/api/finanzas/politica", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          // Sin esto la ruta la devuelve a guaraníes.
          moneda,
          saldo_inicial: leerCasilla(formato, valores.saldo_inicial, moneda) ?? 0,
          reserva_minima: leerCasilla(formato, valores.reserva_minima, moneda) ?? 0,
          porcentaje_ahorro: Number(valores.porcentaje_ahorro.replace(",", ".") || 0),
          umbral_autorizacion: leerCasilla(formato, valores.umbral_autorizacion, moneda),
        }),
      });

      const payload = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(delServidor(payload?.error, t("no_guardo")));

      onListo();
    } catch (e) {
      setError(e instanceof MontoIlegible ? deGuardado(e) : e instanceof Error ? e.message : t("no_guardo"));
    } finally {
      setGuardando(false);
    }
  }

  if (cargando) {
    return (
      <div className="card fin-card">
        <p className="empty-note">{t("cargando")}</p>
      </div>
    );
  }

  return (
    <div className="card fin-card">
      <div className="fin-head">
        <span className="fin-badge fin-badge-neutral">
          <ShieldCheck size={14} />
          {t("titulo")}
        </span>
        <span className="fin-setup-progreso">
          {t("progreso", { paso: String(paso + 1), total: String(PASOS.length) })}
        </span>
      </div>

      <div className="fin-setup-barra">
        <div className="fin-setup-barra-fill" style={{ width: `${((paso + 1) / PASOS.length) * 100}%` }} />
      </div>

      <div className="fin-setup-pregunta">{t(`${actual.key}.pregunta`)}</div>
      <div className="fin-setup-ayuda">{t(`${actual.key}.ayuda`)}</div>

      <div className="fin-setup-input-wrap">
        {!actual.sufijo && <span className="fin-setup-simbolo">{simboloDe(moneda)}</span>}
        <input
          className="fin-setup-input"
          inputMode="decimal"
          autoFocus
          value={valor}
          onChange={(e) => cambiar(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && puedeAvanzar) {
              e.preventDefault();
              if (esUltimo) void guardar();
              else setPaso((p) => p + 1);
            }
          }}
          placeholder={actual.opcional ? t("vacio") : "0"}
        />
        {actual.sufijo && <span className="fin-setup-sufijo">{actual.sufijo}</span>}
      </div>

      {error && <p className="fin-setup-error" role="alert">{error}</p>}

      <div className="fin-setup-acciones">
        {paso > 0 ? (
          <button type="button" className="fin-toggle" onClick={() => setPaso((p) => p - 1)} disabled={guardando}>
            <ArrowLeft size={13} />
            {t("atras")}
          </button>
        ) : onCancelar ? (
          <button type="button" className="fin-toggle" onClick={onCancelar} disabled={guardando}>
            {tc("acciones.cancelar")}
          </button>
        ) : (
          <span />
        )}

        {esUltimo ? (
          <button type="button" className="reco-btn" onClick={() => void guardar()} disabled={guardando}>
            {guardando ? (
              <>
                <Loader2 size={12} className="fin-spin" style={{ display: "inline", marginRight: 6, verticalAlign: -2 }} />
                {tc("acciones.guardando")}
              </>
            ) : (
              <>
                <Check size={12} style={{ display: "inline", marginRight: 6, verticalAlign: -2 }} />
                {t("guardar")}
              </>
            )}
          </button>
        ) : (
          <button type="button" className="reco-btn" onClick={() => setPaso((p) => p + 1)} disabled={!puedeAvanzar}>
            {t("siguiente")}
            <ArrowRight size={12} style={{ display: "inline", marginLeft: 6, verticalAlign: -2 }} />
          </button>
        )}
      </div>
    </div>
  );
}
