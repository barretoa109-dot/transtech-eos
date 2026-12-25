"use client";

import { useCallback, useEffect, useState } from "react";
import { PiggyBank } from "lucide-react";

import { useTranslations } from "use-intl";

import type { Motivos, Nombrado } from "@/lib/regional/frases";
import { useFormato } from "./regional/ProveedorRegional";
import { useFrases, useNombre } from "./regional/useFrases";

type Presupuesto = {
  ingreso_esperado: number;
  obligaciones: number;
  detalle_obligaciones: (Nombrado & { monto: number })[];
  ahorro: number;
  para_el_dia_a_dia: number;
  gasto_habitual: number | null;
  margen: number | null;
  consumido: number;
  restante: number;
  dias_transcurridos: number;
  dias_restantes: number;
  ritmo_diario: number;
  proyeccion_cierre: number;
  alcanza: boolean;
  confianza: Motivos;
};

type Respuesta = { configurado?: boolean; moneda?: string; presupuesto?: Presupuesto };

/**
 * El presupuesto que armó EOS, no el que llenó el usuario.
 *
 * ============================================================
 * CINCO LÍNEAS Y UNA CONCLUSIÓN
 * ============================================================
 *
 * Lo que entra, lo comprometido, lo que se aparta para ahorrar, lo que queda
 * para vivir, y si eso alcanza contra lo que esa persona suele gastar.
 *
 * Nada de veinticinco categorías con un control deslizante cada una. La
 * doctrina lo prohíbe y además nadie las mantiene después de la primera semana.
 *
 * ============================================================
 * LA CONCLUSIÓN VA ARRIBA
 * ============================================================
 *
 * "Vas a cerrar el mes 400.000 por encima de lo que hay" es lo que la persona
 * vino a saber. Las cinco líneas son el respaldo, y van debajo para quien
 * quiera revisarlas.
 *
 * ============================================================
 * Y LO QUE NO SE SABE SE DICE
 * ============================================================
 *
 * Un presupuesto con ingreso desconocido y sin historial es una cuenta sobre
 * ceros. Se muestra igual —esconderlo no lo mejora— pero con lo que le falta
 * escrito al lado, porque un número sin contexto se lee como un veredicto.
 */
export default function FinanzasPresupuesto({ moneda = "PYG" }: { moneda?: string }) {
  const escribir = useFrases();
  const t = useTranslations("finanzas.presupuesto");
  const tc = useTranslations("common");
  const formato = useFormato();
  const nombrar = useNombre();
  const [datos, setDatos] = useState<Respuesta | null>(null);

  const cargar = useCallback(() => {
    return fetch("/api/finanzas/presupuesto", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("fallo"))))
      .then(setDatos)
      .catch(() => setDatos(null));
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (!datos || datos.configurado === false || !datos.presupuesto) return null;

  const p = datos.presupuesto;

  // Sin ingreso no hay presupuesto que mostrar, solo una cuenta sobre ceros.
  if (p.ingreso_esperado <= 0) return null;

  const fmt = (n: number) => formato.dinero(n, moneda);
  const primeras = p.detalle_obligaciones
    .slice(0, 3)
    .map(nombrar)
    .join(", ");
  const consumidoPct =
    p.ingreso_esperado - p.ahorro > 0
      ? Math.min(100, Math.round((p.consumido / (p.ingreso_esperado - p.ahorro)) * 100))
      : 0;

  return (
    <div className="card fin-card">
      <div className="fin-head">
        <span className={`fin-badge ${p.alcanza ? "fin-badge-seguro" : "fin-badge-atencion"}`}>
          <PiggyBank size={14} />
          {t("titulo")}
        </span>
      </div>

      {/* La conclusión primero. */}
      <p className="prose" style={{ marginTop: 8, marginBottom: 14, fontSize: 14 }}>
        {t.rich("llevas", { gastado: fmt(p.consumido), dias: p.dias_transcurridos, b: (x) => <strong>{x}</strong> })}
        {p.dias_restantes > 0
          ? t.rich(p.alcanza ? "quedan_bien" : "quedan_mal", {
              dias: p.dias_restantes,
              cierre: fmt(p.proyeccion_cierre),
              exceso: fmt(p.proyeccion_cierre - (p.ingreso_esperado - p.ahorro)),
              b: (x) => <strong>{x}</strong>,
            })
          : t("cerrado")}
      </p>

      {/* Las cinco líneas: el respaldo de la conclusión de arriba. */}
      <div className="fin-rows">
        <div className="fin-row">
          <span className="fin-row-label">{t("esperas")}</span>
          <span className="fin-row-value is-ok">{fmt(p.ingreso_esperado)}</span>
        </div>
        <div className="fin-row">
          <span className="fin-row-label">
            {t("comprometido")}
            {p.detalle_obligaciones.length > 0 && (
              <span className="prose" style={{ display: "block", fontSize: 12, opacity: 0.65 }}>
                {p.detalle_obligaciones.length > 3
                  ? tc("enumerar.y_mas", { lista: primeras, cantidad: String(p.detalle_obligaciones.length - 3) })
                  : primeras}
              </span>
            )}
          </span>
          <span className="fin-row-value">− {fmt(p.obligaciones)}</span>
        </div>
        <div className="fin-row">
          <span className="fin-row-label">{t("ahorro")}</span>
          <span className="fin-row-value">− {fmt(p.ahorro)}</span>
        </div>
        <div className="fin-row">
          <span className="fin-row-label">
            <strong>{t("dia_a_dia")}</strong>
          </span>
          <span className="fin-row-value">
            <strong>{fmt(p.para_el_dia_a_dia)}</strong>
          </span>
        </div>
      </div>

      {/* El margen, que sale de la persona y no de un porcentaje inventado. */}
      {p.margen !== null && p.gasto_habitual !== null && (
        <p className="prose" style={{ marginTop: 12, fontSize: 13 }}>
          {t.rich(p.margen >= 0 ? "margen_bien" : "margen_mal", {
            habitual: fmt(p.gasto_habitual),
            margen: fmt(Math.abs(p.margen)),
            b: (x) => <strong>{x}</strong>,
          })}
        </p>
      )}

      {/* Cuánto se lleva consumido, en una barra y no en un gráfico. */}
      <div style={{ marginTop: 12 }}>
        <div
          style={{
            height: 6,
            borderRadius: 999,
            background: "var(--line-soft)",
            overflow: "hidden",
          }}
          role="img"
          aria-label={t("barra", { porcentaje: formato.porcentaje(consumidoPct) })}
        >
          <div
            style={{
              width: `${consumidoPct}%`,
              height: "100%",
              background: p.alcanza ? "var(--green)" : "var(--amber)",
            }}
          />
        </div>
        <p className="prose" style={{ fontSize: 12, opacity: 0.7, marginTop: 6 }}>
          {t("consumido", { porcentaje: formato.porcentaje(consumidoPct), monto: fmt(p.restante) })}
        </p>
      </div>

      {/* Lo que EOS todavía no sabe, dicho. */}
      {p.confianza.frases.length > 0 && (
        <p className="prose" style={{ marginTop: 10, fontSize: 12, opacity: 0.7 }}>
          {t("con_lo_que_tengo", { motivos: p.confianza.frases.map(escribir).join("; ") })}
        </p>
      )}
    </div>
  );
}
