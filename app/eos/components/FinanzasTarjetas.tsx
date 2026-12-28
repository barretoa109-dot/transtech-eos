"use client";

import { useCallback, useEffect, useState } from "react";
import { CreditCard, Plus, X } from "lucide-react";

import { useLocale, useTranslations } from "use-intl";

import { diaConAnio, diaYMes } from "@/lib/eos/fecha-corta";
import { leerCasilla } from "@/lib/regional/formato";

import type { Motivos } from "@/lib/regional/frases";
import { useFormato } from "./regional/ProveedorRegional";
import { useFrases } from "./regional/useFrases";
import { useErrores } from "./regional/useErrores";
import { leerTasa } from "./prestamos/formato";

type CompraViva = {
  id: string;
  descripcion: string;
  monto_cuota: number;
  cuota_actual: number;
  cuotas_totales: number;
  cuotas_restantes: number;
  falta: number;
  ultima_cuota: string;
};

type Tarjeta = {
  id: string;
  emisor: string;
  nombre: string | null;
  moneda: string;
  linea_total: number | null;
  saldo_utilizado: number | null;
  saldo_al: string | null;
  disponible: number | null;
  utilizacion: number | null;
  aprieta: boolean;
  dia_cierre: number | null;
  dia_vencimiento: number | null;
  proximo_cierre: string | null;
  proximo_vencimiento: string | null;
  dias_para_vencer: number | null;
  pago_minimo: number | null;
  pago_total: number | null;
  resumen_al: string | null;
  /** En % por año. `null` si la persona no la cargó. */
  tasa_anual: number | null;
  a_pagar: number | null;
  a_pagar_origen: "resumen" | "cuotas" | null;
  a_pagar_es_piso: boolean;
  compras: CompraViva[];
  cuotas_por_mes: number;
  libre_desde: string | null;
  confianza: Motivos;
};

type Respuesta = {
  configurado?: boolean;
  moneda?: string;
  tarjetas?: Tarjeta[];
  repetidas?: { tarjeta: string; acreedor: string }[];
};

type CompraEditable = {
  descripcion: string;
  monto_cuota: string;
  cuotas_totales: string;
  cuotas_pagadas: string;
  primera_cuota: string;
};

type Editable = {
  emisor: string;
  nombre: string;
  moneda: string;
  linea_total: string;
  saldo_utilizado: string;
  saldo_anterior: number | null;
  saldo_al: string | null;
  dia_cierre: string;
  dia_vencimiento: string;
  pago_minimo: string;
  pago_total: string;
  resumen_al: string;
  tasa_anual: string;
  compras: CompraEditable[];
};

const VACIA: Editable = {
  emisor: "",
  nombre: "",
  moneda: "PYG",
  linea_total: "",
  saldo_utilizado: "",
  saldo_anterior: null,
  saldo_al: null,
  dia_cierre: "",
  dia_vencimiento: "",
  pago_minimo: "",
  pago_total: "",
  resumen_al: "",
  tasa_anual: "",
  compras: [],
};

/**
 * Tarjetas: el ciclo, lo que se debe y cuándo hay que pagarlo.
 *
 * ============================================================
 * LA PREGUNTA ES CUÁNTO Y CUÁNDO
 * ============================================================
 *
 * "Pagás ₲ 2.300.000 el 5 de octubre, dentro de 27 días" es lo que alguien
 * viene a saber. La línea, la utilización y las cuotas son el respaldo.
 *
 * ============================================================
 * EL PISO SE DICE PISO
 * ============================================================
 *
 * Sin resumen cargado, lo que se muestra es la suma de las cuotas conocidas —y
 * en el mes casi con seguridad hubo compras de un solo pago que nadie cargó.
 * Presentar ese número como el total del resumen haría que alguien pague de
 * menos y entre en mora. Va escrito al lado, no en una nota al pie.
 */
