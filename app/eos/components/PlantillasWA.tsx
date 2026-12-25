"use client";

import { useState } from "react";
import { RefreshCw } from "lucide-react";
import { useTranslations } from "use-intl";
import { useErrores } from "./regional/useErrores";

/**
 * Las plantillas de mensaje: lo único con lo que se puede retomar una conversación
 * pasadas las 24 horas. Se crean acá, se mandan a revisión de Meta y su estado se
 * actualiza solo (por el webhook) o a mano con «Sincronizar».
 */

export type PlantillaWA = {
  id: string;
  nombre: string;
  cuerpo: string;
  cantidad_variables: number;
  estado: string;
  motivo_rechazo: string | null;
  categoria: string;
};

const ESTADOS = [
  { clave: "borrador", color: "var(--muted)" },
  { clave: "aprobada", color: "var(--green)" },
  { clave: "en_revision", color: "var(--amber)" },
  { clave: "rechazada", color: "var(--red)" },
  { clave: "pausada", color: "var(--muted)" },
] as const;

type Props = { canalId: string; tieneWaba: boolean; plantillas: PlantillaWA[]; onCambio: () => void };

export default function PlantillasWA({ canalId, tieneWaba, plantillas, onCambio }: Props) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { delServidor } = useErrores();
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState("");
  const [cuerpo, setCuerpo] = useState("");
  const [categoria, setCategoria] = useState("utilidad");
  const [ejemplos, setEjemplos] = useState<string[]>([]);
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [sincronizando, setSincronizando] = useState<string | null>(null);

  // Cuántas variables usa el cuerpo escrito: {{1}}, {{2}}…
  const variables = new Set([...cuerpo.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1]))).size;

  function cambiarCuerpo(texto: string) {
    setCuerpo(texto);
    const n = new Set([...texto.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((m) => Number(m[1]))).size;
    setEjemplos((prev) => Array.from({ length: n }, (_, i) => prev[i] ?? ""));
  }

  async function crear(e: React.FormEvent) {
    e.preventDefault();
    if (enviando) return;
    setEnviando(true);
    setError("");

    try {
      const r = await fetch("/api/crm/whatsapp/plantillas", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ canal_id: canalId, nombre, cuerpo, categoria, ejemplos }),
      });
      const datos = await r.json().catch(() => null);

      if (!r.ok) {
        setError(delServidor(datos?.error, t("plantillas.no_creo")));
        return;
      }

      setNombre("");
      setCuerpo("");
      setEjemplos([]);
      setAbierto(false);
      onCambio();
    } catch {
      setError(t("sin_red"));
    } finally {
      setEnviando(false);
    }
  }

  async function sincronizar(id: string) {
    setSincronizando(id);
    setError("");
    try {
      const r = await fetch(`/api/crm/whatsapp/plantillas/${id}/sincronizar`, { method: "POST" });
      const datos = await r.json().catch(() => null);
      if (!r.ok) setError(delServidor(datos?.error, t("plantillas.no_sincronizo")));
      else onCambio();
    } catch {
      setError(t("sin_red"));
    } finally {
      setSincronizando(null);
    }
  }

  return (
    <div className="card">
      <div className="card-title">{t("plantillas.titulo")}</div>
      <p className="prose" style={{ fontSize: 13 }}>
        {t("plantillas.detalle")}
      </p>

      {plantillas.length === 0 ? (
        <p className="empty-note">{t("plantillas.vacio")}</p>
      ) : (
        <div className="neg-lista">
          {plantillas.map((p) => {
            const e = ESTADOS.find((x) => x.clave === p.estado) ?? ESTADOS[0];
            return (
              <div key={p.id} style={{ padding: "10px 0", borderBottom: "1px solid var(--line-soft)" }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                  <strong>{p.nombre}</strong>
                  <span style={{ display: "inline-flex", gap: 8, alignItems: "center" }}>
                    <small style={{ color: e.color }}>{t(`plantillas.estado.${e.clave}`)}</small>
                    {p.estado === "en_revision" && (
                      <button type="button" className="ghost-btn" disabled={sincronizando === p.id} onClick={() => void sincronizar(p.id)} aria-label={t("plantillas.sincronizar")}>
                        <RefreshCw size={13} />
                      </button>
                    )}
                  </span>
                </div>
                <div style={{ color: "var(--muted)", fontSize: 13, whiteSpace: "pre-wrap" }}>{p.cuerpo}</div>
                {p.motivo_rechazo && <small style={{ color: "var(--red)" }}>{t("tarjeta.motivo", { motivo: p.motivo_rechazo })}</small>}
              </div>
            );
          })}
        </div>
      )}

      {error && (
        <p className="neg-error" role="alert">
          {error}
        </p>
      )}

      {!tieneWaba ? (
        <p className="prose" style={{ fontSize: 13, color: "var(--muted)" }}>
          {t("plantillas.sin_cuenta")}
        </p>
      ) : !abierto ? (
        <button type="button" className="ghost-btn" onClick={() => setAbierto(true)}>
          {t("plantillas.crear")}
        </button>
      ) : (
        <form onSubmit={crear} style={{ marginTop: 12 }}>
          <div className="neg-form" style={{ flexDirection: "column", alignItems: "stretch" }}>
            <label className="neg-field">
              <span>{t("contacto.nombre")}</span>
              <input className="neg-input" placeholder={t("plantillas.nombre_ejemplo")} value={nombre} onChange={(e) => setNombre(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, "_"))} required />
              <small style={{ color: "var(--muted)" }}>{t("plantillas.nombre_regla")}</small>
            </label>
            <label className="neg-field">
              <span>{t("plantillas.categoria")}</span>
              <select className="neg-input" value={categoria} onChange={(e) => setCategoria(e.target.value)}>
                <option value="utilidad">{t("plantillas.utilidad")}</option>
                <option value="marketing">{t("plantillas.marketing")}</option>
              </select>
            </label>
            <label className="neg-field">
              <span>{t("responder.mensaje")}</span>
              <textarea
                className="neg-input"
                rows={4}
                maxLength={1024}
                placeholder={t("plantillas.ejemplo_mensaje", { uno: "{{1}}", dos: "{{2}}" })}
                value={cuerpo}
                onChange={(e) => cambiarCuerpo(e.target.value)}
                required
              />
              <small style={{ color: "var(--muted)" }}>{t("plantillas.variables", { uno: "{{1}}", dos: "{{2}}" })}</small>
            </label>
            {Array.from({ length: variables }, (_, i) => (
              <label key={i} className="neg-field">
                <span>{t("plantillas.ejemplo_para", { variable: `{{${i + 1}}}` })}</span>
                <input
                  className="neg-input"
                  value={ejemplos[i] ?? ""}
                  onChange={(e) => setEjemplos((prev) => prev.map((v, j) => (j === i ? e.target.value : v)))}
                  required
                />
              </label>
            ))}
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button type="submit" className="reco-btn" disabled={enviando}>
              {t(enviando ? "plantillas.enviando" : "plantillas.crear_y_mandar")}
            </button>
            <button type="button" className="ghost-btn" onClick={() => setAbierto(false)}>
              {tc("acciones.cancelar")}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
