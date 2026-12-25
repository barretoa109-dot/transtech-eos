"use client";

import { useCallback, useEffect, useState } from "react";
import { LifeBuoy } from "lucide-react";

import { useTranslations } from "use-intl";

import type { Frase, Motivos } from "@/lib/regional/frases";
import { useFormato } from "./regional/ProveedorRegional";
import { useFrases } from "./regional/useFrases";

type Opcion = { meses: number; meta: number; falta: number; aporte_mensual: number };

type Fondo = {
  gasto_esencial: number;
  base: "observado" | "declarado";
  detalle: { etiqueta: string; frase?: Frase; monto: number }[];
  sin_reconocer: number;
  fondo_actual: number;
  meses_cubiertos: number | null;
  meses_elegidos: number | null;
  meta: number | null;
  falta: number | null;
  aporte_mensual: number | null;
  opciones: Opcion[];
  sugerencia: { meses: number; porque: Frase } | null;
  confianza: Motivos;
};

type Respuesta = {
  configurado?: boolean;
  fondo?: Fondo;
  /** El objetivo que respalda al fondo, si ya existe. */
  fondo_objetivo?: { id: string } | null;
};

/**
 * El fondo de emergencia, con los números de esta persona.
 *
 * ============================================================
 * LA PREGUNTA VA ANTES QUE EL CONSEJO
 * ============================================================
 *
 * "Tres a seis meses" es la recomendación más repetida de la educación
 * financiera y viene de economías con seguro de desempleo. Acá no se afirma:
 * se muestra lo que cuesta CADA opción con el gasto esencial real de la
 * persona, y elige ella.
 *
 * Cuando EOS tiene un dato que sostenga una sugerencia —que el ingreso llega
 * parejo o que varía— la dice CON el motivo al lado. Sin dato, no sugiere.
 *
 * ============================================================
 * PRIMERO CUÁNTO AGUANTA HOY
 * ============================================================
 *
 * "Si hoy se corta tu ingreso, aguantás 1,2 meses" es la respuesta a la
 * pregunta que trae quien abre esto. La meta y el aporte vienen después.
 */
