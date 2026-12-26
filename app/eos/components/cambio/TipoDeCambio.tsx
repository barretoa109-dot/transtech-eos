"use client";

import { useMemo, useState } from "react";
import { ExternalLink, Search, TriangleAlert, WifiOff } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "use-intl";

import { buscarMoneda, separar, type CotizacionConNombre } from "@/lib/finanzas/tipoDeCambio";
import { NegocioSinLeer } from "../NegocioView";
import { useFormato } from "../regional/ProveedorRegional";
import Calculadora from "./Calculadora";
import { useTipoDeCambio } from "./useTipoDeCambio";

/** Cuánto vale cada moneda según el Banco Central, de qué día es y una cuenta rápida. */
export default function TipoDeCambio() {
  const t = useTranslations("cambio");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const palabras = useFormatter();
  const f = useFormato();
  const { carga, reintentar } = useTipoDeCambio();
  const [buscado, setBuscado] = useState("");
  const cotizaciones = carga.tipo === "listo" ? carga.datos.cotizaciones : null;
  const { principales, otras } = useMemo(() => separar(cotizaciones ?? [], idioma), [cotizaciones, idioma]);

  if (carga.tipo === "cargando") {
    return (
      <div className="tc tc-cargando" role="status" aria-label={tc("estados.cargando")}>
        <span className="tc-hueco grande" />
        {[1, 2, 3].map((n) => (
          <span key={n} className="tc-hueco" />
        ))}
      </div>
    );
  }
  if (carga.tipo === "error") {
    if (!carga.sinConexion) return <NegocioSinLeer error={t("estados.error")} onReintentar={reintentar} />;
    return (
      <div className="eo-nada" role="alert">
        <WifiOff size={28} />
        <p>{t("estados.sin_conexion")}</p>
        <button type="button" className="eo-ver" onClick={reintentar}>
          {tc("acciones.reintentar")}
        </button>
      </div>
    );
  }
  if (carga.tipo === "sin_datos") return <p className="eo-vacio">{t("estados.sin_datos")}</p>;

  const { datos, sinActualizar } = carga;
  const dia = (iso: string) => {
    const texto = palabras.dateTime(new Date(`${iso}T00:00:00Z`), { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
    // "jueves 24 de diciembre": adentro de una frase, en español va sin coma.
    return idioma === "es" ? texto.replace(",", "") : texto;
  };
  const situacion = datos.atrasada ? "atrasado" : sinActualizar ? "sin_actualizar" : datos.es_de_hoy ? "del_dia" : "vigente";
  const alerta = situacion === "atrasado" || situacion === "sin_actualizar";

  const [primera, ...siguen] = principales;
  const encontradas = buscado.trim() ? buscarMoneda([...principales, ...otras], buscado) : otras;

  const fila = (c: CotizacionConNombre) => (
    <li key={c.moneda}>
      <b>
        {c.nombre}
        <small>{c.moneda}</small>
      </b>
      <span className="eo-plata">{f.cotizacion(c.guaranies)}</span>
    </li>
  );

  return (
    <div className="tc">
      {primera ? (
        <section className="tc-principal">
          <h2>{t("una", { moneda: primera.nombre })}</h2>
          <p className="tc-valor eo-plata">{f.cotizacion(primera.guaranies)}</p>
        </section>
      ) : null}
      <p className={`tc-fecha${alerta ? " alerta" : ""}`} role={alerta ? "status" : undefined}>
        {alerta ? <TriangleAlert size={18} /> : null}
        {t(`situacion.${situacion}`, { fecha: dia(datos.fecha) })}
      </p>

      <ul className="tc-lista">{siguen.map(fila)}</ul>

      <Calculadora principales={principales} otras={otras} />

      {otras.length > 0 ? (
        <section className="tc-mas">
          <h2>{t("mas.titulo")}</h2>
          <label className="tc-buscar">
            <Search size={20} aria-hidden="true" />
            <input
              type="search"
              autoComplete="off"
              aria-label={t("mas.buscar")}
              placeholder={t("mas.buscar")}
              value={buscado}
              onChange={(e) => setBuscado(e.target.value)}
            />
          </label>
          {encontradas.length > 0 ? (
            <ul className="tc-lista">{encontradas.map(fila)}</ul>
          ) : (
            <p className="eo-nota" role="status">
              {t("mas.nada")}
            </p>
          )}
        </section>
      ) : null}

      <p className="tc-pie">
        {t("referencia")}{" "}
        <a href={datos.fuente.url} target="_blank" rel="noopener noreferrer">
          {t("fuente")} <ExternalLink size={14} aria-hidden="true" />
        </a>
      </p>
    </div>
  );
}
