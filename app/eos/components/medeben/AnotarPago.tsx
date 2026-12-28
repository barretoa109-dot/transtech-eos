"use client";

import { useState } from "react";
import { useLocale, useTranslations } from "use-intl";

import type { MeDeben as Deuda } from "@/lib/finanzas/meDeben";
import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import { dia } from "./textos";
import { pedir } from "./useMeDeben";

type Parecido = { descripcion: string | null; fecha: string };

/**
 * Le devolvieron plata, toda o una parte. El ingreso se anota junto con el pago
 * salvo que la persona diga que no, y si ya había uno igual se pregunta antes.
 */
export default function AnotarPago({
  deuda,
  hoy,
  onHecho,
  onVolver,
}: {
  deuda: Deuda;
  hoy: string;
  onHecho: (aviso: string, movioPlata?: boolean) => void;
  onVolver: () => void;
}) {
  const t = useTranslations("medeben");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const f = useFormato();
  const { delServidor } = useErrores();
  // El mismo en cada intento: si se corta la conexión, insistir no cobra dos veces.
  const [pagoId] = useState(() => crypto.randomUUID());
  const [monto, setMonto] = useState(f.paraEditar(deuda.saldo, deuda.moneda));
  const [fecha, setFecha] = useState(hoy);
  const [anotar, setAnotar] = useState(true);
  const [parecido, setParecido] = useState<Parecido | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  const leido = f.leerDinero(monto, deuda.moneda);
  const queda = leido === null ? null : Math.round((deuda.saldo - leido) * 100) / 100;

  function falta(): string {
    if (monto.trim() && leido === null) return tc("monto.ilegible", { ejemplo: f.numero(1500000) });
    if (!leido) return t("pago.falta_monto");
    if (leido > deuda.saldo) return t("pago.de_mas", { monto: f.dinero(deuda.saldo, deuda.moneda) });
    if (!fecha || fecha > hoy) return t("fecha_futura");
    return "";
  }

  async function guardar(respuesta: { anotar_ingreso: boolean; aunque_repetido?: true }) {
    const problema = falta();
    setError(problema);
    if (problema) return;

    setOcupado(true);
    const r = await pedir("POST", `/${deuda.id}/pagos`, { monto: leido, fecha, pago_id: pagoId, ...respuesta });
    setOcupado(false);
    if (r.ok) {
      const saldo = Number(r.datos.saldo);
      const aviso = r.datos.repetido
        ? t("pago.ya_estaba")
        : saldo > 0
          ? t("pago.falta", { nombre: deuda.nombre, monto: f.dinero(saldo, deuda.moneda) })
          : t("pago.completo", { nombre: deuda.nombre });
      return onHecho(aviso, true);
    }
    if (r.codigo === "ingreso_repetido") return setParecido(r.datos.con as Parecido);
    setError(delServidor(r.error, r.codigo ? tc("errores.no_guardo") : t("pago.sin_respuesta")));
  }

  /** Con otro monto o fecha, el ingreso parecido ya no dice nada. */
  const cambiar = (poner: () => void) => {
    poner();
    setParecido(null);
    setError("");
  };

  return (
    <form
      className="ps-editar"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!parecido && !ocupado) void guardar({ anotar_ingreso: anotar });
      }}
    >
      <div className="eo-campos">
        <label>
          {t("pago.monto")}
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder={f.dinero(0, deuda.moneda)}
            value={monto}
            disabled={ocupado}
            onFocus={(e) => e.target.select()}
            onChange={(e) => cambiar(() => setMonto(e.target.value))}
          />
        </label>
        <label>
          {t("pago.fecha")}
          <input type="date" max={hoy} value={fecha} disabled={ocupado} onChange={(e) => cambiar(() => setFecha(e.target.value))} />
        </label>
      </div>
      {leido && queda !== null && queda >= 0 ? (
        <p className="eo-nota">
          {queda === 0 ? t("pago.queda_nada") : t("pago.queda", { monto: f.dinero(queda, deuda.moneda) })}
        </p>
      ) : null}

      <label className="ta-opcion">
        <input type="checkbox" checked={anotar} disabled={ocupado} onChange={(e) => cambiar(() => setAnotar(e.target.checked))} />
        <span className="eo-fila-texto">
          <b>{t("pago.ingreso")}</b>
          <small>{t("pago.ingreso_ayuda")}</small>
        </span>
      </label>

      {error ? (
        <p className="eo-nota eo-error" role="alert">
          {error}
        </p>
      ) : null}

      {parecido ? (
        <div className="ta-pregunta" role="alert">
          <b>{t("pago.es_el_mismo")}</b>
          <p className="eo-nota">
            {t("pago.ya_hay", {
              monto: f.dinero(leido ?? 0, deuda.moneda),
              fecha: dia(parecido.fecha, hoy, idioma),
              detalle: parecido.descripcion || tc("estados.sin_detalle"),
            })}
          </p>
          <div className="eo-par-botones md-par">
            <button
              type="button"
              className="eo-boton segundo"
              disabled={ocupado}
              onClick={() => void guardar({ anotar_ingreso: true, aunque_repetido: true })}
            >
              {t("pago.es_otro")}
            </button>
            <button type="button" className="eo-boton" disabled={ocupado} onClick={() => void guardar({ anotar_ingreso: false })}>
              {t("pago.es_este")}
            </button>
          </div>
        </div>
      ) : (
        <div className="eo-par-botones md-par">
          <button type="button" className="eo-boton segundo" disabled={ocupado} onClick={onVolver}>
            {tc("acciones.volver")}
          </button>
          <button type="submit" className="eo-boton" disabled={ocupado}>
            {ocupado ? tc("acciones.guardando") : t("pago.guardar")}
          </button>
        </div>
      )}
    </form>
  );
}
