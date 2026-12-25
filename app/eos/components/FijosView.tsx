"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Plus, Repeat, X } from "lucide-react";

import { useLocale, useTranslations } from "use-intl";

import { diaMesCorto } from "@/lib/eos/fecha-corta";
import { nombreDelMes } from "@/lib/finanzas/formato";
import type { EstadoFijo } from "@/lib/finanzas/estado-fijo";
import Confirmar from "./negocio/Confirmar";
import { useEtiquetaEspacio } from "./EspacioContext";
import { useFormato } from "./regional/ProveedorRegional";
import TextosDeSeccion from "./regional/TextosDeSeccion";
import { useErrores } from "./regional/useErrores";

/**
 * Fijos y recurrentes (05/10/2026), para Personal y para el negocio.
 *
 * Antes vivían en el engranaje de Ajustes de Personal, y los del negocio no
 * tenían pantalla: el chat los guardaba y entraban en la rentabilidad, pero
 * nadie los podía ver ni corregir. Ahora son una entrada del menú en los dos
 * espacios, cada uno con los suyos (`ambito`).
 *
 * La pantalla separa tres cosas que antes eran una sola línea:
 *   - el CONCEPTO: lo que se espera (internet, día 10, ₲ 230.000);
 *   - el VENCIMIENTO de este mes, que existe aunque nadie haya hecho nada;
 *   - el PAGO registrado, que recién ahí cuenta como plata que salió o entró.
 *
 * Registrar el pago crea un movimiento atado al fijo y al mes (v232). Si el
 * monto de ese mes fue otro —la luz nunca viene igual—, se corrige antes de
 * confirmar.
 */

type Ambito = "personal" | "negocio";

type Fijo = {
  id: string;
  tipo: "ingreso" | "gasto";
  descripcion: string;
  monto: number;
  moneda: string | null;
  dia_del_mes: number;
  estado?: EstadoFijo;
};

type Borrador = { id: string | null; tipo: "ingreso" | "gasto"; descripcion: string; monto: string; dia_del_mes: string };

const VACIO: Borrador = { id: null, tipo: "gasto", descripcion: "", monto: "", dia_del_mes: "" };

/** "hoy", "en 3 días" o "hace 3 días". */
function useCuando() {
  const t = useTranslations("common.fecha");
  return (dias: number) => (dias < 0 ? t("hace", { dias: -dias }) : t("dentro_de", { dias }));
}

export default function FijosView({ ambito }: { ambito: Ambito }) {
  return (
    <TextosDeSeccion archivo="finanzas">
      <Fijos ambito={ambito} />
    </TextosDeSeccion>
  );
}