export default function FinanzasFondo({ moneda = "PYG" }: { moneda?: string }) {
  const t = useTranslations("finanzas.fondo");
  const tc = useTranslations("common");
  const formato = useFormato();
  const escribir = useFrases();
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(() => {
    return fetch("/api/finanzas/objetivos", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("fallo"))))
      .then(setDatos)
      .catch(() => setDatos(null));
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const fondo = datos?.fondo;
  if (!datos || datos.configurado === false || !fondo) return null;

  // Sin saber cuánto cuesta un mes de vida no hay fondo que calcular, y una
  // tarjeta que dice "no sé nada" no vale el espacio que ocupa.
  if (fondo.gasto_esencial <= 0) return null;

  const fmt = (n: number) => formato.dinero(n, moneda);
  const cubiertos = fondo.meses_cubiertos ?? 0;
  const primeros = fondo.detalle
    .slice(0, 3)
    .map((d) => (d.frase ? escribir(d.frase) : d.etiqueta))
    .join(", ");

  /** "1,2 meses" se lee peor que "poco más de un mes" cuando el número es chico. */
  function enPalabras(meses: number): string {
    if (meses < 1) {
      const dias = Math.round(meses * 30);
      return dias <= 1 ? t("tiempo.menos_de_un_dia") : t("tiempo.dias", { dias: String(dias) });
    }
    return meses < 2 ? t("tiempo.poco_mas") : t("tiempo.meses", { meses: formato.numero(meses, 1) });
  }

  /** Adoptar una cobertura crea el objetivo si no existía, o lo actualiza. */
  async function elegir(meses: number) {
    setGuardando(true);
    try {
      const existente = datos?.fondo_objetivo ?? null;

      await fetch("/api/finanzas/objetivos", {
        method: existente ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          existente
            ? { id: existente.id, meses_cobertura: meses }
            : {
                titulo: t("nombre"),
                clase: "fondo_emergencia",
                valor_objetivo: (fondo?.gasto_esencial ?? 0) * meses,
                valor_actual: fondo?.fondo_actual ?? 0,
                meses_cobertura: meses,
                // El más importante de todos: es el que sostiene a los demás
                // cuando algo sale mal.
                prioridad: 1,
                moneda,
              },
        ),
      });

      await cargar();
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="card fin-card">
      <div className="fin-head">
        <span
          className={`fin-badge ${cubiertos >= 3 ? "fin-badge-seguro" : cubiertos >= 1 ? "fin-badge-atencion" : "fin-badge-accion"}`}
        >
          <LifeBuoy size={14} />
          {t("titulo")}
        </span>
      </div>

      {/* La conclusión primero. */}
      <p className="prose" style={{ marginTop: 8, marginBottom: 12, fontSize: 14 }}>
        {fondo.fondo_actual > 0
          ? t.rich("aguantas", {
              fondo: fmt(fondo.fondo_actual),
              tiempo: enPalabras(cubiertos),
              mes: fmt(fondo.gasto_esencial),
              b: (x) => <strong>{x}</strong>,
            })
          : t.rich("nada_apartado", { mes: fmt(fondo.gasto_esencial), b: (x) => <strong>{x}</strong> })}
      </p>

      {/* Cuando ya eligió, la meta y el aporte. */}
      {fondo.meses_elegidos !== null && fondo.meta !== null ? (
        <div className="fin-rows">
          <div className="fin-row">
            <span className="fin-row-label">
              {t("elegiste", { meses: fondo.meses_elegidos })}
            </span>
            <span className="fin-row-value">{fmt(fondo.meta)}</span>
          </div>
          <div className="fin-row">
            <span className="fin-row-label">{t("falta")}</span>
            <span className="fin-row-value">{fmt(fondo.falta ?? 0)}</span>
          </div>
          {(fondo.aporte_mensual ?? 0) > 0 && (
            <div className="fin-row">
              <span className="fin-row-label">
                <strong>{t("apartando_anio")}</strong>
              </span>
              <span className="fin-row-value">
                <strong>{fmt(fondo.aporte_mensual ?? 0)}</strong>
              </span>
            </div>
          )}
        </div>
      ) : (
        <>
          <p className="prose" style={{ fontSize: 13, marginBottom: 8 }}>
            {t("cuantos")}
          </p>

          <div style={{ display: "grid", gap: 6 }}>
            {fondo.opciones.map((o) => (
              <button
                key={o.meses}
                type="button"
                className="reco-btn"
                onClick={() => void elegir(o.meses)}
                disabled={guardando}
                style={{ cursor: guardando ? "wait" : "pointer", textAlign: "left" }}
              >
                <strong>{t("opcion", { meses: o.meses })}</strong> · {fmt(o.meta)}
                {" · "}
                {o.falta > 0 ? t("opcion_aporte", { monto: fmt(o.aporte_mensual) }) : t("ya_lo_tenes")}
              </button>
            ))}
          </div>
        </>
      )}

      {/* La sugerencia, siempre con su motivo. */}
      {fondo.sugerencia && fondo.meses_elegidos === null && (
        <p className="prose" style={{ marginTop: 10, fontSize: 13 }}>
          {t("sugerencia", { meses: String(fondo.sugerencia.meses), porque: escribir(fondo.sugerencia.porque) })}
        </p>
      )}

      {/* De dónde salió el gasto esencial. */}
      <p className="prose" style={{ marginTop: 10, fontSize: 12, opacity: 0.65 }}>
        {fondo.base === "declarado"
          ? t("base_declarado", {
              lista:
                fondo.detalle.length > 3
                  ? tc("enumerar.y_mas", { lista: primeros, cantidad: String(fondo.detalle.length - 3) })
                  : primeros,
            })
          : t("base_observado")}
        {fondo.sin_reconocer > 0 && (
          <> {t("sin_clasificar", { monto: fmt(fondo.sin_reconocer) })}</>
        )}
      </p>

      {fondo.confianza.frases.length > 0 && (
        <p className="prose" style={{ marginTop: 6, fontSize: 12, opacity: 0.6 }}>
          {fondo.confianza.frases.map(escribir).join("; ")}.
        </p>
      )}
    </div>
  );
}
