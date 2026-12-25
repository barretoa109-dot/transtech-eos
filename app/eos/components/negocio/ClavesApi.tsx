"use client";

import { useCallback, useEffect, useState } from "react";
import { Copy, KeyRound, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import { diaConAnio, diaDelMomento } from "@/lib/eos/fecha-corta";
import { useErrores } from "../regional/useErrores";

/**
 * Las claves de API del Developer Platform (ítem 25, primera pieza, solo
 * lectura): `/api/v1/publico/saldo`, `/ventas` y `/cartera`. Ver
 * `docs/arquitectura-developer-platform-2026-11-07.md`.
 *
 * El valor de la clave se muestra UNA sola vez, apenas se crea — después,
 * ni esta pantalla ni la base lo vuelven a tener. Si se pierde, no hay
 * forma de recuperarlo: se crea una nueva y se revoca la vieja.
 */

type Clave = {
  id: string;
  nombre: string;
  prefijo: string;
  creado_en: string;
  ultimo_uso_en: string | null;
  revocada_en: string | null;
};

export default function ClavesApi({ puedoAdministrar }: { puedoAdministrar: boolean }) {
  const t = useTranslations("empresa");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { delServidor } = useErrores();
  const fecha = (iso: string | null) => (iso ? diaConAnio(diaDelMomento(iso), idioma) : t("claves.nunca"));
  const [claves, setClaves] = useState<Clave[] | null>(null);
  const [error, setError] = useState("");
  const [nombre, setNombre] = useState("");
  const [creando, setCreando] = useState(false);
  const [recienCreada, setRecienCreada] = useState<string | null>(null);
  const [copiado, setCopiado] = useState(false);

  const cargar = useCallback(() => {
    fetch("/api/desarrollador/claves", { cache: "no-store" })
      .then(async (r) => {
        const cuerpo = await r.json().catch(() => null);
        if (!r.ok) throw new Error(delServidor(cuerpo?.error, t("claves.no_leyo")));
        setClaves(cuerpo.claves as Clave[]);
      })
      .catch((e) => setError(e instanceof Error && !(e instanceof TypeError) ? e.message : t("sin_red")));
  }, [t, delServidor]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function crear() {
    setCreando(true);
    setError("");
    setRecienCreada(null);
    setCopiado(false);

    try {
      const r = await fetch("/api/desarrollador/claves", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ nombre: nombre.trim() || undefined }),
      });
      const cuerpo = await r.json().catch(() => null);
      if (!r.ok) throw new Error(delServidor(cuerpo?.error, t("claves.no_creo")));
      setRecienCreada(cuerpo.clave as string);
      setNombre("");
      cargar();
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : t("sin_red"));
    } finally {
      setCreando(false);
    }
  }

  async function revocar(id: string) {
    if (!confirm(t("claves.confirmar"))) return;

    try {
      const r = await fetch(`/api/desarrollador/claves/${id}`, { method: "DELETE" });
      const cuerpo = await r.json().catch(() => null);
      if (!r.ok) throw new Error(delServidor(cuerpo?.error, t("claves.no_revoco")));
      cargar();
    } catch (e) {
      setError(e instanceof Error && !(e instanceof TypeError) ? e.message : t("sin_red"));
    }
  }

  function copiar(valor: string) {
    navigator.clipboard?.writeText(valor).then(() => {
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    });
  }

  if (!puedoAdministrar) {
    return <p className="empty-note">{t("claves.solo_admin")}</p>;
  }

  return (
    <div className="card">
      <div className="card-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
        <KeyRound size={16} /> {t("claves.titulo")}
      </div>
      <div className="card-sub">
        {t("claves.detalle")}
      </div>

      {recienCreada && (
        <div className="neg-load-error" role="alert" style={{ marginTop: 10, borderColor: "var(--blue)" }}>
          <div>
            <strong>{t("claves.copiala")}</strong>
            <div className="field-row" style={{ gap: 8, marginTop: 8, flexWrap: "wrap" }}>
              <code style={{ wordBreak: "break-all", fontSize: 13 }}>{recienCreada}</code>
              <button type="button" className="chip" onClick={() => copiar(recienCreada)}>
                <Copy size={13} /> {t(copiado ? "claves.copiada" : "claves.copiar")}
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="field-row" style={{ gap: 8, marginTop: 12, flexWrap: "wrap" }}>
        <input
          className="neg-input"
          style={{ flex: 1, minWidth: 160 }}
          placeholder={t("claves.nombre")}
          value={nombre}
          onChange={(e) => setNombre(e.target.value)}
        />
        <button type="button" className="chip active" disabled={creando} onClick={crear}>
          {t(creando ? "claves.creando" : "claves.nueva")}
        </button>
      </div>

      {error && (
        <p className="neg-error" role="alert" style={{ marginTop: 8 }}>
          {error}
        </p>
      )}

      {claves === null ? (
        <p className="empty-note" style={{ marginTop: 10 }}>
          {tc("estados.cargando")}
        </p>
      ) : claves.length === 0 ? (
        <p className="empty-note" style={{ marginTop: 10 }}>
          {t("claves.vacio")}
        </p>
      ) : (
        <div className="funciones-lista" style={{ marginTop: 10 }}>
          {claves.map((c) => (
            <div className="funcion-fila" key={c.id}>
              <div>
                <div className="funcion-nombre">
                  {c.nombre} <code style={{ fontSize: 12, color: "var(--muted)" }}>{c.prefijo}…</code>
                </div>
                <div className="funcion-detalle">
                  {c.revocada_en
                    ? t("claves.revocada", { fecha: fecha(c.revocada_en) })
                    : t("claves.creada", { fecha: fecha(c.creado_en), uso: fecha(c.ultimo_uso_en) })}
                </div>
              </div>
              {!c.revocada_en && (
                <button type="button" className="chip" onClick={() => revocar(c.id)}>
                  <Trash2 size={13} /> {t("claves.revocar")}
                </button>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
