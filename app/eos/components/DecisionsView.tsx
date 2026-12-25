"use client";

import { CalendarDays, Plus, RefreshCw, Scale } from "lucide-react";
import { FormEvent, useCallback, useEffect, useState } from "react";
import { useLocale, useTranslations } from "use-intl";

import { diaConAnio, diaDelMomento } from "@/lib/eos/fecha-corta";
import TextosDeSeccion from "./regional/TextosDeSeccion";
import { esExplicado, useErrores } from "./regional/useErrores";
import { useEscape } from "./useEscape";

type Decision = {
  id: string;
  titulo: string;
  decision: string;
  razon: string | null;
  resultado_esperado: string | null;
  estado: string;
  fecha_decision: string;
  fecha_revision: string | null;
  result_count: number;
  latest_result_type: string | null;
  latest_result_summary: string | null;
  latest_learning: string | null;
};

const emptyDecision = {
  titulo: "",
  decision: "",
  razon: "",
  resultado_esperado: "",
  fecha_revision: "",
};

type Filtro = "todas" | "implementadas" | "curso" | "pendientes";

const FILTROS: Filtro[] = ["todas", "implementadas", "curso", "pendientes"];

const TIPOS = ["positivo", "neutral", "negativo", "inconcluso", "observacion"] as const;

/** Mapea los 5 estados reales de `eos_decisions` a los 3 badges de la maqueta. */
function badgeInfo(item: Decision): {
  cls: string;
  estado: "implementada" | "cancelada" | "curso" | "pendiente";
  dot: string;
  filtro: Filtro;
} {
  if (item.estado === "cerrada")
    return { cls: "done", estado: "implementada", dot: "done", filtro: "implementadas" };
  if (item.estado === "cancelada")
    return { cls: "pending", estado: "cancelada", dot: "pending", filtro: "pendientes" };
  if (item.result_count > 0) return { cls: "progress", estado: "curso", dot: "progress", filtro: "curso" };
  return { cls: "pending", estado: "pendiente", dot: "", filtro: "pendientes" };
}

export default function DecisionsView() {
  return (
    <TextosDeSeccion archivo="aprendizaje">
      <Decisiones />
    </TextosDeSeccion>
  );
}

