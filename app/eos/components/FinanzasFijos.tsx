"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Plus, Repeat, X } from "lucide-react";
import { useTranslations } from "use-intl";

import { simboloDe } from "@/lib/finanzas/monedas";
import { leerCasilla } from "@/lib/regional/formato";

import { useFormato } from "./regional/ProveedorRegional";
import TextosDeSeccion from "./regional/TextosDeSeccion";
import { useErrores } from "./regional/useErrores";

type Fijo = {
  tipo: "ingreso" | "gasto";
  descripcion: string;
  monto: string;
  dia_del_mes: string;
};

const VACIO: Fijo = { tipo: "gasto", descripcion: "", monto: "", dia_del_mes: "" };

/**
 * Declaración única de ingresos y gastos fijos.
 *
 * Existe porque el detector de recurrencia necesita ver un movimiento dos
 * veces, y para el alquiler eso son dos meses en los que el panel no sirve.
 *
 * El texto insiste en que es UNA vez y en que después la realidad lo corrige
 * sola, porque de otro modo se leería como "cargá todos tus gastos" — que es
 * exactamente lo que EOS promete no pedir.
 */
type Props = {
  moneda: string;
  confirmados: number;
  onGuardado: () => void;
  /*
   * De quién son estos fijos. Desde la v136 la tabla guarda los dos y el
   * mismo componente sirve a las dos pantallas: el alquiler de la casa en
   * Personal y el sueldo de un empleado en Negocio.
   *
   * Los mismos controles, otro vocabulario (`declarar.negocio` y
   * `declarar.personal`). "Colegio" en la pantalla del negocio hace dudar de
   * si uno está donde cree que está, y esa duda es exactamente la que la
   * separación por ámbito vino a sacar.
   */
  ambito?: "negocio" | "personal";
};

export default function FinanzasFijos(props: Props) {
  return (
    <TextosDeSeccion archivo="finanzas">
      <Declaracion {...props} />
    </TextosDeSeccion>
  );
}

