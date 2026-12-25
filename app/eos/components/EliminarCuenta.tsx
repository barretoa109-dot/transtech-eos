"use client";

import { useState } from "react";
import { AlertTriangle } from "lucide-react";
import { useTranslations } from "use-intl";

import TextosDeSeccion from "./regional/TextosDeSeccion";
import { useErrores } from "./regional/useErrores";

/** Lo que espera `/api/cuenta/eliminar`, en cualquier idioma. La persona escribe `baja.frase`, en el suyo. */
const CONFIRMACION = "ELIMINAR MI CUENTA";

/**
 * Baja de cuenta desde adentro de la app.
 *
 * Apple y Google lo exigen para cualquier app con registro, pero además es
 * lo correcto: alguien que se va tiene derecho a llevarse sus datos.
 *
 * La fricción es deliberada. Está plegado detrás de un enlace discreto —no
 * es un botón que compite con el resto— y pide escribir una frase exacta.
 * Un borrado irreversible que se dispara con un clic mal dado destruye la
 * vida financiera de alguien, y no hay copia de respaldo que lo arregle.
 */
export default function EliminarCuenta() {
  return (
    <TextosDeSeccion archivo="cuenta">
      <Baja />
    </TextosDeSeccion>
  );
}

function Baja() {
  const t = useTranslations("cuenta");
  const tc = useTranslations("common");
  const { delServidor } = useErrores();
  const frase = t("baja.frase");
  const [abierto, setAbierto] = useState(false);
  const [texto, setTexto] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  if (!abierto) {
    return (
      <div
        style={{
          marginTop: 22,
          textAlign: "center",
          display: "flex",
          gap: 18,
          justifyContent: "center",
          flexWrap: "wrap",
        }}
      >
        {/*
          Descargar va antes que eliminar a propósito: si alguien está por
          irse, lo mínimo es ofrecerle llevarse lo suyo primero.
        */}
        <a
          href="/api/cuenta/exportar"
          style={{ color: "var(--muted)", fontSize: 13, textDecoration: "underline" }}
        >
          {t("baja.descargar")}
        </a>
        <button
          type="button"
          onClick={() => setAbierto(true)}
          style={{
            background: "none",
            border: "none",
            color: "var(--muted)",
            fontSize: 13,
            textDecoration: "underline",
            cursor: "pointer",
          }}
        >
          {t("baja.titulo")}
        </button>
      </div>
    );
  }

  async function eliminar() {
    setEnviando(true);
    setError("");

    try {
      const res = await fetch("/api/cuenta/eliminar", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmacion: CONFIRMACION }),
      });

      const payload = await res.json().catch(() => ({}));

      if (!res.ok) {
        setError(delServidor(payload.error, t("baja.no_completo")));
        setEnviando(false);
        return;
      }

      // Sin sesión ya no hay a dónde volver dentro de la app.
      window.location.href = "/";
    } catch {
      setError(t("sin_red"));
      setEnviando(false);
    }
  }

  return (
    <div className="card" style={{ marginTop: 22, borderColor: "var(--amber)" }}>
      <div className="card-title" style={{ color: "var(--amber)" }}>
        <AlertTriangle size={14} style={{ display: "inline", marginRight: 6, verticalAlign: -2 }} />
        {t("baja.titulo")}
      </div>

      <p className="prose">
        {t.rich("baja.que_se_borra", { b: (x) => <strong>{x}</strong> })}
      </p>

      <p className="prose" style={{ marginTop: 10 }}>
        {t("baja.suscripcion")}
      </p>

      <p className="prose" style={{ marginTop: 12 }}>
        {t.rich("baja.escribi", { frase, b: (x) => <strong>{x}</strong> })}
      </p>

      <input
        type="text"
        value={texto}
        onChange={(e) => setTexto(e.target.value)}
        placeholder={frase}
        autoComplete="off"
        style={{
          width: "100%",
          marginTop: 8,
          padding: "10px 12px",
          borderRadius: 9,
          border: "1px solid var(--border, #e2e8f0)",
          fontSize: 16,
        }}
      />

      {error && (
        <p className="prose" style={{ marginTop: 10, color: "var(--amber)" }}>
          {error}
        </p>
      )}

      <div style={{ display: "flex", gap: 8, marginTop: 14 }}>
        <button
          type="button"
          className="reco-btn"
          onClick={() => {
            setAbierto(false);
            setTexto("");
            setError("");
          }}
          disabled={enviando}
        >
          {tc("acciones.cancelar")}
        </button>
        <button
          type="button"
          className="chip"
          onClick={() => void eliminar()}
          disabled={enviando || texto.trim() !== frase}
          style={{
            cursor: texto.trim() === frase && !enviando ? "pointer" : "not-allowed",
            opacity: texto.trim() === frase ? 1 : 0.5,
          }}
        >
          {enviando ? t("eliminando") : t("baja.definitivo")}
        </button>
      </div>
    </div>
  );
}
