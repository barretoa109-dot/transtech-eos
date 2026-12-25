"use client";

import { useState } from "react";
import { useTranslations } from "use-intl";

import { CATEGORIAS_PROPIAS, type CategoriaPropia } from "@/lib/calendario/agenda";
import { REPETICIONES } from "@/lib/calendario/repeticion";

import { useErrores } from "../regional/useErrores";

export type BorradorEvento = {
  id?: string;
  /**
   * Una tarea que EOS anotó desde el chat. Tiene título, fecha, hora y notas;
   * no tiene tipo, hora de fin ni contacto, así que esos campos no se ofrecen.
   */
  esTarea?: boolean;
  titulo: string;
  categoria: CategoriaPropia;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  contacto_nombre: string;
  detalle: string;
  /** "" = no se repite; si no, uno de `REPETICIONES`. */
  repite: string;
  /** Hasta cuándo se repite ("" = sin fin). */
  repite_hasta: string;
};

type Props = {
  inicial: BorradorEvento;
  /** Con la fecha guardada, para que el calendario se ubique en ese día. */
  onGuardado: (fecha: string) => void;
  onCancelar: () => void;
};

/**
 * Alta y edición de un evento propio.
 *
 * Un solo formulario para las dos cosas: crear y editar piden los mismos campos,
 * y mantener dos copias es la manera de que una de las dos se quede sin el campo
 * nuevo el día que se agregue.
 */
export default function FormularioEvento({ inicial, onGuardado, onCancelar }: Props) {
  const t = useTranslations("agenda");
  const tf = useTranslations("agenda.formulario");
  const tc = useTranslations("common");
  const { delServidor } = useErrores();
  const [datos, setDatos] = useState<BorradorEvento>(inicial);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  const editando = Boolean(inicial.id);

  function cambiar<K extends keyof BorradorEvento>(campo: K, valor: BorradorEvento[K]) {
    setDatos((d) => ({ ...d, [campo]: valor }));
  }

  async function guardar(evento: React.FormEvent) {
    evento.preventDefault();
    if (guardando) return;

    setGuardando(true);
    setError("");

    try {
      const respuesta = await fetch("/api/calendario", {
        method: editando ? "PATCH" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          id: datos.id,
          titulo: datos.titulo,
          categoria: datos.categoria,
          fecha: datos.fecha,
          hora_inicio: datos.hora_inicio || null,
          hora_fin: datos.hora_fin || null,
          contacto_nombre: datos.contacto_nombre || null,
          detalle: datos.detalle || null,
          repite: datos.repite || null,
          repite_hasta: datos.repite ? datos.repite_hasta || null : null,
        }),
      });

      const resultado = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(delServidor(resultado?.error, tc("errores.no_guardo")));
        return;
      }

      onGuardado(datos.fecha);
    } catch {
      setError(tc("errores.no_guardo"));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <form className="card cal-form" onSubmit={guardar}>
      <div className="card-title">{editando ? tf("editar") : t("nuevo")}</div>

      <div className="cal-form-grid">
        <label className="cal-campo cal-campo-ancho">
          <span>{tf("titulo")}</span>
          <input
            className="neg-input"
            value={datos.titulo}
            maxLength={200}
            placeholder={tf("titulo_ejemplo")}
            onChange={(e) => cambiar("titulo", e.target.value)}
            autoFocus
          />
        </label>

        {!datos.esTarea && (
          <label className="cal-campo">
            <span>{tf("tipo")}</span>
            <select
              className="neg-input"
              value={datos.categoria}
              onChange={(e) => cambiar("categoria", e.target.value as CategoriaPropia)}
            >
              {CATEGORIAS_PROPIAS.map((c) => (
                <option key={c} value={c}>
                  {t(`categorias.${c}`)}
                </option>
              ))}
            </select>
            <small>{t(`ayuda.${datos.categoria}`)}</small>
          </label>
        )}

        <label className="cal-campo">
          <span>{datos.repite ? tf("primera_vez") : tf("fecha")}</span>
          <input
            className="neg-input"
            type="date"
            value={datos.fecha}
            onChange={(e) => cambiar("fecha", e.target.value)}
          />
        </label>

        <label className="cal-campo">
          <span>{tf("desde")}</span>
          <input
            className="neg-input"
            type="time"
            value={datos.hora_inicio}
            onChange={(e) => cambiar("hora_inicio", e.target.value)}
          />
          <small>{tf("sin_hora")}</small>
        </label>

        {!datos.esTarea && (
          <label className="cal-campo">
            <span>{tf("hasta")}</span>
            <input
              className="neg-input"
              type="time"
              value={datos.hora_fin}
              disabled={!datos.hora_inicio}
              onChange={(e) => cambiar("hora_fin", e.target.value)}
            />
          </label>
        )}

        <label className="cal-campo">
          <span>{tf("se_repite")}</span>
          <select className="neg-input" value={datos.repite} onChange={(e) => cambiar("repite", e.target.value)}>
            <option value="">{tf("no_se_repite")}</option>
            {REPETICIONES.map((r) => (
              <option key={r} value={r}>
                {t(`repite.${r}`)}
              </option>
            ))}
          </select>
          {datos.repite === "mensual" && <small>{tf("mensual_ayuda")}</small>}
        </label>

        {datos.repite && (
          <label className="cal-campo">
            <span>{tf("hasta_opcional")}</span>
            <input
              className="neg-input"
              type="date"
              min={datos.fecha}
              value={datos.repite_hasta}
              onChange={(e) => cambiar("repite_hasta", e.target.value)}
            />
            <small>{tf("sin_fin")}</small>
          </label>
        )}

        {!datos.esTarea && (
          <label className="cal-campo cal-campo-ancho">
            <span>{tf("con_quien")}</span>
            <input
              className="neg-input"
              value={datos.contacto_nombre}
              maxLength={160}
              placeholder={tf("con_quien_ejemplo")}
              onChange={(e) => cambiar("contacto_nombre", e.target.value)}
            />
          </label>
        )}

        <label className="cal-campo cal-campo-ancho">
          <span>{tf("notas")}</span>
          <textarea
            className="neg-input cal-notas"
            value={datos.detalle}
            maxLength={4000}
            rows={3}
            onChange={(e) => cambiar("detalle", e.target.value)}
          />
        </label>
      </div>

      {error && (
        <p className="neg-error" role="alert">
          {error}
        </p>
      )}

      <div className="cal-form-acciones">
        <button type="submit" className="reco-btn" disabled={guardando}>
          {guardando ? tc("acciones.guardando") : editando ? tf("guardar_cambios") : tf("agregar")}
        </button>
        <button type="button" className="ghost-btn" onClick={onCancelar} disabled={guardando}>
          {tc("acciones.cancelar")}
        </button>
      </div>
    </form>
  );
}
