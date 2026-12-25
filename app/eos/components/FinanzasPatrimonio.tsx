"use client";

import { useCallback, useEffect, useState } from "react";
import { Plus, Scale, X } from "lucide-react";

import { useLocale, useTranslations } from "use-intl";

import { nombreDeMonedaEn } from "@/lib/finanzas/monedas";
import { diaConAnio } from "@/lib/eos/fecha-corta";
import { leerCasilla } from "@/lib/regional/formato";

import type { Motivos } from "@/lib/regional/frases";
import { useFormato } from "./regional/ProveedorRegional";
import { useFrases } from "./regional/useFrases";
import { useErrores } from "./regional/useErrores";

type Linea = { nombre: string; tipo: string; monto: number; declarado_el: string | null };

type Patrimonio = {
  moneda: string;
  activos: number;
  detalle_activos: Linea[];
  pasivos: number;
  detalle_pasivos: Linea[];
  neto: number | null;
  falta: string | null;
  desde_cuando: string | null;
  antiguedad_dias: number | null;
  confianza: Motivos;
};

type Bien = {
  nombre: string;
  tipo: string;
  moneda: string;
  valor_declarado: string;
  /** Lo que tenía al cargar, para no refrescar la fecha si no cambió. */
  valor_anterior: number | null;
  valor_declarado_el: string | null;
};

type Respuesta = { configurado?: boolean; moneda?: string; patrimonios?: Patrimonio[]; bienes?: unknown[] };

const TIPOS = ["inmueble", "vehiculo", "inversion", "participacion", "otro"] as const;

const VACIO: Bien = {
  nombre: "",
  tipo: "inmueble",
  moneda: "PYG",
  valor_declarado: "",
  valor_anterior: null,
  valor_declarado_el: null,
};

/**
 * Patrimonio: lo que tenés menos lo que debés.
 *
 * ============================================================
 * SE NIEGA A DAR UN NÚMERO CUANDO FALTA UNA MITAD
 * ============================================================
 *
 * Sumar saldos y llamarlo "patrimonio neto" es la forma más común de mentir en
 * una app de finanzas: alguien con 12 millones en el banco y 40 de préstamo lo
 * tiene NEGATIVO, y el número tranquilizador dice exactamente lo contrario de
 * su situación.
 *
 * Cuando falta una mitad, esta tarjeta muestra lo que sí sabe y explica qué
 * falta para poder calcular el neto. Un renglón que dice "todavía no puedo"
 * es información; un número construido sobre la mitad de los datos, no.
 *
 * ============================================================
 * TODO ES DECLARADO, Y LA FECHA VIAJA CON EL NÚMERO
 * ============================================================
 *
 * EOS no ve saldos bancarios ni tasa autos. La antigüedad del dato más viejo
 * va escrita, porque un patrimonio armado con un saldo de marzo y una deuda de
 * ayer no es de hoy.
 */
