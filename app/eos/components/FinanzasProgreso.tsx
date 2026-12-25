"use client";

import { useEffect, useState } from "react";
import { TrendingUp } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { nombreDelMes } from "@/lib/finanzas/formato";

import { useFormato } from "./regional/ProveedorRegional";

type Historia = { mes: string; ingresos: number; gastos: number; neto: number };
type DestinosResp =
  | { configurado: false }
  | { configurado: true; moneda: string; historia: Historia[] };

type PuntoPatrimonio = { periodo: string; patrimonio_neto: number | null; moneda: string };
type ProgresoResp =
  | { error: string }
  | { configurado: true; disponible_real: { fecha: string; valor: number | null }[]; patrimonio: PuntoPatrimonio[] };

const MESES_RESULTADO = 6;

/**
 * "Tu progreso": cómo va la plata, no solo cuánto trabajo ahorró EOS (eso es
 * "Tu impacto", la subpestaña de al lado).
 *
 * Las tres piezas salen de cálculos que YA existían, juntadas en una sola
 * pantalla por primera vez:
 *  - El resultado mes a mes sale de `/api/finanzas/destinos` (la misma
 *    historia que arma "En qué se fue").
 *  - El patrimonio sale de la foto mensual nueva (v237): si todavía no hay
 *    ninguna, lo dice en vez de inventar un número.
 *  - La curva de disponible real sale de la foto DIARIA que ya guarda
 *    `capturarPulsoPersonal` para "¿qué cambió?" — acá se mira con más
 *    días para atrás.
 */
export default function FinanzasProgreso() {
  const t = useTranslations("finanzas.progreso");
  const idioma = useLocale();
  const { dinero } = useFormato();
  const [destinos, setDestinos] = useState<DestinosResp | null>(null);
  const [progreso, setProgreso] = useState<ProgresoResp | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let vigente = true;
    Promise.all([
      fetch("/api/finanzas/destinos", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())),
      fetch("/api/finanzas/patrimonio-progreso", { cache: "no-store" }).then((r) => (r.ok ? r.json() : Promise.reject())),
    ])
      .then(([d, p]) => {
        if (!vigente) return;
        setDestinos(d as DestinosResp);
        setProgreso(p as ProgresoResp);
      })
      .catch(() => {
        if (vigente) setError(true);
      });
    return () => {
      vigente = false;
    };
  }, []);

  if (error) {
    return (
      <div className="card">
        <p className="neg-load-error" role="alert">
          {t("no_cargo")}
        </p>
      </div>
    );
  }

  if (destinos === null || progreso === null) {
    return (
      <div className="card">
        <p className="neg-loading" role="status">
          {t("cargando")}
        </p>
      </div>
    );
  }

  if (!destinos.configurado || "error" in progreso) {
    return null;
  }

  const fmt = (v: number) => dinero(v, destinos.moneda);
  const resultado = destinos.historia.slice(-MESES_RESULTADO);
  const maxResultado = Math.max(1, ...resultado.map((h) => Math.abs(h.neto)));
  const mesesEnVerde = resultado.filter((h) => h.neto >= 0).length;

  const ultimoPatrimonio = progreso.patrimonio.at(-1) ?? null;

  const puntos = progreso.disponible_real.filter((p): p is { fecha: string; valor: number } => p.valor !== null);
  const maxDisp = puntos.length > 0 ? Math.max(...puntos.map((p) => p.valor), 1) : 1;
  const minDisp = puntos.length > 0 ? Math.min(...puntos.map((p) => p.valor), 0) : 0;
  const rango = Math.max(1, maxDisp - minDisp);

  return (
    <div className="card">
      <span className="fin-badge fin-badge-neutral">
        <TrendingUp size={14} />
        {t("titulo")}
      </span>

      {/* Patrimonio neto */}
      <div style={{ marginTop: 14 }}>
        <div className="fin-main-label">{t("patrimonio")}</div>
        {ultimoPatrimonio && ultimoPatrimonio.patrimonio_neto !== null ? (
          <>
            <div className="fin-main-value" style={{ fontSize: 28 }}>
              {dinero(ultimoPatrimonio.patrimonio_neto, ultimoPatrimonio.moneda)}
            </div>
            <div className="fin-main-hint">
              {t("foto", { mes: nombreDelMes(ultimoPatrimonio.periodo, true, idioma) })}
            </div>
          </>
        ) : (
          <p className="prose" style={{ marginTop: 6 }}>
            {ultimoPatrimonio
              ? t("faltaba")
              : t("sin_foto")}
          </p>
        )}
      </div>

      {/* Resultado mensual */}
      {resultado.length >= 2 && (
        <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
          <div className="fin-main-label">{t("resultado")}</div>
          <div style={{ display: "flex", alignItems: "flex-end", gap: 10, height: 70, marginTop: 10 }}>
            {resultado.map((h) => (
              <div
                key={h.mes}
                style={{ flex: 1, height: "100%", display: "flex", flexDirection: "column", justifyContent: "flex-end", alignItems: "center" }}
              >
                <div
                  style={{
                    width: "100%",
                    maxWidth: 34,
                    height: `${Math.max(4, (Math.abs(h.neto) / maxResultado) * 100)}%`,
                    background: h.neto >= 0 ? "var(--green)" : "var(--red-texto)",
                    borderRadius: 4,
                    alignSelf: h.neto >= 0 ? "flex-end" : "flex-start",
                  }}
                  title={`${nombreDelMes(h.mes, false, idioma)}: ${fmt(h.neto)}`}
                />
              </div>
            ))}
          </div>
          <div style={{ display: "flex", gap: 10, marginTop: 4 }}>
            {resultado.map((h) => (
              <div key={h.mes} style={{ flex: 1, textAlign: "center", fontSize: 10, color: "var(--muted)" }}>
                {nombreDelMes(h.mes, false, idioma)}
              </div>
            ))}
          </div>
          <p className="fin-main-hint" style={{ marginTop: 8 }}>
            {t("en_verde", { verdes: String(mesesEnVerde), total: String(resultado.length) })}
          </p>
        </div>
      )}

      {/* Curva de disponible real */}
      {puntos.length >= 5 && (
        <div style={{ marginTop: 18, paddingTop: 16, borderTop: "1px solid var(--line)" }}>
          <div className="fin-main-label">{t("disponible")}</div>
          <svg
            viewBox="0 0 400 56"
            preserveAspectRatio="none"
            style={{ width: "100%", height: 56, marginTop: 8, display: "block" }}
            role="img"
            aria-label={t("disponible_grafico")}
          >
            <polyline
              fill="none"
              stroke="var(--blue)"
              strokeWidth="2"
              points={puntos
                .map((p, i) => {
                  const x = (i / (puntos.length - 1)) * 400;
                  const y = 52 - ((p.valor - minDisp) / rango) * 48;
                  return `${x},${y}`;
                })
                .join(" ")}
            />
          </svg>
          <p className="fin-main-hint">{t("dias", { dias: String(puntos.length) })}</p>
        </div>
      )}

      <p className="prose" style={{ marginTop: 16, fontSize: 12.5, opacity: 0.75 }}>
        {t("de_donde")}
      </p>
    </div>
  );
}
