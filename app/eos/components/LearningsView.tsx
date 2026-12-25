"use client";

import { BrainCircuit, RefreshCw, TrendingDown, TrendingUp } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "use-intl";

import { diaConAnio, diaDelMomento } from "@/lib/eos/fecha-corta";
import { useFormato } from "./regional/ProveedorRegional";
import TextosDeSeccion from "./regional/TextosDeSeccion";
import { esExplicado, useErrores } from "./regional/useErrores";
type Learning = {
  id: string;
  categoria: string;
  patron: string;
  recomendacion: string;
  /** Lo que EOS había escrito antes de que el usuario lo corrigiera. */
  recomendacion_original: string | null;
  tendencia: "positiva" | "neutral" | "negativa" | "mixta";
  confianza: number;
  evidence_count: number;
  positive_count: number;
  negative_count: number;
  last_observed_at: string | null;
  estado: "activo" | "descartado" | "en_revision";
  corregido_en: string | null;
  descartado_en: string | null;
  descartado_motivo: string | null;
};

type Accion = "corregir" | "descartar" | "restaurar" | "eliminar";

type Summary = {
  evidence_count: number;
  positive_count: number;
  negative_count: number;
  neutral_count: number;
  evidence_type_count: number;
  eligible: boolean;
  active_learnings: number;
  average_confidence: number | null;
  latest_learning_at: string | null;
};

const emptySummary: Summary = {
  evidence_count: 0,
  positive_count: 0,
  negative_count: 0,
  neutral_count: 0,
  evidence_type_count: 0,
  eligible: false,
  active_learnings: 0,
  average_confidence: null,
  latest_learning_at: null,
};

function trendIcon(tendencia: Learning["tendencia"]) {
  if (tendencia === "positiva") return <TrendingUp size={17} />;
  if (tendencia === "negativa") return <TrendingDown size={17} />;
  return <BrainCircuit size={17} />;
}

export default function LearningsView() {
  return (
    <TextosDeSeccion archivo="aprendizaje">
      <Aprendizajes />
    </TextosDeSeccion>
  );
}

