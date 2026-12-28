"use client";

import { useState } from "react";
import { useTranslations } from "use-intl";

import type { MeDeben as Deuda } from "@/lib/finanzas/meDeben";
import { MONEDAS, nombreDeMonedaEn } from "@/lib/finanzas/monedas";
import { useFormato, useRegional } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import { pedir } from "./useMeDeben";

/** Anotar a quién se le prestó, o corregirlo. */
export default function EditarDeuda({
  deuda,
  hoy,
  onHecho,
  onVolver,
  onSinRespuesta,
}: {
  /** `null` = una nueva. */
  deuda: Deuda | null;
  hoy: string;
  onHecho: (aviso: string) => void;
  onVolver?: () => void;
  onSinRespuesta?: () => void;
}) {
  const t = useTranslations("medeben");
  const tc = useTranslations("common");
  const { idioma } = useRegional();
  const f = useFormato();
  const { delServidor } = useErrores();
  const [nombre, setNombre] = useState(deuda?.nombre ?? "");
  const [moneda, setMoneda] = useState(deuda?.moneda ?? "PYG");
  const [monto, setMonto] = useState(deuda ? f.paraEditar(deuda.monto, deuda.moneda) : "");
  const [telefono, setTelefono] = useState(deuda?.telefono ?? "");
  const [fecha, setFecha] = useState(deuda?.fecha ?? hoy);
  const [vence, setVence] = useState(deuda?.vence_el ?? "");
  const [nota, setNota] = useState(deuda?.nota ?? "");
  const [borrando, setBorrando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState("");

  const leido = f.leerDinero(monto, moneda);
  const yaPago = (deuda?.cobrado ?? 0) > 0;

  function falta(): string {
    if (!nombre.trim()) return t("editar.falta_nombre");
    if (monto.trim() && leido === null) return tc("monto.ilegible", { ejemplo: f.numero(1500000) });
    if (!leido) return t("editar.falta_monto");
    if (deuda && leido < deuda.cobrado) return t("editar.ya_devolvio", { monto: f.dinero(deuda.cobrado, deuda.moneda) });
    if (!fecha || fecha > hoy) return t("fecha_futura");
    if (vence && vence < fecha) return t("editar.vence_antes");
    return "";
  }

  async function guardar() {
    const problema = falta();
    setError(problema);
    if (problema) return;

    setOcupado(true);
    const cuerpo = { nombre, monto: leido, moneda, telefono, fecha, vence_el: vence || null, nota };
    const r = await (deuda ? pedir("PATCH", `/${deuda.id}`, cuerpo) : pedir("POST", "", cuerpo));
    setOcupado(false);
    if (r.ok) return onHecho(t(deuda ? "editar.corregido" : "editar.anotado"));
    if (!r.codigo && !deuda) {
      onSinRespuesta?.();
      return setError(t("editar.sin_respuesta"));
    }
    setError(delServidor(r.error, tc("errores.no_guardo")));
  }

  async function borrar() {
    if (!deuda) return;
    setOcupado(true);
    setError("");
    const r = await pedir("DELETE", `/${deuda.id}`);
    setOcupado(false);
    // Si ya no está, es lo que se quería: puede venir de un intento que se cortó.
    if (r.ok || r.codigo === "no_existe") return onHecho(t("editar.borrado"));
    setError(delServidor(r.error, t("editar.no_borro")));
  }

  return (
    <form
      className="ps-editar"
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        void guardar();
      }}
    >
      <div className="eo-campos">
        <label>
          {t("editar.nombre")}
          <input
            type="text"
            maxLength={80}
            autoComplete="off"
            placeholder={t("editar.nombre_ejemplo")}
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
        </label>
        <label>
          {t("editar.monto")}
          <input
            type="text"
            inputMode="decimal"
            autoComplete="off"
            placeholder={f.dinero(0, moneda)}
            value={monto}
            onChange={(e) => setMonto(e.target.value)}
          />
        </label>
        <label>
          {t("editar.moneda")}
          {/* Con algo ya devuelto, otra moneda cambiaría lo que valió ese pago. */}
          <select value={moneda} disabled={yaPago} onChange={(e) => setMoneda(e.target.value)}>
            {Object.keys(MONEDAS).map((m) => (
              <option key={m} value={m}>
                {nombreDeMonedaEn(m, idioma)}
              </option>
            ))}
          </select>
        </label>
        <label>
          {t("editar.fecha")}
          <input type="date" max={hoy} value={fecha} onChange={(e) => setFecha(e.target.value)} />
        </label>
      </div>
      {leido ? <p className="eo-nota">{tc("monto.entendido", { monto: f.dinero(leido, moneda) })}</p> : null}

      <h3 className="md-opcional">{t("editar.opcional")}</h3>
      <div className="eo-campos">
        <label>
          {t("editar.vence")}
          <input type="date" min={fecha} value={vence} onChange={(e) => setVence(e.target.value)} />
        </label>
        <label>
          {t("editar.telefono")}
          <input
            type="tel"
            maxLength={30}
            autoComplete="off"
            placeholder="0981 123 456"
            value={telefono}
            onChange={(e) => setTelefono(e.target.value)}
          />
        </label>
        <label>
          {t("editar.nota")}
          <input
            className="md-nota"
            type="text"
            maxLength={300}
            autoComplete="off"
            placeholder={t("editar.nota_ejemplo")}
            value={nota}
            onChange={(e) => setNota(e.target.value)}
          />
        </label>
      </div>

      {error ? (
        <p className="eo-nota eo-error" role="alert">
          {error}
        </p>
      ) : null}

      {borrando && deuda ? (
        <div className="ta-pregunta">
          <p className="eo-nota">{t("editar.borrar_ayuda", { nombre: deuda.nombre })}</p>
          <div className="eo-par-botones">
            <button type="button" className="eo-boton segundo" disabled={ocupado} onClick={() => setBorrando(false)}>
              {tc("acciones.cancelar")}
            </button>
            <button type="button" className="eo-boton segundo md-peligro" disabled={ocupado} onClick={() => void borrar()}>
              {t("editar.si_borrar")}
            </button>
          </div>
        </div>
      ) : (
        <>
          <div className="eo-par-botones md-par">
            {onVolver ? (
              <button type="button" className="eo-boton segundo" disabled={ocupado} onClick={onVolver}>
                {tc("acciones.volver")}
              </button>
            ) : null}
            <button type="submit" className="eo-boton" disabled={ocupado}>
              {tc(ocupado ? "acciones.guardando" : "acciones.guardar")}
            </button>
          </div>
          {deuda ? (
            <button type="button" className="ps-quitar" disabled={ocupado} onClick={() => setBorrando(true)}>
              {t("editar.borrar")}
            </button>
          ) : null}
        </>
      )}
    </form>
  );
}
