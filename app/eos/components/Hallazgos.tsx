"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, Info, Lightbulb, TrendingUp } from "lucide-react";
import { useTranslations } from "use-intl";
import type { Anomalia, Severidad } from "@/lib/kpi/anomalias";
import type { BusinessScore } from "@/lib/kpi/score";
import type { Frase } from "@/lib/regional/frases";
import { useFrases } from "./regional/useFrases";
import { useErrores } from "./regional/useErrores";

/**
 * "¿Qué debería preocuparme hoy?"
 *
 * Va arriba de las tarjetas de indicadores porque responde antes: los números
 * son el material, esto es la lectura. Un panel que muestra veinticuatro
 * números y ninguna conclusión deja el trabajo de analista al empresario, que
 * es exactamente lo que EOS existe para no hacerle hacer.
 *
 * Cuando no hay nada que decir, no dice nada. Un "todo en orden" permanente
 * entrena a no leer el bloque, y el día que aparezca algo tampoco se va a leer.
 */

type Causa = { moneda: string; cambio: number; producto: Frase | null; cliente: Frase | null };

type RiesgoNegocio = { tipo: string; frases: Frase[] };

type Respuesta = {
  hallazgos: Anomalia[];
  causas: Causa[];
  periodo: { desde: string; hasta: string };
  con_historia: boolean;
  score: BusinessScore | null;
  aviso_score: Frase | null;
  riesgos_negocio: RiesgoNegocio[];
};

const ICONO: Record<Severidad, typeof AlertTriangle> = {
  critico: AlertTriangle,
  atencion: AlertTriangle,
  oportunidad: TrendingUp,
  info: Info,
};

export default function Hallazgos() {
  const t = useTranslations("indicadores");
  const escribir = useFrases();
  const { delServidor } = useErrores();
  const nombreDe = (d: { id: string; nombre: string }) => {
    const clave = `dimension.${d.id}` as "dimension.caja";
    return t.has(clave) ? t(clave) : d.nombre;
  };
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let vivo = true;

    (async () => {
      try {
        const r = await fetch("/api/kpi/hallazgos", { cache: "no-store" });
        if (!vivo) return;
        if (r.ok) setDatos(await r.json());
      } catch {
        // Silencio a propósito: este bloque es un extra sobre el panel. Si no
        // se puede calcular, no vale la pena mostrar un error donde debería
        // ir una conclusión — las tarjetas de abajo siguen estando.
      } finally {
        if (vivo) setCargando(false);
      }
    })();

    return () => {
      vivo = false;
    };
  }, []);

  if (cargando || !datos) return null;

  const hayCausa = datos.causas.some((c) => c.producto || c.cliente);
  const hayScore = datos.score?.puntaje !== null && datos.score !== null;
  const riesgos = datos.riesgos_negocio ?? [];
  if (datos.hallazgos.length === 0 && !hayCausa && !hayScore && riesgos.length === 0) return null;

  return (
    <section className="card">
      {/* El score va primero y grande: es la respuesta a "¿cómo está mi
          empresa?", que es la pregunta con la que alguien abre el panel. Pero
          nunca solo — al lado va sobre cuántas dimensiones se calculó. */}
      {hayScore && datos.score && (
        <div className="score-caja">
          <div className="score-numero">
            <strong>{datos.score.puntaje}</strong>
            <span>/100</span>
          </div>
          <div className="score-lado">
            <div className="score-titulo">{t("hallazgos.salud")}</div>
            <div className="score-dims">
              {datos.score.dimensiones
                .filter((d) => d.puntaje !== null)
                .map((d) => (
                  <span key={d.id} className="score-dim" title={t("hallazgos.de_cien", { nombre: nombreDe(d), puntaje: d.puntaje ?? 0 })}>
                    {nombreDe(d)} <strong>{d.puntaje}</strong>
                  </span>
                ))}
            </div>
            {datos.aviso_score && <div className="score-aviso">{escribir(datos.aviso_score)}</div>}
            <details className="score-metodo">
              <summary>{t("hallazgos.como")}</summary>
              <p>
                {t.rich("hallazgos.metodo", { b: (x) => <strong>{x}</strong> })}
              </p>
              {datos.score.dimensiones
                .filter((d) => d.puntaje === null)
                .map((d) => (
                  <p key={d.id} className="score-sin">
                    <strong>{nombreDe(d)}:</strong> {delServidor(d.motivo, t("hallazgos.sin_datos"))}
                  </p>
                ))}
            </details>
          </div>
        </div>
      )}

      <div className="card-title">
        {t("hallazgos.encontro", { cantidad: datos.hallazgos.length })}
      </div>

      <ul className="hallazgo-lista">
        {datos.hallazgos.map((h) => {
          const Icono = ICONO[h.severidad];
          return (
            <li key={h.clave} className={`hallazgo is-${h.severidad}`}>
              <Icono className="hallazgo-icono" size={16} />
              <div>
                <strong>{escribir(h.frases.titulo)}</strong>
                <span className="hallazgo-evidencia">{delServidor(h.evidencia, escribir(h.frases.evidencia))}</span>
              </div>
            </li>
          );
        })}
      </ul>

      {hayCausa && (
        <div className="hallazgo-causas">
          <div className="hallazgo-causas-titulo">{t("hallazgos.de_donde")}</div>
          {datos.causas.map((c) => (
            <div key={c.moneda}>
              {c.producto && <p>{escribir(c.producto)}</p>}
              {c.cliente && <p>{escribir(c.cliente)}</p>}
            </div>
          ))}
          {/* Se dice explícitamente que es aritmética y no una causa: quien lee
              esto tiene que saber que EOS no averiguó POR QUÉ bajaron. */}
          <p className="hallazgo-nota">
            <Lightbulb size={12} /> {t("hallazgos.reparto")}
          </p>
        </div>
      )}

      {/*
        Antes esto solo se mandaba por correo (lib/erp/avisar-negocio.ts):
        acá es el mismo cálculo, mostrado donde alguien realmente entra a
        mirar cómo viene el negocio.
      */}
      {riesgos.length > 0 && (
        <div className="hallazgo-causas">
          <div className="hallazgo-causas-titulo">{t("hallazgos.riesgos")}</div>
          <ul className="hallazgo-lista">
            {riesgos.map((r, i) => (
              <li key={`${r.tipo}-${i}`} className="hallazgo is-atencion">
                <AlertTriangle className="hallazgo-icono" size={16} />
                <div>
                  <span className="hallazgo-evidencia">{r.frases.map(escribir).join(" ")}</span>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {!datos.con_historia && (
        <p className="hallazgo-nota">
          {t("hallazgos.sin_historia")}
        </p>
      )}
    </section>
  );
}