function Aprendizajes() {
  const t = useTranslations("aprendizaje");
  const tc = useTranslations("common");
  const { porcentaje } = useFormato();
  const { delServidor } = useErrores();
  const [summary, setSummary] = useState<Summary>(emptySummary);
  const [learnings, setLearnings] = useState<Learning[]>([]);
  const [minimumEvidence, setMinimumEvidence] = useState(3);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  /** Cuál se está corrigiendo, y con qué texto. */
  const [corrigiendo, setCorrigiendo] = useState<string | null>(null);
  const [borrador, setBorrador] = useState("");
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [verDescartados, setVerDescartados] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");

    try {
      const response = await fetch("/api/learnings", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(delServidor(payload.error, t("patrones.no_cargo")));
      setSummary(payload.summary ?? emptySummary);
      setLearnings(payload.learnings ?? []);
      setMinimumEvidence(payload.minimum_evidence ?? 3);
    } catch (loadError) {
      setError(esExplicado(loadError) ? loadError.message : t("sin_red"));
    } finally {
      setLoading(false);
    }
  }, [t, delServidor]);

  useEffect(() => {
    const timeout = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timeout);
  }, [load]);

  /**
   * Eliminar pregunta; las otras tres no.
   *
   * Descartar, restaurar y corregir se deshacen con un clic, así que pedir
   * confirmación para ellas sería ruido que entrena a apretar "sí" sin leer —
   * y entonces la confirmación que SÍ importa tampoco se lee.
   */
  async function accionar(learning: Learning, accion: Accion, texto?: string) {
    if (accion === "eliminar") {
      const seguro = window.confirm(t("patrones.confirmar", { patron: learning.patron }));

      if (!seguro) return;
    }

    setOcupado(learning.id);
    setError("");

    try {
      const respuesta = await fetch("/api/learnings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: learning.id, accion, texto: texto ?? null }),
      });

      const payload = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(delServidor(payload?.error, t("patrones.no_guardo")));

      setCorrigiendo(null);
      setBorrador("");
      await load();
    } catch (fallo) {
      setError(esExplicado(fallo) ? fallo.message : t("sin_red"));
    } finally {
      setOcupado(null);
    }
  }

  const activos = learnings.filter((l) => l.estado !== "descartado");
  const descartados = learnings.filter((l) => l.estado === "descartado");

  const progress = Math.min(100, Math.round((summary.evidence_count / minimumEvidence) * 100));

  return (
    <div className="view" id="view-aprendizajes">
      <div className="page page-in">
        <div className="page-header">
          <div className="page-eyebrow">{t("patrones.eyebrow")}</div>
          <div className="page-title">{t("patrones.titulo")}</div>
          <div className="page-sub">{t("patrones.detalle")}</div>
        </div>

        <div className="chip-row">
          <button
            type="button"
            className="chip"
            onClick={() => void load()}
            disabled={loading}
            style={{ display: "inline-flex", alignItems: "center", gap: 6 }}
          >
            <RefreshCw size={12} className={loading ? "learn-spin" : ""} />
            {loading ? t("patrones.actualizando") : tc("acciones.actualizar")}
          </button>
        </div>

        <div className="kpi-grid">
          <div className="kpi-card">
            <div className="l">{t("patrones.aprendidos")}</div>
            <div className="v">{summary.active_learnings}</div>
          </div>
          <div className="kpi-card">
            <div className="l">{t("patrones.validas")}</div>
            <div className="v">{summary.evidence_count}</div>
          </div>
          <div className="kpi-card">
            <div className="l">{t("patrones.confianza_media")}</div>
            <div className="v">{summary.average_confidence === null ? "—" : porcentaje(Number(summary.average_confidence) * 100, 0)}</div>
          </div>
          <div className="kpi-card">
            <div className="l">{t("patrones.tipos")}</div>
            <div className="v">{summary.evidence_type_count}</div>
          </div>
        </div>

        {error && (
          <div className="card" style={{ borderColor: "var(--red)", color: "var(--red)" }}>
            {error}
          </div>
        )}

        {!loading && !summary.eligible && (
          <div className="card">
            <div className="card-title">{t("patrones.recopilando")}</div>
            <p className="prose">
              {t("patrones.faltan", { minimo: minimumEvidence, hay: summary.evidence_count })}
            </p>
            <div className="usage-bar" style={{ marginTop: 14 }}>
              <div className="usage-fill" style={{ width: `${progress}%` }} />
            </div>
            <div className="usage-text">
              {t("patrones.avance", { hay: summary.evidence_count, minimo: minimumEvidence })}
            </div>
          </div>
        )}

        {activos.length > 0 && (
          <div className="pattern-grid">
            {activos.map((learning) => (
              <Patron
                key={learning.id}
                learning={learning}
                ocupado={ocupado === learning.id}
                corrigiendo={corrigiendo === learning.id}
                borrador={borrador}
                onBorrador={setBorrador}
                onCorregir={() => {
                  setCorrigiendo(learning.id);
                  setBorrador(learning.recomendacion ?? "");
                }}
                onCancelar={() => {
                  setCorrigiendo(null);
                  setBorrador("");
                }}
                onAccion={(accion, texto) => void accionar(learning, accion, texto)}
              />
            ))}
          </div>
        )}

        {/*
          Los descartados no desaparecen: quedan acá, plegados. Descartar sin
          poder deshacer no es una opción, es un borrado disfrazado.
        */}
        {descartados.length > 0 && (
          <div className="card" style={{ marginTop: 16 }}>
            <button
              type="button"
              className="chip"
              onClick={() => setVerDescartados((v) => !v)}
            >
              {t("patrones.descartados", { viendo: verDescartados ? "si" : "no", cantidad: descartados.length })}
            </button>

            {verDescartados && (
              <div className="pattern-grid" style={{ marginTop: 14 }}>
                {descartados.map((learning) => (
                  <Patron
                    key={learning.id}
                    learning={learning}
                    ocupado={ocupado === learning.id}
                    corrigiendo={false}
                    borrador=""
                    onBorrador={() => {}}
                    onCorregir={() => {}}
                    onCancelar={() => {}}
                    onAccion={(accion, texto) => void accionar(learning, accion, texto)}
                  />
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <style jsx>{`
        .learn-spin {
          animation: spin 800ms linear infinite;
        }
        @keyframes spin {
          to {
            transform: rotate(360deg);
          }
        }
      `}</style>
    </div>
  );
}

/**
 * Un patrón, con lo que EOS concluyó y qué puede hacer el usuario al respecto.
 *
 * La recomendación se muestra —antes no se mostraba, solo el patrón— porque es
 * la parte que EOS efectivamente usa al contestar. Discutir una conclusión que
 * no se ve es imposible.
 */
function Patron({
  learning,
  ocupado,
  corrigiendo,
  borrador,
  onBorrador,
  onCorregir,
  onCancelar,
  onAccion,
}: {
  learning: Learning;
  ocupado: boolean;
  corrigiendo: boolean;
  borrador: string;
  onBorrador: (texto: string) => void;
  onCorregir: () => void;
  onCancelar: () => void;
  onAccion: (accion: Accion, texto?: string) => void;
}) {
  const t = useTranslations("aprendizaje");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { porcentaje } = useFormato();
  const fecha = (iso: string) => diaConAnio(diaDelMomento(iso), idioma);
  const descartado = learning.estado === "descartado";
  const confianza = Math.round(Number(learning.confianza) * 100);

  return (
    <div className={`pattern-card${descartado ? " pattern-card-descartado" : ""}`}>
      <div className="pattern-ic">{trendIcon(learning.tendencia)}</div>
      <div className="pattern-title">{learning.patron}</div>

      {learning.recomendacion && !corrigiendo && (
        <p className="pattern-reco">
          {learning.recomendacion}
          {learning.corregido_en && (
            <span className="pattern-corregido"> · {t("patrones.corregido")}</span>
          )}
        </p>
      )}

      {corrigiendo && (
        <div className="pattern-editor">
          <label htmlFor={`corregir-${learning.id}`}>
            {t("patrones.escribilo")}
          </label>
          <textarea
            id={`corregir-${learning.id}`}
            value={borrador}
            onChange={(e) => onBorrador(e.target.value)}
            rows={3}
            maxLength={1000}
          />
          <div className="chip-row">
            <button
              type="button"
              className="reco-btn"
              disabled={ocupado || borrador.trim().length === 0}
              onClick={() => onAccion("corregir", borrador)}
            >
              {ocupado ? tc("acciones.guardando") : tc("acciones.guardar")}
            </button>
            <button type="button" className="chip" onClick={onCancelar} disabled={ocupado}>
              {tc("acciones.cancelar")}
            </button>
          </div>
        </div>
      )}

      <div className="conf-row">
        <span className="conf-label">{t("patrones.confianza", { porcentaje: porcentaje(confianza, 0) })}</span>
        <div className="conf-bar">
          <div className="conf-fill" style={{ width: `${confianza}%` }} />
        </div>
      </div>

      <div className="pattern-meta">
        {t("patrones.evidencias", {
          cantidad: learning.evidence_count,
          positivas: learning.positive_count,
          negativas: learning.negative_count,
        })}
        {learning.last_observed_at
          ? ` · ${t("patrones.observado", { fecha: fecha(learning.last_observed_at) })}`
          : ""}
      </div>

      {descartado ? (
        <div className="chip-row pattern-acciones">
          <span className="pattern-meta">
            {learning.descartado_en
              ? t("patrones.descartado_el", { fecha: fecha(learning.descartado_en) })
              : t("patrones.descartado")}
            {learning.descartado_motivo ? ` · ${learning.descartado_motivo}` : ""}
          </span>
          <button
            type="button"
            className="chip"
            disabled={ocupado}
            onClick={() => onAccion("restaurar")}
          >
            {t("patrones.restaurar")}
          </button>
          <button
            type="button"
            className="chip pattern-eliminar"
            disabled={ocupado}
            onClick={() => onAccion("eliminar")}
          >
            {t("patrones.eliminar")}
          </button>
        </div>
      ) : (
        !corrigiendo && (
          <div className="chip-row pattern-acciones">
            <button type="button" className="chip" disabled={ocupado} onClick={onCorregir}>
              {t("patrones.no_es_asi")}
            </button>
            <button
              type="button"
              className="chip"
              disabled={ocupado}
              onClick={() => onAccion("descartar")}
            >
              {t("patrones.no_representa")}
            </button>
          </div>
        )
      )}
    </div>
  );
}
