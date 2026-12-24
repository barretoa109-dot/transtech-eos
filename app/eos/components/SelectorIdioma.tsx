"use client";

import { useEffect, useState } from "react";
import { Globe } from "lucide-react";

import mensajes from "@/mensajes/es/ajustes.json";
import { crearTextos } from "./textos";

/*
 * En qué idioma habla EOS y cómo escribe los números. Son dos ajustes: se
 * puede leer en inglés y seguir viendo 1.500.000.
 *
 * Lo guarda `/api/cuenta/preferencias`, que hace Principal. Mientras esa ruta
 * no exista, no se dibuja nada: un selector que no cambia nada sería mentira.
 */

const t = crearTextos(mensajes);

type Idioma = "es" | "en" | "pt";
type Formato = "es-PY" | "en-US";
type Preferencias = { idioma: Idioma | null; formato: Formato };

/** Cada idioma, en su idioma. Uno sin traducir se ve, pero no se puede elegir. */
const IDIOMAS: { clave: Idioma; nombre: string; listo: boolean }[] = [
  { clave: "es", nombre: "Español", listo: true },
  { clave: "en", nombre: "English", listo: false },
  { clave: "pt", nombre: "Português", listo: false },
];

const FORMATOS: { clave: Formato; muestra: string }[] = [
  { clave: "es-PY", muestra: "1.500.000,50 · 24/12/2026" },
  { clave: "en-US", muestra: "1,500,000.50 · 12/24/2026" },
];

const RUTA = "/api/cuenta/preferencias";

export default function SelectorIdioma({ compacto = false }: { compacto?: boolean }) {
  const [elegido, setElegido] = useState<Preferencias | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    let vigente = true;
    fetch(RUTA, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((p: Preferencias | null) => {
        if (vigente && p) setElegido(p);
      })
      .catch(() => undefined);
    return () => {
      vigente = false;
    };
  }, []);

  if (!elegido) return null;

  async function guardar(cambio: Partial<Preferencias>) {
    const antes = elegido;
    if (!antes) return;
    setError(false);
    setElegido({ ...antes, ...cambio });
    const r = await fetch(RUTA, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(cambio),
    }).catch(() => null);
    if (!r?.ok) {
      setElegido(antes);
      setError(true);
    }
  }

  const opciones = [
    { clave: null, etiqueta: t("idioma.dispositivo"), listo: true },
    ...IDIOMAS.map(({ clave, nombre, listo }) => ({
      clave,
      etiqueta: listo ? nombre : t("idioma.pronto", { idioma: nombre }),
      listo,
    })),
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
      <div className="chip-row" role="group" aria-label={t("idioma.formato")} style={{ marginBottom: 0 }}>
        {FORMATOS.map((f) => (
          <button
            key={f.clave}
            type="button"
            className={`chip${elegido.formato === f.clave ? " active" : ""}`}
            aria-pressed={elegido.formato === f.clave}
            onClick={() => void guardar({ formato: f.clave })}
          >
            {f.muestra}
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
