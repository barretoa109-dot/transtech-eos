"use client";

import { useId, useState } from "react";
import { useLocale, useTranslations } from "use-intl";

import { nombreDeMonedaEn, redondearMonto } from "@/lib/finanzas/monedas";
import type { CotizacionConNombre } from "@/lib/finanzas/tipoDeCambio";
import { useFormato } from "../regional/ProveedorRegional";

const GUARANIES = "PYG";

/** Dos casillas atadas: se escribe en cualquiera y la otra se calcula. No guarda nada. */
export default function Calculadora({
  principales,
  otras,
}: {
  principales: CotizacionConNombre[];
  otras: CotizacionConNombre[];
}) {
  const cotizaciones = [...principales, ...otras];
  const t = useTranslations("cambio");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const f = useFormato();
  const id = useId();
  const [codigo, setCodigo] = useState(cotizaciones[0].moneda);
  /** Lo último que escribió la persona, y en qué casilla. */
  const [escrito, setEscrito] = useState({ enGuaranies: false, texto: "100" });

  const { moneda, guaranies, nombre } = cotizaciones.find((c) => c.moneda === codigo) ?? cotizaciones[0];
  const leido = f.leerDinero(escrito.texto, escrito.enGuaranies ? GUARANIES : moneda);
  const ilegible = leido === null && escrito.texto.trim() !== "";

  const casilla = (enGuaranies: boolean) => {
    if (escrito.enGuaranies === enGuaranies) return escrito.texto;
    if (leido === null) return "";
    return enGuaranies
      ? f.paraEditar(redondearMonto(leido * guaranies, GUARANIES), GUARANIES)
      : f.paraEditar(redondearMonto(leido / guaranies, moneda), moneda);
  };

  const entrada = (enGuaranies: boolean, etiqueta: string) => (
    <input
      type="text"
      inputMode="decimal"
      autoComplete="off"
      aria-label={etiqueta}
      aria-invalid={ilegible && escrito.enGuaranies === enGuaranies}
      aria-describedby={ilegible ? id : undefined}
      placeholder="0"
      value={casilla(enGuaranies)}
      onChange={(e) => setEscrito({ enGuaranies, texto: e.target.value })}
    />
  );

  const nombreGuaranies = nombreDeMonedaEn(GUARANIES, idioma);

  return (
    <section className="tc-calcular">
      <h2>{t("calcular.titulo")}</h2>
      <div className="eo-campos">
        <div className="tc-campo">
          <select
            aria-label={t("calcular.moneda")}
            value={moneda}
            onChange={(e) => setCodigo(e.target.value)}
          >
            {cotizaciones.map((c) => (
              <option key={c.moneda} value={c.moneda}>
                {c.nombre.charAt(0).toLocaleUpperCase(idioma) + c.nombre.slice(1)}
              </option>
            ))}
          </select>
          {entrada(false, nombre)}
        </div>
        <div className="tc-campo">
          <span>{nombreGuaranies}</span>
          {entrada(true, nombreGuaranies)}
        </div>
      </div>
      {ilegible ? (
        <p className="eo-nota eo-error" id={id} role="alert">
          {tc("monto.ilegible", { ejemplo: f.numero(1500000) })}
        </p>
      ) : null}
    </section>
  );
}
