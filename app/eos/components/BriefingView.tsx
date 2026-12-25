"use client";

import { useEffect, useState } from "react";
import { RefreshCw, Target } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import { diaCompleto } from "@/lib/eos/fecha-corta";
import { enumerar } from "@/lib/regional/idiomas";
import type { Briefing } from "../types/briefing";
import BriefingCorreoToggle from "./BriefingCorreoToggle";
import AvisosRiesgoCorreoToggle from "./AvisosRiesgoCorreoToggle";
import { useEtiquetaEspacio } from "./EspacioContext";
import TextosDeSeccion from "./regional/TextosDeSeccion";

type DecisionSummary = {
  id: string;
  titulo: string;
  estado: string;
  result_count: number;
};

type BriefingViewProps = {
  briefing: Briefing;
  loading?: boolean;
  refreshing?: boolean;
  error?: string | null;
  isStale?: boolean;
  historyCount?: number;
  onRefresh?: () => void;
  onGoToDecisions?: () => void;
};

export default function BriefingView(props: BriefingViewProps) {
  return (
    <TextosDeSeccion archivo="aprendizaje">
      <Resumen {...props} />
    </TextosDeSeccion>
  );
}

function Resumen({
  briefing,
  loading = false,
  refreshing = false,
  error,
  isStale = false,
  historyCount = 0,
  onRefresh,
  onGoToDecisions,
}: BriefingViewProps) {
  const t = useTranslations("aprendizaje");
  const idioma = useLocale();
  const etiquetaEspacio = useEtiquetaEspacio();
  const briefingDate = briefing.briefing_date ? diaCompleto(briefing.briefing_date, idioma) : "";

  const [decisiones, setDecisiones] = useState<DecisionSummary[] | null>(null);

  useEffect(() => {
    let activo = true;

    fetch("/api/decisions", { cache: "no-store" })
      .then((res) => res.json())
      .then((payload) => {
        if (activo) setDecisiones(payload.decisions ?? []);
      })
      .catch(() => {
        if (activo) setDecisiones([]);
      });

    return () => {
      activo = false;
    };
  }, []);

  const pendientes = (decisiones ?? []).filter(
    (d) => d.result_count === 0 && d.estado !== "cerrada" && d.estado !== "cancelada",
  );

  return (
    <div className="view" id="view-briefing">
      <div className="page page-in">
        <div className="page-header">
          <div className="page-eyebrow">{t("briefing.eyebrow", { espacio: etiquetaEspacio })}</div>
          <div className="page-title">{briefing.saludo || t("briefing.resumen_ejecutivo")}</div>
          <div className="page-sub">
            {[
              briefingDate || t(loading ? "briefing.preparando" : "briefing.sin_hoy"),
              isStale && t("briefing.desactualizado"),
              historyCount > 1 && t("briefing.recientes", { cantidad: historyCount }),
            ]
              .filter(Boolean)
              .join(" · ")}
          </div>
        </div>

        {onRefresh && (
          <div className="chip-row">
            <button
              type="button"
              className="chip"
              onClick={onRefresh}
              disabled={refreshing}
              style={{ display: "inline-flex", alignItems: "center", gap: 6, cursor: refreshing ? "wait" : "pointer" }}
            >
              <RefreshCw size={12} className={refreshing ? "spin" : ""} />
              {t(refreshing ? "briefing.actualizando" : "briefing.actualizar")}
            </button>
          </div>
        )}

        {error && (
          <div className="card" style={{ borderColor: "var(--amber)", color: "var(--amber)", marginBottom: 14 }}>
            {error}
          </div>
        )}

        <div className="card">
          <div className="card-title">{t("briefing.del_dia")}</div>
          <div className="prose">{briefing.resumen}</div>
          {briefing.enfoque_dia && (
            <div className="prose" style={{ marginTop: 10, fontWeight: 600 }}>
              <Target size={14} style={{ display: "inline", marginRight: 6, verticalAlign: -2 }} />
              {t("briefing.foco", { foco: briefing.enfoque_dia })}
            </div>
          )}
        </div>

        <BriefingCorreoToggle />
        <AvisosRiesgoCorreoToggle />

        <div className="card">
          <div className="card-title">{t("briefing.pendientes")}</div>
          {decisiones === null ? (
            <p className="empty-note">{t("briefing.cargando")}</p>
          ) : pendientes.length === 0 ? (
            <p className="prose">{t("briefing.sin_pendientes")}</p>
          ) : (
            <p className="prose">
              {t("briefing.esperan", {
                cantidad: pendientes.length,
                titulos:
                  pendientes.length > 3
                    ? pendientes
                        .slice(0, 3)
                        .map((d) => `"${d.titulo}"`)
                        .join(", ")
                    : enumerar(
                        pendientes.map((d) => `"${d.titulo}"`),
                        idioma,
                      ),
                mas: Math.max(0, pendientes.length - 3),
              })}{" "}
              {onGoToDecisions ? (
                <button
                  type="button"
                  onClick={onGoToDecisions}
                  style={{ color: "var(--blue)", fontWeight: 700, background: "none", border: "none", cursor: "pointer", padding: 0 }}
                >
                  {t("briefing.revisalas")}
                </button>
              ) : (
                t("briefing.revisalas")
              )}
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
