"use client";

import { useEffect, useState } from "react";
import { ChevronDown } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { nombreDelMes } from "@/lib/finanzas/formato";
import { hoyEnParaguay } from "@/lib/fecha";

/**
 * "Tu mes con EOS": las mismas cuatro cifras que ya calcula
 * `lib/impacto/informe.ts` para el correo mensual, del mes EN CURSO. Cuarta
 * pieza de la reorganización de Personal maquetada y aprobada en el canal de
 * diseño (sidebar #256, detalle colapsable #258, progreso de 14 días #261).
 *
 * "Ver el informe completo" reusa el mismo patrón de colapsar/expandir que
 * ya tiene el detalle de Hoy, en vez de abrir una pantalla nueva: las
 * líneas que muestra son las mismas que arma `lineasDelInforme`, la función
 * que ya redacta el correo.
 */

type Datos = {
  hayImpacto: boolean;
  nombreMes?: string;
  anotadas?: number;
  documentos?: number;
  minutosAhorrados?: number;
  avisos?: number;
  lineas?: string[];
};

export default function TuImpacto() {
  const t = useTranslations("finanzas.impacto");
  const idioma = useLocale();
  const [datos, setDatos] = useState<Datos | null>(null);
  const [abierto, setAbierto] = useState(false);

  useEffect(() => {
    let vigente = true;
    fetch("/api/impacto/mes", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error("fallo"))))
      .then((d: Datos) => {
        if (vigente) setDatos(d);
      })
      .catch(() => {
        if (vigente) setDatos(null);
      });
    return () => {
      vigente = false;
    };
  }, []);

  if (!datos || !datos.hayImpacto) return null;

  const minutos = datos.minutosAhorrados ?? 0;

  return (
    <div className="card fin-card">
      <div className="fin-head">
        <span className="card-title">{t("tu_mes", { mes: nombreDelMes(hoyEnParaguay(), true, idioma) })}</span>
        <button type="button" className="tu-impacto-ver" onClick={() => setAbierto((v) => !v)} aria-expanded={abierto}>
          {abierto ? t("ocultar") : t("ver")}
          <ChevronDown size={13} className={abierto ? "fin-chevron-open" : ""} />
        </button>
      </div>

      <div className="tu-impacto-grid">
        <div className="tu-impacto-dato">
          <span className="tu-impacto-numero">{minutos < 60 ? t("minutos", { minutos: String(minutos) }) : t("horas", { horas: Math.floor(minutos / 60) })}</span>
          <span className="tu-impacto-etiqueta">{t("que_no_pasaste")}</span>
        </div>
        <div className="tu-impacto-dato">
          <span className="tu-impacto-numero">{datos.anotadas}</span>
          <span className="tu-impacto-etiqueta">{t("anotadas", { cantidad: datos.anotadas ?? 0 })}</span>
        </div>
        <div className="tu-impacto-dato">
          <span className="tu-impacto-numero">{datos.avisos}</span>
          <span className="tu-impacto-etiqueta">{t("avisos", { cantidad: datos.avisos ?? 0 })}</span>
        </div>
        <div className="tu-impacto-dato">
          <span className="tu-impacto-numero">{datos.documentos}</span>
          <span className="tu-impacto-etiqueta">{t("documentos", { cantidad: datos.documentos ?? 0 })}</span>
        </div>
      </div>

      {abierto && (
        <ul className="tu-impacto-lineas">
          {(datos.lineas ?? []).map((linea, i) => (
            <li key={i}>{linea}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
