"use client";

import { useState } from "react";
import { useTranslations } from "use-intl";

import type { Espacio } from "../espacios";
import { useFormato } from "../regional/ProveedorRegional";
import type { CambioPartida, FilaComparada, Partida } from "./usePresupuesto";

/** Las claves de `common.categorias` que tiene sentido presupuestar en cada espacio. */
const SUGERIDAS = {
  personal: ["mercado", "vivienda", "servicios", "transporte", "comida", "salud", "educacion", "suscripciones", "deudas", "impuestos"],
  negocio: ["compras", "vivienda", "servicios", "transporte", "deudas", "impuestos", "suscripciones"],
} as const;

const AVISOS = [70, 80, 90];

const igual = (a: string, b: string) => a.trim().localeCompare(b.trim(), undefined, { sensitivity: "base" }) === 0;

/** Una categoría del presupuesto: cuánto por mes y cuándo avisar. */
export default function EditarPartida({
  partida,
  moneda,
  espacio,
  usadas,
  ocupado,
  falla,
  onGuardar,
  onQuitar,
}: {
  /** `null` = una nueva. */
  partida: (Partida & FilaComparada & { conDetalle: boolean }) | null;
  moneda: string;
  espacio: Espacio;
  usadas: Partida[];
  ocupado: boolean;
  /** Por qué no se guardó, ya escrito para la persona. */
  falla: string | null;
  onGuardar: (cambio: CambioPartida) => void;
  onQuitar?: () => void;
}) {
  const t = useTranslations("budgets");
  const tc = useTranslations("common");
  const f = useFormato();
  const [clase, setClase] = useState<Partida["clase"]>(partida?.clase ?? "gasto");
  const [nombre, setNombre] = useState(partida?.nombre ?? "");
  const [monto, setMonto] = useState(partida ? f.paraEditar(partida.previsto, moneda) : "");
  const [avisoPct, setAvisoPct] = useState(partida?.aviso_pct ?? 80);
  const [error, setError] = useState<string | null>(null);

  const leido = f.leerDinero(monto, moneda);
  const ingreso = clase === "ingreso";
  const sugeridas = SUGERIDAS[espacio].filter(
    (clave) => !usadas.some((u) => u.categoria === clave || igual(u.nombre, tc(`categorias.${clave}`))),
  );

  function guardar() {
    const limpio = nombre.trim();
    if (!limpio) return setError(t("editar.falta_nombre"));
    if (usadas.some((u) => u.id !== partida?.id && u.clase === clase && igual(u.nombre, limpio))) {
      return setError(t("editar.repetida"));
    }
    if (leido === null) {
      return setError(monto.trim() ? tc("monto.ilegible", { ejemplo: f.numero(1500000) }) : t("editar.falta_monto"));
    }
    if (leido <= 0) return setError(t("editar.falta_monto"));
    setError(null);
    onGuardar({
      clase,
      nombre: limpio,
      // Si la escribió igual que una sugerida, es esa: así EOS le suma sus gastos solo.
      categoria: partida?.categoria ?? (ingreso ? null : (SUGERIDAS[espacio].find((c) => igual(tc(`categorias.${c}`), limpio)) ?? null)),
      costo_unitario: leido,
      aviso_pct: avisoPct,
    });
  }

  return (
    <form
      className="ps-editar"
      onSubmit={(e) => {
        e.preventDefault();
        guardar();
      }}
    >
      {partida ? (
        <p className="eo-nota">
          {t(ingreso ? "editar.entrado" : "editar.gastado", { monto: f.dinero(partida.real, moneda) })}{" "}
          {partida.conDetalle ? t("editar.con_detalle") : partida.origen === "propuesto" ? t("editar.propuesto") : null}
        </p>
      ) : (
        <>
          <div className="chip-row" role="group">
            {(["gasto", "ingreso"] as const).map((c) => (
              <button
                key={c}
                type="button"
                className={`chip${clase === c ? " active" : ""}`}
                aria-pressed={clase === c}
                onClick={() => setClase(c)}
              >
                {t(c === "gasto" ? "grupos.gastos" : "grupos.ingresos")}
              </button>
            ))}
          </div>
          {!ingreso && sugeridas.length > 0 ? (
            <>
              <p className="eo-nota">{t("editar.sugeridas")}</p>
              <div className="chip-row" role="group" aria-label={t("editar.sugeridas")}>
                {sugeridas.map((clave) => {
                  const suNombre = tc(`categorias.${clave}`);
                  return (
                    <button
                      key={clave}
                      type="button"
                      className={`chip${igual(nombre, suNombre) ? " active" : ""}`}
                      aria-pressed={igual(nombre, suNombre)}
                      onClick={() => setNombre(suNombre)}
                    >
                      {suNombre}
                    </button>
                  );
                })}
              </div>
            </>
          ) : null}
        </>
      )}

      <div className="eo-campos">
        {partida ? null : (
          <label>
            {t("editar.nombre")}
            <input
              type="text"
              maxLength={60}
              autoComplete="off"
              placeholder={t("editar.nombre_ejemplo")}
              value={nombre}
              onChange={(e) => setNombre(e.target.value)}
            />
          </label>
        )}
        {partida?.conDetalle ? null : (
          <label>
            {t(ingreso ? "editar.espera" : "editar.tope")}
            <input
              type="text"
              inputMode="decimal"
              autoComplete="off"
              placeholder={f.dinero(0, moneda)}
              value={monto}
              onChange={(e) => setMonto(e.target.value)}
            />
          </label>
        )}
        {ingreso ? null : (
          <label>
            {t("editar.avisar")}
            <select value={avisoPct} onChange={(e) => setAvisoPct(Number(e.target.value))}>
              {[...new Set([...AVISOS, avisoPct])].sort((a, b) => a - b).map((n) => (
                <option key={n} value={n}>
                  {f.porcentaje(n, 0)}
                </option>
              ))}
            </select>
          </label>
        )}
      </div>

      {leido && !partida?.conDetalle ? (
        <p className="eo-nota">{tc("monto.entendido", { monto: f.dinero(leido, moneda) })}</p>
      ) : null}
      {error || falla ? (
        <p className="eo-nota eo-error" role="alert">
          {error ?? falla}
        </p>
      ) : null}

      <div className="eo-par-botones">
        <button type="submit" className="eo-boton" disabled={ocupado}>
          {tc(ocupado ? "acciones.guardando" : "acciones.guardar")}
        </button>
      </div>
      {onQuitar ? (
        <button type="button" className="ps-quitar" disabled={ocupado} onClick={onQuitar}>
          {t("editar.quitar")}
        </button>
      ) : null}
    </form>
  );
}