function Declaracion({
  moneda,
  confirmados,
  onGuardado,
  ambito = "personal",
}: Props) {
  const t = useTranslations("finanzas.declarar");
  const tc = useTranslations("common");
  const tcu = useTranslations("finanzas.cuentas");
  const formato = useFormato();
  const { deGuardado } = useErrores();
  const [fijos, setFijos] = useState<Fijo[] | null>(null);
  const [editando, setEditando] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  const cargar = useCallback(() => {
    return fetch(`/api/finanzas/fijos?ambito=${ambito}`, { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("fallo"))))
      .then((payload) => {
        const lista: Fijo[] = (payload.fijos ?? []).map(
          (f: { tipo: string; descripcion: string; monto: number; dia_del_mes: number }) => ({
            tipo: f.tipo === "ingreso" ? "ingreso" : "gasto",
            descripcion: f.descripcion,
            monto: formato.paraEditar(f.monto, moneda),
            dia_del_mes: String(f.dia_del_mes),
          }),
        );
        setFijos(lista);
      })
      .catch(() => setFijos([]));
  }, [ambito, moneda, formato]);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (fijos === null) return null;

  const simbolo = simboloDe(moneda);

  async function guardar() {
    setGuardando(true);
    setError("");

    try {
      const res = await fetch("/api/finanzas/fijos", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ambito,
          fijos: (fijos ?? []).map((f) => ({
            tipo: f.tipo,
            descripcion: f.descripcion,
            monto: leerCasilla(formato, f.monto, moneda),
            dia_del_mes: Number(f.dia_del_mes),
          })),
        }),
      });

      if (!res.ok) throw new Error("fallo");

      setEditando(false);
      await cargar();
      onGuardado();
    } catch (e) {
      setError(deGuardado(e));
    } finally {
      setGuardando(false);
    }
  }

  const actualizar = (i: number, campo: keyof Fijo, valor: string) =>
    setFijos((prev) => (prev ?? []).map((f, j) => (j === i ? { ...f, [campo]: valor } : f)));

  /* ---------- vista compacta ---------- */
  if (!editando) {
    return (
      <div className="card fin-card">
        <div className="fin-head">
          <span className="fin-badge fin-badge-neutral">
            <Repeat size={14} />
            {t(`${ambito}.titulo`)}
          </span>
        </div>

        {fijos.length === 0 ? (
          <p className="prose" style={{ marginTop: 10 }}>
            {t(`${ambito}.vacio`)}
          </p>
        ) : (
          <>
            <div className="fin-rows" style={{ marginTop: 4 }}>
              {fijos.map((f, i) => (
                <div className="fin-row" key={`${f.descripcion}-${i}`}>
                  <span className="fin-row-label">
                    {f.descripcion} · {t("dia", { dia: f.dia_del_mes })}
                  </span>
                  <span className={`fin-row-value ${f.tipo === "ingreso" ? "is-ok" : ""}`}>
                    {f.tipo === "ingreso" ? "+" : "−"} {formato.dinero(formato.leerDinero(f.monto, moneda) ?? 0, moneda)}
                  </span>
                </div>
              ))}
            </div>
            {confirmados > 0 && (
              <p className="prose" style={{ marginTop: 10, fontSize: 13, opacity: 0.75 }}>
                <Check size={12} style={{ display: "inline", marginRight: 4, verticalAlign: -1 }} />
                {t("confirmados", { cantidad: confirmados })}
              </p>
            )}
          </>
        )}

        <button
          type="button"
          className="chip"
          style={{ marginTop: 12, cursor: "pointer" }}
          onClick={() => {
            setEditando(true);
            if (fijos.length === 0) setFijos([{ ...VACIO }]);
          }}
        >
          {fijos.length === 0 ? tcu("decirle") : tc("acciones.editar")}
        </button>
      </div>
    );
  }

  /* ---------- editor ---------- */
  return (
    <div className="card fin-card">
      <div className="fin-head">
        <span className="fin-badge fin-badge-neutral">
          <Repeat size={14} />
          {t(`${ambito}.titulo`)}
        </span>
      </div>

      <p className="prose" style={{ marginTop: 10, fontSize: 13, opacity: 0.8 }}>
        {t(`${ambito}.ayuda`)}
      </p>

      <div style={{ display: "grid", gap: 8, marginTop: 12 }}>
        {fijos.map((f, i) => (
          <div key={i} style={{ display: "flex", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
            <select
              value={f.tipo}
              onChange={(e) => actualizar(i, "tipo", e.target.value)}
              style={campo(80)}
            >
              <option value="gasto">{tc("movimiento.gasto")}</option>
              <option value="ingreso">{tc("movimiento.ingreso")}</option>
            </select>
            <input
              type="text"
              value={f.descripcion}
              onChange={(e) => actualizar(i, "descripcion", e.target.value)}
              placeholder={t(`${ambito}.ejemplo`)}
              style={{ ...campo(0), flex: 2, minWidth: 110 }}
            />
            <input
              type="text"
              inputMode="numeric"
              value={f.monto}
              onChange={(e) => actualizar(i, "monto", e.target.value)}
              placeholder={simbolo}
              style={{ ...campo(0), flex: 1, minWidth: 90 }}
            />
            <input
              type="text"
              inputMode="numeric"
              value={f.dia_del_mes}
              onChange={(e) => actualizar(i, "dia_del_mes", e.target.value)}
              placeholder={t("dia_corto")}
              style={campo(58)}
            />
            <button
              type="button"
              onClick={() => setFijos((prev) => (prev ?? []).filter((_, j) => j !== i))}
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
        onClick={() => setFijos((prev) => [...(prev ?? []), { ...VACIO }])}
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

function campo(ancho: number) {
  return {
    padding: "9px 10px",
    borderRadius: 8,
    border: "1px solid var(--border, #e2e8f0)",
    fontSize: 16,
    ...(ancho ? { width: ancho } : {}),
  } as const;
}
