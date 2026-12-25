"use client";

import { useState } from "react";
import { Globe } from "lucide-react";
import { useTranslations } from "use-intl";

import {
  esFormatoPrendido,
  esIdiomaPrendido,
  IDIOMAS_COMPLETOS,
  NOMBRE_DE_IDIOMA,
  type FormatoRegional,
  type Idioma,
} from "@/lib/regional/idiomas";
import type { CambioRegional } from "@/lib/regional/preferencias";
import { useRegional } from "./regional/ProveedorRegional";

/*
 * En qué idioma habla EOS y cómo escribe los números. Son dos ajustes: se
 * puede leer en inglés y seguir viendo 1.500.000. Lo que todavía no está
 * prendido se ve como "Pronto" y no se puede elegir.
 */

const FORMATOS: { clave: FormatoRegional; muestra: string }[] = [
  { clave: "es-PY", muestra: "1.500.000,50 · 24/12/2026" },
  { clave: "en-US", muestra: "1,500,000.50 · 12/24/2026" },
];

export default function SelectorIdioma({ compacto = false }: { compacto?: boolean }) {
  const t = useTranslations("ajustes");
  const { preferencias, cambiar } = useRegional();
  /** Lo recién tocado: se marca ya, y vuelve atrás si no se pudo guardar. */
  const [guardando, setGuardando] = useState<CambioRegional | null>(null);
  const [error, setError] = useState(false);

  const elegido = { ...preferencias, ...guardando };

  async function guardar(cambio: CambioRegional) {
    if (guardando) return;
    setError(false);
    setGuardando(cambio);
    const { ok } = await cambiar(cambio);
    setGuardando(null);
    setError(!ok);
  }

  const opciones = [
    { clave: null, etiqueta: t("idioma.dispositivo"), listo: true },
    ...IDIOMAS_COMPLETOS.map((clave) => {
      const listo = esIdiomaPrendido(clave);
      const idioma = NOMBRE_DE_IDIOMA[clave];
      return { clave, etiqueta: listo ? idioma : t("idioma.pronto", { idioma }), listo };
    }),
  ];

  if (compacto) {
    return (
      <label className="onb-idioma" title={error ? t("idioma.error") : undefined}>
        <Globe size={16} aria-hidden="true" />
        <select
          aria-label={t("idioma.idioma")}
          value={elegido.idioma ?? ""}
          onChange={(e) => void guardar({ idioma: (e.target.value || null) as Idioma | null })}
        >
          {opciones.map((o) => (
            <option key={o.etiqueta} value={o.clave ?? ""} disabled={!o.listo}>
              {o.clave === null ? t("idioma.automatico") : o.etiqueta}
            </option>
          ))}
        </select>
      </label>
    );
  }

  return (
    <div className="card">
      <div className="card-title">{t("idioma.titulo")}</div>
      <div className="card-sub">{t("idioma.ayuda")}</div>
      <div className="chip-row idiomas" role="group" aria-label={t("idioma.idioma")} style={{ marginBottom: 0 }}>
        {opciones.map((o) => (
          <button
            key={o.etiqueta}
            type="button"
            className={`chip${elegido.idioma === o.clave ? " active" : ""}`}
            aria-pressed={elegido.idioma === o.clave}
            disabled={!o.listo}
            onClick={() => void guardar({ idioma: o.clave })}
          >
            {o.etiqueta}
          </button>
        ))}
      </div>

      <div className="card-title" style={{ marginTop: 20 }}>
        {t("idioma.formato")}
      </div>
      <div className="card-sub">{t("idioma.formato_ayuda")}</div>
      <div className="chip-row idiomas" role="group" aria-label={t("idioma.formato")} style={{ marginBottom: 0 }}>
        {FORMATOS.map((f) => (
          <button
            key={f.clave}
            type="button"
            className={`chip${elegido.formato === f.clave ? " active" : ""}`}
            aria-pressed={elegido.formato === f.clave}
            disabled={!esFormatoPrendido(f.clave)}
            onClick={() => void guardar({ formato: f.clave })}
          >
            {esFormatoPrendido(f.clave) ? f.muestra : t("idioma.pronto", { idioma: f.muestra })}
          </button>
        ))}
      </div>
      {error ? (
        <p className="anular-error" role="alert">
          {t("idioma.error")}
        </p>
      ) : null}
    </div>
  );
}