export default function FinanzasTarjetas({
  moneda = "PYG",
  onHayDatos,
}: {
  moneda?: string;
  /** Avisa si hay alguna tarjeta cargada, para que la pantalla no diga "no hay nada" arriba de ellas. */
  onHayDatos?: (hay: boolean) => void;
}) {
  const t = useTranslations("finanzas.tarjetas");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const formato = useFormato();
  const escribir = useFrases();
  const { deGuardado } = useErrores();
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [editables, setEditables] = useState<Editable[]>([]);
  const [editando, setEditando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  const cargar = useCallback(() => {
    return fetch("/api/finanzas/tarjetas", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("fallo"))))
      .then((payload: Respuesta) => {
        setDatos(payload);
        onHayDatos?.((payload.tarjetas ?? []).length > 0);
        setEditables(
          (payload.tarjetas ?? []).map((t) => ({
            emisor: t.emisor,
            nombre: t.nombre ?? "",
            moneda: t.moneda,
            linea_total: formato.paraEditar(t.linea_total, t.moneda),
            saldo_utilizado: formato.paraEditar(t.saldo_utilizado, t.moneda),
            saldo_anterior: t.saldo_utilizado,
            saldo_al: t.saldo_al,
            dia_cierre: t.dia_cierre === null ? "" : String(t.dia_cierre),
            dia_vencimiento: t.dia_vencimiento === null ? "" : String(t.dia_vencimiento),
            pago_minimo: formato.paraEditar(t.pago_minimo, t.moneda),
            pago_total: formato.paraEditar(t.pago_total, t.moneda),
            resumen_al: t.resumen_al ?? "",
            tasa_anual: t.tasa_anual === null ? "" : formato.numero(t.tasa_anual),
            compras: t.compras.map((c) => ({
              descripcion: c.descripcion,
              monto_cuota: formato.paraEditar(c.monto_cuota, t.moneda),
              cuotas_totales: String(c.cuotas_totales),
              cuotas_pagadas: String(c.cuotas_totales - c.cuotas_restantes),
              primera_cuota: "",
            })),
          })),
        );
      })
      .catch(() => setDatos(null));
  }, [onHayDatos, formato]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (!datos) return null;

  const tarjetas = datos.tarjetas ?? [];

  /*
   * Sin datos base se calla SOLO si no hay nada que mostrar.
   *
   * Hasta el 29/09/2026 se callaba siempre que faltara la Constitución
   * Financiera, aunque hubiera tarjetas cargadas. El chat carga tarjetas y
   * compras sin pasar por esa configuración: una persona dictó una compra con
   * la Green, el ejecutor la guardó —cinco veces, porque cada "no está" la
   * volvía a mandar— y esta pantalla seguía diciendo "Todavía no hay nada que
   * mostrar acá". Lo que está guardado se muestra.
   */
  if (datos.configurado === false && tarjetas.length === 0) return null;
  const fmt = (n: number, m = moneda) => formato.dinero(n, m);

  async function guardar() {
    // Una tasa que no se entiende se corrige acá: el servidor la guardaría vacía sin avisar.
    const ilegible = editables.find((x) => x.tasa_anual.trim() !== "" && leerTasa(x.tasa_anual) === null);
    if (ilegible) {
      setError(t("tasa_ilegible", { texto: ilegible.tasa_anual.trim(), ejemplo: formato.numero(45.5) }));
      return;
    }

    setGuardando(true);
    setError("");

    try {
      const res = await fetch("/api/finanzas/tarjetas", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          tarjetas: editables.map((t) => ({
            emisor: t.emisor,
            nombre: t.nombre,
            moneda: t.moneda,
            linea_total: leerCasilla(formato, t.linea_total, t.moneda),
            saldo_utilizado: leerCasilla(formato, t.saldo_utilizado, t.moneda),
            saldo_anterior: t.saldo_anterior,
            saldo_al: t.saldo_al,
            dia_cierre: t.dia_cierre,
            dia_vencimiento: t.dia_vencimiento,
            pago_minimo: leerCasilla(formato, t.pago_minimo, t.moneda),
            pago_total: leerCasilla(formato, t.pago_total, t.moneda),
            resumen_al: t.resumen_al || null,
            tasa_anual: leerTasa(t.tasa_anual),
            compras: t.compras.map((c) => ({
              descripcion: c.descripcion,
              monto_cuota: leerCasilla(formato, c.monto_cuota, t.moneda),
              cuotas_totales: c.cuotas_totales,
              cuotas_pagadas: c.cuotas_pagadas,
              primera_cuota: c.primera_cuota || null,
            })),
          })),
        }),
      });

      if (!res.ok) throw new Error("fallo");

      setEditando(false);
      await cargar();
    } catch (e) {
      setError(deGuardado(e));
    } finally {
      setGuardando(false);
    }
  }

  const cambiar = (i: number, campo: keyof Editable, valor: string) =>
    setEditables((prev) => prev.map((t, j) => (j === i ? { ...t, [campo]: valor } : t)));

  const cambiarCompra = (i: number, j: number, campo: keyof CompraEditable, valor: string) =>
    setEditables((prev) =>
      prev.map((t, x) =>
        x === i
          ? { ...t, compras: t.compras.map((c, y) => (y === j ? { ...c, [campo]: valor } : c)) }
          : t,
      ),
    );

  /* ---------- editor ---------- */
  if (editando) {
    return (
      <div className="card fin-card">
        <div className="fin-head">
          <span className="fin-badge fin-badge-neutral">
            <CreditCard size={14} />
            {t("titulo")}
          </span>
        </div>

        <p className="prose" style={{ marginTop: 10, fontSize: 13, opacity: 0.8 }}>
          {t("ayuda")}
        </p>

        <div style={{ display: "grid", gap: 16, marginTop: 12 }}>
          {editables.map((x, i) => (
            <div
              key={i}
              style={{ borderTop: i > 0 ? "1px solid var(--line-soft)" : "none", paddingTop: i > 0 ? 14 : 0 }}
            >
              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                <input
                  type="text"
                  value={x.emisor}
                  onChange={(e) => cambiar(i, "emisor", e.target.value)}
                  placeholder={t("ej_emisor")}
                  style={{ ...campo(0), flex: 2, minWidth: 140 }}
                  aria-label={t("emisor")}
                />
                <input
                  type="text"
                  value={x.nombre}
                  onChange={(e) => cambiar(i, "nombre", e.target.value)}
                  placeholder={t("como_le_decis")}
                  style={{ ...campo(0), flex: 1, minWidth: 110 }}
                  aria-label={t("como_la_llamas")}
                />
                <button
                  type="button"
                  onClick={() => setEditables((prev) => prev.filter((_, j) => j !== i))}
                  aria-label={t("quitar")}
                  style={{ background: "none", border: "none", cursor: "pointer", opacity: 0.5 }}
                >
                  <X size={15} />
                </button>
              </div>

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                <input
                  type="text"
                  inputMode="numeric"
                  value={x.linea_total}
                  onChange={(e) => cambiar(i, "linea_total", e.target.value)}
                  placeholder={t("tu_linea")}
                  style={{ ...campo(0), flex: 1, minWidth: 100 }}
                  aria-label={t("linea_total")}
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={x.saldo_utilizado}
                  onChange={(e) => cambiar(i, "saldo_utilizado", e.target.value)}
                  placeholder={t("usado")}
                  style={{ ...campo(0), flex: 1, minWidth: 90 }}
                  aria-label={t("saldo_utilizado")}
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={x.dia_cierre}
                  onChange={(e) => cambiar(i, "dia_cierre", e.target.value)}
                  placeholder={t("cierra")}
                  style={{ ...campo(0), width: 80 }}
                  aria-label={t("dia_cierre")}
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={x.dia_vencimiento}
                  onChange={(e) => cambiar(i, "dia_vencimiento", e.target.value)}
                  placeholder={t("vence")}
                  style={{ ...campo(0), width: 80 }}
                  aria-label={t("dia_vencimiento")}
                />
              </div>

              <div style={{ display: "flex", gap: 6, flexWrap: "wrap", marginTop: 6 }}>
                <input
                  type="text"
                  inputMode="numeric"
                  value={x.pago_total}
                  onChange={(e) => cambiar(i, "pago_total", e.target.value)}
                  placeholder={t("total_resumen_corto")}
                  style={{ ...campo(0), flex: 1, minWidth: 130 }}
                  aria-label={t("total_resumen")}
                />
                <input
                  type="text"
                  inputMode="numeric"
                  value={x.pago_minimo}
                  onChange={(e) => cambiar(i, "pago_minimo", e.target.value)}
                  placeholder={t("minimo_corto")}
                  style={{ ...campo(0), flex: 1, minWidth: 110 }}
                  aria-label={t("minimo")}
                />
                <input
                  type="date"
                  value={x.resumen_al}
                  onChange={(e) => cambiar(i, "resumen_al", e.target.value)}
                  style={{ ...campo(0), flex: 1, minWidth: 140 }}
                  aria-label={t("fecha_resumen")}
                />
              </div>

              {/* La tasa: con ella el plan de deudas calcula el interés. */}
              <div style={{ display: "flex", gap: "6px 10px", flexWrap: "wrap", alignItems: "center", marginTop: 6 }}>
                <input
                  type="text"
                  inputMode="decimal"
                  value={x.tasa_anual}
                  onChange={(e) => {
                    setError("");
                    cambiar(i, "tasa_anual", e.target.value);
                  }}
                  placeholder={t("tasa_corta")}
                  style={{ ...campo(0), flex: 1, minWidth: 130 }}
                  aria-label={t("tasa")}
                  aria-describedby={`tasa-ayuda-${i}`}
                />
                <span id={`tasa-ayuda-${i}`} className="prose" style={{ flex: 2, minWidth: 200, fontSize: 13, opacity: 0.8 }}>
                  {t("tasa_ayuda")}
                </span>
              </div>

              {/* Las compras en cuotas de esta tarjeta. */}
              <div style={{ display: "grid", gap: 6, marginTop: 8, paddingLeft: 10 }}>
                {x.compras.map((c, j) => (
                  <div key={j} style={{ display: "flex", gap: 6, flexWrap: "wrap", alignItems: "center" }}>
                    <input
                      type="text"
                      value={c.descripcion}
                      onChange={(e) => cambiarCompra(i, j, "descripcion", e.target.value)}
                      placeholder={t("ej_compra")}
                      style={{ ...campo(0), flex: 2, minWidth: 120 }}
                      aria-label={t("que_compraste")}
                    />
                    <input
                      type="text"
                      inputMode="numeric"
                      value={c.monto_cuota}
                      onChange={(e) => cambiarCompra(i, j, "monto_cuota", e.target.value)}
                      placeholder={t("cuota")}
                      style={{ ...campo(0), flex: 1, minWidth: 90 }}
                      aria-label={t("monto_cuota")}
                    />
                    <input
                      type="text"
                      inputMode="numeric"
                      value={c.cuotas_pagadas}
                      onChange={(e) => cambiarCompra(i, j, "cuotas_pagadas", e.target.value)}
                      placeholder={t("pagadas")}
                      style={{ ...campo(0), width: 85 }}
                      aria-label={t("cuotas_pagadas")}
                    />
                    <input
                      type="text"
                      inputMode="numeric"
                      value={c.cuotas_totales}
                      onChange={(e) => cambiarCompra(i, j, "cuotas_totales", e.target.value)}
                      placeholder={t("de")}
                      style={{ ...campo(0), width: 65 }}
                      aria-label={t("cuotas_totales")}
                    />
                    <button
                      type="button"
                      onClick={() =>
                        setEditables((prev) =>
                          prev.map((otra, y) =>
                            y === i ? { ...otra, compras: otra.compras.filter((_, z) => z !== j) } : otra,
                          ),
                        )
                      }
                      aria-label={t("quitar_compra")}
                      style={{ background: "none", border: "none", cursor: "pointer", opacity: 0.5 }}
                    >
                      <X size={14} />
                    </button>
                  </div>
                ))}

                <button
                  type="button"
                  className="chip"
                  style={{ cursor: "pointer", justifySelf: "start" }}
                  onClick={() =>
                    setEditables((prev) =>
                      prev.map((x, y) =>
                        y === i
                          ? {
                              ...x,
                              compras: [
                                ...x.compras,
                                {
                                  descripcion: "",
                                  monto_cuota: "",
                                  cuotas_totales: "",
                                  cuotas_pagadas: "0",
                                  primera_cuota: "",
                                },
                              ],
                            }
                          : x,
                      ),
                    )
                  }
                >
                  <Plus size={12} /> {t("compra_en_cuotas")}
                </button>
              </div>
            </div>
          ))}
        </div>

        <button
          type="button"
          className="chip"
          style={{ marginTop: 12, cursor: "pointer" }}
          onClick={() => setEditables((prev) => [...prev, { ...VACIA, moneda }])}
        >
          <Plus size={12} /> {t("agregar")}
        </button>

        {error && (
          <p className="prose" style={{ marginTop: 10, color: "var(--amber)" }}>
            {error}
          </p>
        )}

        <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
          <button
            type="button"
            className="reco-btn"
            onClick={() => {
              setEditando(false);
              void cargar();
            }}
            disabled={guardando}
          >
            {tc("acciones.cancelar")}
          </button>
          <button
            type="button"
            className="chip"
            onClick={() => void guardar()}
            disabled={guardando}
            style={{ cursor: guardando ? "wait" : "pointer" }}
          >
            {guardando ? tc("acciones.guardando") : tc("acciones.guardar")}
          </button>
        </div>
      </div>
    );
  }

  /* ---------- vista ---------- */
  return (
    <div className="card fin-card">
      <div className="fin-head">
        <span
          className={`fin-badge ${tarjetas.some((t) => t.aprieta) ? "fin-badge-atencion" : "fin-badge-neutral"}`}
        >
          <CreditCard size={14} />
          {t("titulo")}
        </span>
      </div>

      {tarjetas.length === 0 ? (
        <p className="prose" style={{ marginTop: 10 }}>
          {t("nada")}
        </p>
      ) : (
        <div style={{ display: "grid", gap: 16 }}>
          {tarjetas.map((x) => (
            <div key={x.id}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "baseline" }}>
                <strong style={{ fontSize: 14 }}>{x.nombre ?? x.emisor}</strong>
                {x.utilizacion !== null && (
                  <span className="fin-row-value" style={{ whiteSpace: "nowrap" }}>
                    {t("porcentaje_usado", { porcentaje: formato.porcentaje(Math.round(x.utilizacion * 100)) })}
                  </span>
                )}
              </div>

              {/* La conclusión: cuánto y cuándo. */}
              <p className="prose" style={{ marginTop: 5, fontSize: 13 }}>
                {x.a_pagar !== null && x.proximo_vencimiento !== null ? (
                  <>
                    {t.rich(x.dias_para_vencer === null ? "pagas_el" : "pagas_el_dias", {
                      monto: fmt(x.a_pagar, x.moneda),
                      fecha: diaYMes(x.proximo_vencimiento, idioma),
                      dias: x.dias_para_vencer ?? 0,
                      b: (x) => <strong>{x}</strong>,
                    })}{" "}
                    {x.a_pagar_es_piso && (
                      <span style={{ opacity: 0.75 }}>
                        {t("es_piso")}
                      </span>
                    )}
                  </>
                ) : x.proximo_vencimiento !== null ? (
                  t("vence_sin_monto", { fecha: diaYMes(x.proximo_vencimiento, idioma) })
                ) : (
                  t("sin_dia")
                )}
              </p>

              {x.pago_minimo !== null && x.a_pagar_origen === "resumen" ? (
                <p className="prose" style={{ marginTop: 2, fontSize: 12, opacity: 0.7 }}>
                  {x.tasa_anual === null
                    ? t("el_minimo", { monto: fmt(x.pago_minimo, x.moneda) })
                    : t("el_minimo_tasa", {
                        monto: fmt(x.pago_minimo, x.moneda),
                        tasa: formato.porcentaje(x.tasa_anual, 2),
                      })}
                </p>
              ) : (
                x.tasa_anual !== null && (
                  <p className="prose" style={{ marginTop: 2, fontSize: 12, opacity: 0.7 }}>
                    {t("tasa_es", { tasa: formato.porcentaje(x.tasa_anual, 2) })}
                  </p>
                )
              )}

              {/* La línea, con la barra. */}
              {x.utilizacion !== null && (
                <div style={{ marginTop: 7 }}>
                  <div
                    style={{
                      height: 6,
                      borderRadius: 999,
                      background: "var(--line-soft)",
                      overflow: "hidden",
                    }}
                    role="img"
                    aria-label={t("barra", { porcentaje: formato.porcentaje(Math.round(x.utilizacion * 100)) })}
                  >
                    <div
                      style={{
                        width: `${Math.min(100, Math.round(x.utilizacion * 100))}%`,
                        height: "100%",
                        background: x.aprieta ? "var(--amber)" : "var(--green)",
                      }}
                    />
                  </div>
                  <p className="prose" style={{ fontSize: 12, opacity: 0.7, marginTop: 4 }}>
                    {t("te_quedan", { disponible: fmt(x.disponible ?? 0, x.moneda), linea: fmt(x.linea_total ?? 0, x.moneda) })}
                    {x.saldo_al && <> · {t("segun", { fecha: diaYMes(x.saldo_al, idioma) })}</>}
                    {x.aprieta && (
                      <> · {t("aprieta")}</>
                    )}
                  </p>
                </div>
              )}

              {/* Las compras en cuotas: de qué está hecho lo que paga. */}
              {x.compras.length > 0 && (
                <div className="fin-rows" style={{ marginTop: 8 }}>
                  {x.compras.map((c) => (
                    <div className="fin-row" key={c.id}>
                      <span className="fin-row-label">
                        {c.descripcion}
                        <span style={{ opacity: 0.6 }}>
                          {" "}
                          · {t("cuota_de", { actual: String(c.cuota_actual), total: String(c.cuotas_totales) })}
                        </span>
                      </span>
                      <span className="fin-row-value">{fmt(c.monto_cuota, x.moneda)}</span>
                    </div>
                  ))}
                </div>
              )}

              {x.libre_desde && (
                <p className="prose" style={{ marginTop: 5, fontSize: 12, opacity: 0.7 }}>
                  {t("comprometen", { monto: fmt(x.cuotas_por_mes, x.moneda), fecha: diaConAnio(x.libre_desde, idioma) })}
                </p>
              )}

              {x.confianza.frases.length > 0 && (
                <p className="prose" style={{ marginTop: 5, fontSize: 12, opacity: 0.6 }}>
                  {x.confianza.frases.map(escribir).join("; ")}.
                </p>
              )}
            </div>
          ))}
        </div>
      )}

      {/*
        Que armarPanorama lo resuelva no significa que la persona no deba
        enterarse de que tiene lo mismo cargado dos veces.
      */}
      {(datos.repetidas ?? []).length > 0 && (
        <p className="prose" style={{ marginTop: 12, fontSize: 13 }}>
          {(datos.repetidas ?? []).map((r) => (
            <span key={r.acreedor}>
              {t.rich("repetida", { tarjeta: r.tarjeta, acreedor: r.acreedor, b: (x) => <strong>{x}</strong> })}
            </span>
          ))}
        </p>
      )}

      {error && (
        <p className="prose" style={{ marginTop: 10, color: "var(--amber)" }}>
          {error}
        </p>
      )}

      <button
        type="button"
        className="chip"
        style={{ marginTop: 12, cursor: "pointer" }}
        onClick={() => {
          setEditando(true);
          if (editables.length === 0) setEditables([{ ...VACIA, moneda }]);
        }}
      >
        {tarjetas.length === 0 ? t("cargar_una") : tc("acciones.editar")}
      </button>
    </div>
  );
}

function campo(ancho: number) {
  return {
    padding: "9px 10px",
    borderRadius: 8,
    border: "1px solid var(--border, #e2e8f0)",
    fontSize: 16,
    ...(ancho ? { width: ancho } : {}),
  } as const;
}