function Fijos({ ambito }: { ambito: Ambito }) {
  const t = useTranslations("finanzas.fijos");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const cuando = useCuando();
  const formato = useFormato();
  const { dinero } = formato;
  const { delServidor } = useErrores();
  const etiquetaEspacio = useEtiquetaEspacio();
  const [fijos, setFijos] = useState<Fijo[]>([]);
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState("");
  const [editando, setEditando] = useState(false);
  const [borradores, setBorradores] = useState<Borrador[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [errorEdicion, setErrorEdicion] = useState("");
  /** El fijo cuyo pago se está registrando, con el monto que se va a anotar. */
  const [pagando, setPagando] = useState<{ id: string; monto: string } | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState("");

  const personal = ambito === "personal";

  const cargar = useCallback(async () => {
    try {
      const r = await fetch(`/api/finanzas/fijos?ambito=${ambito}`, { cache: "no-store" });
      const datos = await r.json().catch(() => null);
      if (!r.ok) throw new Error(delServidor(datos?.error, t("no_cargo")));
      setFijos((datos?.fijos ?? []) as Fijo[]);
      setError("");
    } catch (e) {
      setError(e instanceof Error ? e.message : t("no_cargo"));
    } finally {
      setCargando(false);
    }
  }, [ambito, delServidor, t]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void cargar(), 0);
    return () => window.clearTimeout(timeout);
  }, [cargar]);

  useEffect(() => {
    if (!aviso) return;
    const reloj = window.setTimeout(() => setAviso(""), 4000);
    return () => window.clearTimeout(reloj);
  }, [aviso]);

  function empezarEdicion() {
    setBorradores(
      fijos.length > 0
        ? fijos.map((f) => ({
            id: f.id,
            tipo: f.tipo,
            descripcion: f.descripcion,
            monto: formato.paraEditar(f.monto, f.moneda ?? "PYG"),
            dia_del_mes: String(f.dia_del_mes),
          }))
        : [{ ...VACIO }],
    );
    setErrorEdicion("");
    setEditando(true);
  }

  async function guardarEdicion() {
    const lista = [];
    for (const b of borradores) {
      if (!b.descripcion.trim() && !b.monto.trim()) continue;
      const monto = formato.leerDinero(b.monto, moneda);
      const dia = Number(b.dia_del_mes);
      if (b.descripcion.trim().length < 2 || !monto || monto <= 0 || !Number.isInteger(dia) || dia < 1 || dia > 31) {
        setErrorEdicion(t("faltan_datos"));
        return;
      }
      lista.push({ id: b.id, tipo: b.tipo, descripcion: b.descripcion.trim(), monto, dia_del_mes: dia });
    }

    setGuardando(true);
    setErrorEdicion("");
    try {
      const r = await fetch("/api/finanzas/fijos", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ ambito, fijos: lista }),
      });
      const datos = await r.json().catch(() => null);
      if (!r.ok) throw new Error(delServidor(datos?.error, t("no_guardo")));
      setEditando(false);
      setAviso(t("guardados"));
      await cargar();
    } catch (e) {
      setErrorEdicion(e instanceof Error ? e.message : t("no_guardo"));
    } finally {
      setGuardando(false);
    }
  }

  async function registrarPago(fijo: Fijo, montoTexto: string) {
    const monto = formato.leerDinero(montoTexto, fijo.moneda ?? moneda);
    if (!monto || monto <= 0) {
      setAviso(t("pago.falta_monto"));
      return;
    }
    setOcupado(fijo.id);
    try {
      const r = await fetch(`/api/finanzas/fijos/${fijo.id}/pago?ambito=${ambito}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ monto, periodo: fijo.estado?.periodo }),
      });
      const datos = await r.json().catch(() => null);
      if (!r.ok) throw new Error(delServidor(datos?.error, t("pago.no_registro")));
      setPagando(null);
      setAviso(
        fijo.tipo === "ingreso"
          ? t("pago.cobrado", { nombre: fijo.descripcion })
          : t(personal ? "pago.pagado_personal" : "pago.pagado_negocio", { nombre: fijo.descripcion }),
      );
      await cargar();
    } catch (e) {
      setAviso(e instanceof Error ? e.message : t("pago.no_registro"));
    } finally {
      setOcupado(null);
    }
  }

  async function deshacerPago(fijo: Fijo) {
    if (!fijo.estado?.pago) return;
    setOcupado(fijo.id);
    try {
      const r = await fetch(`/api/finanzas/fijos/${fijo.id}/pago?ambito=${ambito}&periodo=${fijo.estado.pago.periodo}`, {
        method: "DELETE",
      });
      const datos = await r.json().catch(() => null);
      if (!r.ok) throw new Error(delServidor(datos?.error, t("pago.no_deshizo")));
      setAviso(t("pago.deshecho"));
      await cargar();
    } catch (e) {
      setAviso(e instanceof Error ? e.message : t("pago.no_deshizo"));
    } finally {
      setOcupado(null);
    }
  }

  const ingresos = fijos.filter((f) => f.tipo === "ingreso");
  const gastos = fijos.filter((f) => f.tipo === "gasto");
  const moneda = fijos[0]?.moneda ?? "PYG";
  const total = (lista: Fijo[]) => lista.reduce((a, f) => a + f.monto, 0);
  const hecho = (lista: Fijo[]) =>
    lista.reduce((a, f) => a + (f.estado?.pago ? f.estado.pago.monto : 0), 0);
  const nombreMes = fijos[0]?.estado ? nombreDelMes(fijos[0].estado.periodo, false, idioma) : "";

  function fila(f: Fijo) {
    const e = f.estado;
    const { tipo } = f;
    let vencimiento = null;

    if (e) {
      if (e.pago) {
        vencimiento = (
          <>
            <span className="neg-pill is-ok">
              <Check size={12} /> {t("fila.registrado", { tipo, fecha: diaMesCorto(e.pago.fecha, idioma) })}
            </span>
            <small>{dinero(e.pago.monto, f.moneda ?? moneda)}</small>
          </>
        );
      } else if (e.estado === "vencido") {
        vencimiento = (
          <>
            <span className="neg-pill is-mal">
              {t("fila.vencio", { fecha: diaMesCorto(e.vence_el, idioma), cuando: cuando(e.dias) })}
            </span>
            <small>{t("fila.sin_registro", { tipo })}</small>
          </>
        );
      } else if (e.estado === "pendiente") {
        vencimiento = (
          <>
            <span className="neg-pill is-av">
              {t("fila.vence", { tipo, fecha: diaMesCorto(e.vence_el, idioma), cuando: cuando(e.dias) })}
            </span>
            <small>{t("fila.todavia_no", { tipo })}</small>
          </>
        );
      } else {
        vencimiento = (
          <>
            <span className="neg-pill is-neutro">
              {t("fila.proximo", { fecha: diaMesCorto(e.vence_el, idioma), cuando: cuando(e.dias) })}
            </span>
            <small>{t("fila.no_corresponde")}</small>
          </>
        );
      }
    }

    return (
      <div className="fijo-fila" key={f.id}>
        <div className="fijo-concepto">
          <span className="fijo-ic" aria-hidden="true">
            <Repeat size={15} />
          </span>
          <span>
            <b>{f.descripcion}</b>
            <small>
              {t("fila.que_es", { tipo })} · {t("fila.cada_mes", { dia: String(f.dia_del_mes) })}
            </small>
          </span>
        </div>
        <div className="fijo-monto">
          <small>{t("fila.esperado")}</small>
          <span className={f.tipo === "ingreso" ? "is-ingreso" : ""}>{dinero(f.monto, f.moneda ?? moneda)}</span>
        </div>
        <div className="fijo-vence">{vencimiento}</div>
        {e && (
          <div className="fijo-historial" aria-label={t("fila.tres_meses")}>
            {e.historial.map((h) => (
              <span key={h.periodo} title={h.marca === "sin_registro" ? t("fila.sin_atado") : undefined}>
                <i className={`fijo-punto is-${h.marca}`} />
                {nombreDelMes(h.periodo, false, idioma)}
              </span>
            ))}
          </div>
        )}
        <div className="fijo-accion">
          {e?.pago ? (
            <Confirmar
              etiqueta={tc("acciones.deshacer")}
              consecuencia={t("pago.deshacer", { tipo, nombre: f.descripcion })}
              confirmar={t("pago.si_sacar", { tipo })}
              ocupado={ocupado === f.id}
              onConfirmar={() => void deshacerPago(f)}
            />
          ) : pagando?.id === f.id ? null : (
            <button
              type="button"
              className="btn-sec"
              disabled={ocupado !== null}
              onClick={() => setPagando({ id: f.id, monto: formato.paraEditar(f.monto, f.moneda ?? moneda) })}
            >
              {t("pago.registrar", { tipo })}
            </button>
          )}
        </div>

        {pagando?.id === f.id && (
          <div className="fijo-pagar">
            <label>
              <span>{t("pago.monto", { tipo })}</span>
              <input
                className="neg-input"
                inputMode="decimal"
                autoFocus
                value={pagando.monto}
                onChange={(ev) => setPagando({ id: f.id, monto: ev.target.value })}
                onKeyDown={(ev) => {
                  if (ev.key === "Enter") void registrarPago(f, pagando.monto);
                  if (ev.key === "Escape") setPagando(null);
                }}
              />
            </label>
            <button
              type="button"
              className="btn-pri"
              disabled={ocupado === f.id}
              onClick={() => void registrarPago(f, pagando.monto)}
            >
              {ocupado === f.id ? t("pago.registrando") : t("pago.registrar_hoy", { tipo })}
            </button>
            <button type="button" className="chip" onClick={() => setPagando(null)}>
              {tc("acciones.cancelar")}
            </button>
          </div>
        )}
      </div>
    );
  }

  function tabla(titulo: string, lista: Fijo[]) {
    if (lista.length === 0) return null;
    return (
      <div className="card fijos-card">
        <div className="card-title">{titulo}</div>
        <div className="fijo-cab" aria-hidden="true">
          <span>{t("tabla.concepto")}</span>
          <span>{t("tabla.monto")}</span>
          <span>{t("tabla.este_mes")}</span>
          <span>{t("tabla.ultimos")}</span>
          <span />
        </div>
        {lista.map(fila)}
      </div>
    );
  }

  return (
    <div className="view" id={`view-fijos-${ambito}`}>
      <div className="page page-in">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div className="page-header">
            <div className="page-eyebrow">{etiquetaEspacio}</div>
            <div className="page-title">{t("titulo")}</div>
            <div className="page-sub">
              {personal
                ? t("sub_personal")
                : t("sub_negocio")}
            </div>
          </div>
          {!editando && !cargando && !error && (
            <button type="button" className="btn-pri" style={{ flexShrink: 0 }} onClick={empezarEdicion}>
              {fijos.length === 0 ? (
                <>
                  <Plus size={14} /> {t("nuevo")}
                </>
              ) : (
                t("editar")
              )}
            </button>
          )}
        </div>

        <div className="fijos-leyenda">
          <div>
            <span className="fijo-ic" aria-hidden="true">
              <Repeat size={15} />
            </span>
            <span>
              <b>{t("leyenda.concepto")}</b>
              <small>{t("leyenda.concepto_sub")}</small>
            </span>
          </div>
          <div>
            <span className="neg-pill is-av">{t("leyenda.vence")}</span>
            <span>
              <b>{t("leyenda.vencimiento")}</b>
              <small>{t("leyenda.vencimiento_sub")}</small>
            </span>
          </div>
          <div>
            <span className="neg-pill is-ok">
              <Check size={12} />
            </span>
            <span>
              <b>{t("leyenda.pago")}</b>
              <small>{t("leyenda.pago_sub")}</small>
            </span>
          </div>
        </div>

        {aviso && (
          <p className="neg-inline-success fijos-aviso" role="status">
            {aviso}
          </p>
        )}

        {cargando ? (
          <p className="empty-note">{t("cargando")}</p>
        ) : error ? (
          <div className="card">
            <p className="neg-error" role="alert">
              {error}
            </p>
            <button type="button" className="chip" onClick={() => void cargar()}>
              {tc("acciones.otro_intento")}
            </button>
          </div>
        ) : editando ? (
          <div className="card">
            <div className="card-title">{fijos.length === 0 ? t("nuevo") : t("editar")}</div>
            <div className="card-sub">
              {t(personal ? "editor.sub_personal" : "editor.sub_negocio")}
            </div>

            <div className="fijos-editor">
              {borradores.map((b, i) => (
                <div className="fijos-editor-fila" key={b.id ?? `nuevo-${i}`}>
                  <select
                    className="neg-input"
                    aria-label={t("editor.tipo")}
                    value={b.tipo}
                    onChange={(e) =>
                      setBorradores((l) => l.map((x, j) => (j === i ? { ...x, tipo: e.target.value as Borrador["tipo"] } : x)))
                    }
                  >
                    <option value="gasto">{tc("movimiento.gasto")}</option>
                    <option value="ingreso">{tc("movimiento.ingreso")}</option>
                  </select>
                  <input
                    className="neg-input"
                    aria-label={t("editor.nombre")}
                    placeholder={t(personal ? "editor.ejemplo_personal" : "editor.ejemplo_negocio")}
                    value={b.descripcion}
                    maxLength={120}
                    onChange={(e) =>
                      setBorradores((l) => l.map((x, j) => (j === i ? { ...x, descripcion: e.target.value } : x)))
                    }
                  />
                  <input
                    className="neg-input"
                    aria-label={t("editor.monto")}
                    placeholder={t("tabla.monto")}
                    inputMode="decimal"
                    value={b.monto}
                    onChange={(e) => setBorradores((l) => l.map((x, j) => (j === i ? { ...x, monto: e.target.value } : x)))}
                  />
                  <input
                    className="neg-input"
                    aria-label={t("editor.dia")}
                    placeholder={t("editor.dia_corto")}
                    inputMode="numeric"
                    value={b.dia_del_mes}
                    onChange={(e) =>
                      setBorradores((l) =>
                        l.map((x, j) => (j === i ? { ...x, dia_del_mes: e.target.value.replace(/\D/g, "").slice(0, 2) } : x)),
                      )
                    }
                  />
                  <button
                    type="button"
                    className="mas-btn"
                    aria-label={t("editor.quitar", { nombre: b.descripcion || t("editor.este") })}
                    onClick={() => setBorradores((l) => l.filter((_, j) => j !== i))}
                  >
                    <X size={15} />
                  </button>
                </div>
              ))}
            </div>

            <button
              type="button"
              className="chip"
              style={{ marginTop: 10 }}
              onClick={() => setBorradores((l) => [...l, { ...VACIO }])}
            >
              <Plus size={12} /> {t("editor.otro")}
            </button>

            {errorEdicion && (
              <p className="neg-error" role="alert">
                {errorEdicion}
              </p>
            )}

            <div className="chip-row" style={{ marginTop: 14, marginBottom: 0 }}>
              <button type="button" className="btn-pri" disabled={guardando} onClick={() => void guardarEdicion()}>
                {guardando ? tc("acciones.guardando") : tc("acciones.guardar")}
              </button>
              <button type="button" className="chip" disabled={guardando} onClick={() => setEditando(false)}>
                {tc("acciones.cancelar")}
              </button>
            </div>
          </div>
        ) : fijos.length === 0 ? (
          <div className="card">
            <div className="card-title">{t(personal ? "nada.personal" : "nada.negocio")}</div>
            <p className="prose">
              {t.rich(personal ? "nada.ayuda_personal" : "nada.ayuda_negocio", { b: (x) => <strong>{x}</strong> })}
            </p>
          </div>
        ) : (
          <>
            <div className="neg-resumen fijos-totales">
              {gastos.length > 0 && (
                <div className="neg-resumen-card is-primary">
                  <Repeat size={15} />
                  <span>{t("total.gastos", { mes: nombreMes })}</span>
                  <strong>{dinero(total(gastos), moneda)}</strong>
                  <small>
                    {t("total.gastos_sub", {
                      hecho: dinero(hecho(gastos), moneda),
                      falta: dinero(Math.max(0, total(gastos) - hecho(gastos)), moneda),
                    })}
                  </small>
                </div>
              )}
              {ingresos.length > 0 && (
                <div className="neg-resumen-card">
                  <Repeat size={15} />
                  <span>{t("total.ingresos", { mes: nombreMes })}</span>
                  <strong>{dinero(total(ingresos), moneda)}</strong>
                  <small>
                    {t("total.ingresos_sub", {
                      hecho: dinero(hecho(ingresos), moneda),
                      falta: dinero(Math.max(0, total(ingresos) - hecho(ingresos)), moneda),
                    })}
                  </small>
                </div>
              )}
            </div>

            {tabla(t("tabla.ingresos"), ingresos)}
            {tabla(t("tabla.gastos"), gastos)}

            <p className="empty-note fijos-nota">
              {personal
                ? t("nota_personal")
                : t("nota_negocio")}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