export default function FinanzasPatrimonio({ moneda = "PYG" }: { moneda?: string }) {
  const t = useTranslations("finanzas.patrimonio");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { deGuardado } = useErrores();
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [bienes, setBienes] = useState<Bien[]>([]);
  const [editando, setEditando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const formato = useFormato();
  const escribir = useFrases();
  const [verDetalle, setVerDetalle] = useState(false);

  const cargar = useCallback(() => {
    return fetch("/api/finanzas/patrimonio", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("fallo"))))
      .then((payload: Respuesta) => {
        setDatos(payload);
        setBienes(
          ((payload.bienes ?? []) as Record<string, unknown>[]).map((b) => ({
            nombre: (b.nombre as string) ?? "",
            tipo: (b.tipo as string) ?? "otro",
            moneda: (b.moneda as string) ?? moneda,
            valor_declarado: formato.paraEditar(b.valor as number | null, (b.moneda as string) ?? moneda),
            valor_anterior: Number(b.valor ?? 0),
            valor_declarado_el: (b.declarado_el as string | null) ?? null,
          })),
        );
      })
      .catch(() => setDatos(null));
  }, [moneda, formato]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (!datos || datos.configurado === false) return null;

  const principal = (datos.patrimonios ?? [])[0];
  if (!principal) return null;

  const otras = (datos.patrimonios ?? []).slice(1).filter((p) => p.activos > 0 || p.pasivos > 0);
  const fmt = (n: number, m = principal.moneda) => formato.dinero(n, m);

  async function guardar() {
    setGuardando(true);
    setError("");

    try {
      const res = await fetch("/api/finanzas/patrimonio", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          bienes: bienes.map((b) => ({
            nombre: b.nombre,
            tipo: b.tipo,
            moneda: b.moneda,
            valor_declarado: leerCasilla(formato, b.valor_declarado, b.moneda) ?? 0,
            valor_anterior: b.valor_anterior,
            valor_declarado_el: b.valor_declarado_el,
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

  const actualizar = (i: number, campo: keyof Bien, valor: string) =>
    setBienes((prev) => prev.map((b, j) => (j === i ? { ...b, [campo]: valor } : b)));

  /* ---------- editor de bienes ---------- */
  if (editando) {
    return (
      <div className="card fin-card">
        <div className="fin-head">
          <span className="fin-badge fin-badge-neutral">
            <Scale size={14} />
            {t("bienes.titulo")}
          </span>
        </div>

        <p className="prose" style={{ marginTop: 10, fontSize: 13, opacity: 0.8 }}>
          {t("bienes.ayuda")}
        </p>

        <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
          {bienes.map((b, i) => (
            <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              <select
                value={b.tipo}
                onChange={(e) => actualizar(i, "tipo", e.target.value)}
                style={campo(150)}
                aria-label={t("bienes.que_es")}
              >
                {TIPOS.map((tipo) => (
                  <option key={tipo} value={tipo}>
                    {t(`bienes.tipos.${tipo}`)}
                  </option>
                ))}
              </select>
              <input
                type="text"
                value={b.nombre}
                onChange={(e) => actualizar(i, "nombre", e.target.value)}
                placeholder={t("bienes.ejemplo")}
                style={{ ...campo(0), flex: 2, minWidth: 130 }}
                aria-label={t("bienes.nombre")}
              />
              <input
                type="text"
                inputMode="numeric"
                value={b.valor_declarado}
                onChange={(e) => actualizar(i, "valor_declarado", e.target.value)}
                placeholder={t("bienes.vale")}
                style={{ ...campo(0), flex: 1, minWidth: 110 }}
                aria-label={t("bienes.valor")}
              />
              <button
                type="button"
                onClick={() => setBienes((prev) => prev.filter((_, j) => j !== i))}
                aria-label={tc("acciones.quitar")}
                style={{ background: "none", border: "none", cursor: "pointer", opacity: 0.5 }}
              >
                <X size={15} />
              </button>
            </div>
          ))}
        </div>

        <button
          type="button"
          className="chip"
          style={{ marginTop: 10, cursor: "pointer" }}
          onClick={() => setBienes((prev) => [...prev, { ...VACIO, moneda: principal.moneda }])}
        >
          <Plus size={12} /> {tc("acciones.agregar")}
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
          className={`fin-badge ${
            principal.neto === null
              ? "fin-badge-neutral"
              : principal.neto >= 0
                ? "fin-badge-seguro"
                : "fin-badge-atencion"
          }`}
        >
          <Scale size={14} />
          {t("titulo")}
        </span>
      </div>

      {principal.neto === null ? (
        <p className="prose" style={{ marginTop: 10, fontSize: 14 }}>
          {principal.falta}
        </p>
      ) : (
        <div style={{ marginTop: 6, marginBottom: 12 }}>
          <div className="fin-row-label" style={{ opacity: 0.75 }}>
            {t("neto")}
          </div>
          <div style={{ fontSize: 26, fontWeight: 600, letterSpacing: "-0.02em" }}>
            {fmt(principal.neto)}
          </div>
          {principal.desde_cuando && (
            <div className="prose" style={{ fontSize: 12, opacity: 0.6, marginTop: 2 }}>
              {t("segun", { fecha: diaConAnio(principal.desde_cuando, idioma) })}
            </div>
          )}
        </div>
      )}

      <div className="fin-rows">
        <div className="fin-row">
          <span className="fin-row-label">{t("tenes")}</span>
          <span className="fin-row-value is-ok">{fmt(principal.activos)}</span>
        </div>
        <div className="fin-row">
          <span className="fin-row-label">{t("debes")}</span>
          <span className="fin-row-value">− {fmt(principal.pasivos)}</span>
        </div>
      </div>

      {/* El detalle, a un clic: quién lo pide quiere ver de qué está hecho. */}
      {(principal.detalle_activos.length > 0 || principal.detalle_pasivos.length > 0) && (
        <>
          <button
            type="button"
            className="chip"
            style={{ marginTop: 10, cursor: "pointer" }}
            onClick={() => setVerDetalle((v) => !v)}
            aria-expanded={verDetalle}
          >
            {verDetalle ? t("ocultar") : t("ver")}
          </button>

          {verDetalle && (
            <div className="fin-rows" style={{ marginTop: 10 }}>
              {principal.detalle_activos.map((l, i) => (
                <div className="fin-row" key={`a-${i}`}>
                  <span className="fin-row-label">
                    {l.nombre}
                    {l.declarado_el && (
                      <span style={{ opacity: 0.55 }}> · {t("del", { fecha: diaConAnio(l.declarado_el, idioma) })}</span>
                    )}
                  </span>
                  <span className="fin-row-value is-ok">{fmt(l.monto)}</span>
                </div>
              ))}
              {principal.detalle_pasivos.map((l, i) => (
                <div className="fin-row" key={`p-${i}`}>
                  <span className="fin-row-label">
                    {l.nombre}
                    {l.declarado_el && (
                      <span style={{ opacity: 0.55 }}> · {t("del", { fecha: diaConAnio(l.declarado_el, idioma) })}</span>
                    )}
                  </span>
                  <span className="fin-row-value">− {fmt(l.monto)}</span>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Las otras monedas, enteras y por separado: nunca convertidas. */}
      {otras.map((p) => (
        <p className="prose" key={p.moneda} style={{ marginTop: 8, fontSize: 13 }}>
          {t("otra", { moneda: nombreDeMonedaEn(p.moneda, idioma), tenes: fmt(p.activos, p.moneda), debes: fmt(p.pasivos, p.moneda) })}
          {p.neto !== null && <> · {t("quedan", { monto: fmt(p.neto, p.moneda) })}</>}
        </p>
      ))}

      {principal.confianza.frases.length > 0 && (
        <p className="prose" style={{ marginTop: 10, fontSize: 12, opacity: 0.65 }}>
          {principal.confianza.frases.map(escribir).join("; ")}.
        </p>
      )}

      <button
        type="button"
        className="chip"
        style={{ marginTop: 12, cursor: "pointer" }}
        onClick={() => {
          setEditando(true);
          if (bienes.length === 0) setBienes([{ ...VACIO, moneda: principal.moneda }]);
        }}
      >
        {bienes.length === 0 ? t("bienes.cargar") : t("bienes.editar")}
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