function Decisiones() {
  const t = useTranslations("aprendizaje");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const { delServidor } = useErrores();
  const enNegrita = (x: React.ReactNode) => <strong>{x}</strong>;
  const nombreDeTipo = (tipo: string | null) => {
    const conocido = TIPOS.find((x) => x === tipo);
    return conocido ? t(`decisiones.tipo.${conocido}`) : (tipo ?? "");
  };
  const [decisions, setDecisions] = useState<Decision[]>([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [showForm, setShowForm] = useState(false);

  useEscape(showForm, () => setShowForm(false));
  const [form, setForm] = useState(emptyDecision);
  const [resultFor, setResultFor] = useState<string | null>(null);
  const [result, setResult] = useState({ tipo: "observacion", resumen: "", aprendizaje: "" });
  const [error, setError] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todas");

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/decisions", { cache: "no-store" });
      const payload = await response.json();
      if (!response.ok) throw new Error(delServidor(payload.error, t("decisiones.no_cargo")));
      setDecisions(payload.decisions ?? []);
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

  async function createDecision(event: FormEvent) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const response = await fetch("/api/decisions", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(form),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(delServidor(payload.error, t("decisiones.no_guardo")));
      setForm(emptyDecision);
      setShowForm(false);
      await load();
    } catch (saveError) {
      setError(esExplicado(saveError) ? saveError.message : t("sin_red"));
    } finally {
      setSaving(false);
    }
  }

  async function createResult(event: FormEvent, decisionId: string) {
    event.preventDefault();
    setSaving(true);
    setError("");
    try {
      const response = await fetch(`/api/decisions/${decisionId}/results`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(result),
      });
      const payload = await response.json();
      if (!response.ok) throw new Error(delServidor(payload.error, t("decisiones.no_guardo_resultado")));
      setResult({ tipo: "observacion", resumen: "", aprendizaje: "" });
      setResultFor(null);
      await load();
    } catch (saveError) {
      setError(esExplicado(saveError) ? saveError.message : t("sin_red"));
    } finally {
      setSaving(false);
    }
  }

  const decisionesVisibles =
    filtro === "todas" ? decisions : decisions.filter((item) => badgeInfo(item).filtro === filtro);

  return (
    <div className="view" id="view-decisiones">
      <div className="page page-in">
        <div className="page-header">
          <div className="page-eyebrow">{t("decisiones.eyebrow")}</div>
          <div className="page-title">{t("decisiones.titulo")}</div>
          <div className="page-sub">{t("decisiones.detalle")}</div>
        </div>

        <div className="chip-row">
          {FILTROS.map((f) => (
            <button
              key={f}
              type="button"
              className={`chip ${filtro === f ? "active" : ""}`}
              onClick={() => setFiltro(f)}
            >
              {t(`decisiones.filtro.${f}`)}
            </button>
          ))}
        </div>

        <div className="chip-row">
          <button type="button" className="chip" onClick={() => void load()} disabled={loading}>
            <RefreshCw size={12} className={loading ? "spin" : ""} />
            {tc("acciones.actualizar")}
          </button>
          <button type="button" className="chip" onClick={() => setShowForm((v) => !v)}>
            <Plus size={12} />
            {t("decisiones.nueva")}
          </button>
        </div>

        {showForm && (
          <form className="card" onSubmit={createDecision} style={{ marginBottom: 14 }}>
            <div className="card-title">{t("decisiones.registrar")}</div>
            <div className="decision-form-grid">
              <label className="decision-field">
                <span>{t("decisiones.campo_titulo")}</span>
                <input
                  required
                  value={form.titulo}
                  onChange={(e) => setForm({ ...form, titulo: e.target.value })}
                  placeholder={t("decisiones.titulo_ejemplo")}
                />
              </label>
              <label className="decision-field">
                <span>{t("decisiones.revision")}</span>
                <input type="date" value={form.fecha_revision} onChange={(e) => setForm({ ...form, fecha_revision: e.target.value })} />
              </label>
              <label className="decision-field decision-field-wide">
                <span>{t("decisiones.decision")}</span>
                <textarea
                  required
                  value={form.decision}
                  onChange={(e) => setForm({ ...form, decision: e.target.value })}
                  placeholder={t("decisiones.decision_ejemplo")}
                />
              </label>
              <label className="decision-field">
                <span>{t("decisiones.razon")}</span>
                <textarea value={form.razon} onChange={(e) => setForm({ ...form, razon: e.target.value })} placeholder={t("decisiones.razon_ejemplo")} />
              </label>
              <label className="decision-field">
                <span>{t("decisiones.esperado")}</span>
                <textarea
                  value={form.resultado_esperado}
                  onChange={(e) => setForm({ ...form, resultado_esperado: e.target.value })}
                  placeholder={t("decisiones.esperado_ejemplo")}
                />
              </label>
            </div>
            <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, marginTop: 16 }}>
              <button type="button" className="chip" onClick={() => setShowForm(false)}>
                {tc("acciones.cancelar")}
              </button>
              <button type="submit" className="reco-btn" disabled={saving}>
                {saving ? tc("acciones.guardando") : t("decisiones.guardar")}
              </button>
            </div>
          </form>
        )}

        {error && (
          <div className="card" style={{ borderColor: "var(--red)", color: "var(--red)", marginBottom: 14 }}>
            {error}
          </div>
        )}

        {loading ? (
          <div className="card empty-note">{t("decisiones.cargando")}</div>
        ) : decisions.length === 0 ? (
          <div className="card" style={{ textAlign: "center" }}>
            <Scale size={26} style={{ margin: "0 auto 10px", color: "var(--blue)" }} />
            <strong>{t("decisiones.vacio")}</strong>
            <p className="empty-note" style={{ marginTop: 6 }}>
              {t("decisiones.vacio_detalle")}
            </p>
          </div>
        ) : decisionesVisibles.length === 0 ? (
          <div className="card" style={{ textAlign: "center" }}>
            <p className="empty-note">{t("decisiones.sin_categoria")}</p>
          </div>
        ) : (
          <div className="timeline">
            {decisionesVisibles.map((item) => {
              const badge = badgeInfo(item);
              return (
                <div className="tl-item" key={item.id}>
                  <div className={`tl-dot ${badge.dot}`} />
                  <div className="tl-card">
                    <div className="tl-date">
                      <CalendarDays size={11} style={{ display: "inline", marginRight: 4, verticalAlign: -2 }} />
                      {diaConAnio(diaDelMomento(item.fecha_decision ?? ""), idioma)}
                    </div>
                    <div className="tl-title">{item.titulo}</div>
                    <div className="tl-outcome">{item.decision}</div>

                    {item.razon && (
                      <div className="tl-outcome">
                        {t.rich("decisiones.criterio", { texto: item.razon, b: enNegrita })}
                      </div>
                    )}
                    {item.resultado_esperado && (
                      <div className="tl-outcome">
                        {t.rich("decisiones.se_esperaba", { texto: item.resultado_esperado, b: enNegrita })}
                      </div>
                    )}
                    {item.latest_result_summary && (
                      <div className="tl-outcome">
                        {t.rich("decisiones.ultimo", {
                          tipo: nombreDeTipo(item.latest_result_type),
                          texto: item.latest_result_summary,
                          b: enNegrita,
                        })}
                        {item.latest_learning && (
                          <div>{t("decisiones.aprendizaje", { texto: item.latest_learning })}</div>
                        )}
                      </div>
                    )}

                    <span className={`badge ${badge.cls}`}>{t(`decisiones.estado.${badge.estado}`)}</span>

                    {resultFor === item.id ? (
                      <form className="decision-result-form" onSubmit={(event) => createResult(event, item.id)}>
                        <select value={result.tipo} onChange={(e) => setResult({ ...result, tipo: e.target.value })}>
                          {TIPOS.map((tipo) => (
                            <option key={tipo} value={tipo}>
                              {nombreDeTipo(tipo)}
                            </option>
                          ))}
                        </select>
                        <input
                          required
                          value={result.resumen}
                          onChange={(e) => setResult({ ...result, resumen: e.target.value })}
                          placeholder={t("decisiones.que_ocurrio")}
                        />
                        <input
                          value={result.aprendizaje}
                          onChange={(e) => setResult({ ...result, aprendizaje: e.target.value })}
                          placeholder={t("decisiones.que_aprendimos")}
                        />
                        <button type="submit" className="reco-btn" disabled={saving}>
                          {t("decisiones.registrar_resultado")}
                        </button>
                      </form>
                    ) : (
                      <button type="button" className="reco-btn" style={{ marginTop: 12 }} onClick={() => setResultFor(item.id)}>
                        <Plus size={12} style={{ display: "inline", marginRight: 4, verticalAlign: -2 }} />
                        {t("decisiones.agregar_resultado")}
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      <style jsx>{`
        .decision-form-grid {
          display: grid;
          grid-template-columns: 1fr 1fr;
          gap: 14px;
          margin-top: 14px;
        }
        .decision-field {
          display: grid;
          gap: 6px;
          font-size: 12px;
          font-weight: 700;
          color: var(--muted);
        }
        .decision-field-wide {
          grid-column: 1 / -1;
        }
        .decision-field :global(input),
        .decision-field :global(textarea) {
          box-sizing: border-box;
          width: 100%;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--line-soft);
          color: var(--ink);
          padding: 10px 12px;
          font: inherit;
        }
        .decision-field :global(textarea) {
          min-height: 70px;
          resize: vertical;
        }
        .decision-result-form {
          display: grid;
          grid-template-columns: 130px 1.3fr 1fr auto;
          gap: 8px;
          margin-top: 12px;
        }
        .decision-result-form :global(input),
        .decision-result-form :global(select) {
          box-sizing: border-box;
          border: 1px solid var(--line);
          border-radius: 10px;
          background: var(--line-soft);
          padding: 8px 10px;
          font: inherit;
        }
        .spin {
          animation: spin 800ms linear infinite;
        }
        @keyframes spin {
          to {
            transform: rotate(360deg);
          }
        }
        @media (max-width: 700px) {
          .decision-form-grid {
            grid-template-columns: 1fr;
          }
          .decision-field-wide {
            grid-column: auto;
          }
          .decision-result-form {
            grid-template-columns: 1fr;
          }
        }
      `}</style>
    </div>
  );
}
