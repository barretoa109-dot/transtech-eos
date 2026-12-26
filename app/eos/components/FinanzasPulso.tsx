"use client";

import { useCallback, useEffect, useState } from "react";
import { Activity, Sparkles } from "lucide-react";

import { useLocale, useTranslations } from "use-intl";

import { diaYMes } from "@/lib/eos/fecha-corta";
import type { Textos } from "@/lib/regional/textos";
import { leerMonto, type MonedaRapida } from "@/lib/finanzas/gastoRapido";

import type { Frase, Motivos } from "@/lib/regional/frases";
import { useFormato } from "./regional/ProveedorRegional";
import { useFrases } from "./regional/useFrases";
import { useErrores } from "./regional/useErrores";
import { useNombreKPI } from "./useKPI";

type Indicador = {
  id: string;
  nombre: string;
  unidad: "moneda" | "porcentaje" | "cantidad" | "dias" | "ratio";
  valor: number | null;
  anterior: number | null;
  variacion: number | null;
  tendencia: "sube" | "baja" | "estable" | "desconocida";
  estado: "bien" | "atencion" | "alerta" | "sin_datos";
  falta: string | null;
};

type Hallazgo = {
  clave: string;
  indicador: string;
  severidad: "critico" | "atencion" | "oportunidad" | "info";
  clase: "hecho" | "hipotesis" | "estimacion";
  evidencia: string;
  frases: { titulo: Frase; evidencia: Frase };
};

type Salud = {
  puntaje: number | null;
  antes: number | null;
  cobertura: number;
  aviso: Frase | null;
  dimensiones: { id: string; nombre: string; puntaje: number | null; motivo: string | null }[];
  cambio: { id: keyof Textos["finanzas"]["pulso"]["dimension"]; dimension: string; antes: number; ahora: number; cambio: number }[];
};

type Consecuencia = { frases: { titulo: Frase; detalle: Frase }; gravedad: "impide" | "advierte" | "informa" };

type Escenario = {
  monto: number;
  cuotas: number;
  sale_ahora: number;
  disponible_despues: number;
  veredicto: "entra" | "entra_justo" | "no_entra";
  consecuencias: Consecuencia[];
  hasta_cuanto: number;
  cuando_si: string | null;
  confianza: Motivos;
};

type Respuesta = {
  configurado?: boolean;
  moneda?: string;
  indicadores?: Indicador[];
  hallazgos?: Hallazgo[];
  salud?: Salud;
};

/**
 * "¿Cómo estoy?", "¿qué cambió?" y "¿puedo comprar esto?".
 *
 * ============================================================
 * EL NÚMERO NUNCA VA SOLO
 * ============================================================
 *
 * Un puntaje sin explicación es una opinión disfrazada de medición. Acá el
 * puntaje viene siempre con dos cosas: qué dimensiones lo movieron desde la
 * última vez, y sobre cuántas se calculó.
 *
 * ============================================================
 * CINCO HALLAZGOS, NO VEINTE
 * ============================================================
 *
 * Vienen ordenados por impacto × urgencia × confianza desde
 * `lib/kpi/anomalias.ts` —el mismo detector que usa el negocio— y cada uno
 * trae su evidencia. Una lista de veinte anomalías es una lista que nadie lee,
 * y entonces las tres que importaban se pierden con las otras diecisiete.
 *
 * ============================================================
 * EL ESCENARIO NO ESCRIBE NADA
 * ============================================================
 *
 * Preguntar "¿puedo comprar una notebook?" no puede dejar rastro de una
 * notebook que nadie compró. El POST calcula sobre una copia del estado.
 */
export default function FinanzasPulso({
  moneda = "PYG",
  conEscenario = true,
}: {
  moneda?: string;
  /**
   * Personal muestra "¿Puedo comprarlo?" en su propia subpestaña
   * (`FinanzasPuedoComprar`): escondido al pie de esta tarjeta, quien venía
   * a preguntar eso no lo encontraba.
   */
  conEscenario?: boolean;
}) {
  const t = useTranslations("finanzas.pulso");
  const formato = useFormato();
  const frasear = useFrases();
  const nombreDe = useNombreKPI();
  const { delServidor } = useErrores();
  const [datos, setDatos] = useState<Respuesta | null>(null);

  const cargar = useCallback(() => {
    return fetch("/api/finanzas/pulso", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("fallo"))))
      .then(setDatos)
      .catch(() => setDatos(null));
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (!datos || datos.configurado === false) return null;

  /** Cada indicador en su unidad. Un porcentaje escrito como plata no se entiende. */
  function escribir(i: Indicador): string {
    if (i.valor === null) return "—";

    switch (i.unidad) {
      case "moneda":
        return formato.dinero(i.valor, moneda);
      case "porcentaje":
        return formato.porcentaje(i.valor, 1);
      case "dias":
        return t("dias", { dias: i.valor });
      default:
        return formato.numero(i.valor, 2);
    }
  }

  const salud = datos.salud;
  const hallazgos = datos.hallazgos ?? [];
  const indicadores = (datos.indicadores ?? []).filter((i) => i.valor !== null);

  return (
    <div className="card fin-card">
      <div className="fin-head">
        <span
          className={`fin-badge ${
            hallazgos.some((h) => h.severidad === "critico")
              ? "fin-badge-accion"
              : hallazgos.length > 0
                ? "fin-badge-atencion"
                : "fin-badge-seguro"
          }`}
        >
          <Activity size={14} />
          {t("titulo")}
        </span>
      </div>

      {/* La conclusión: el puntaje y por qué se movió. */}
      {salud?.puntaje !== null && salud !== undefined && (
        <>
          <div style={{ marginTop: 6, marginBottom: 10 }}>
            <div style={{ fontSize: 26, fontWeight: 600, letterSpacing: "-0.02em" }}>
              {salud.puntaje}
              <span style={{ fontSize: 15, opacity: 0.5 }}> / 100</span>
              {salud.antes !== null && salud.antes !== salud.puntaje && (
                <span style={{ fontSize: 14, opacity: 0.7, marginLeft: 8 }}>
                  {(salud.puntaje ?? 0) > salud.antes ? "▲" : "▼"} {t("desde", { antes: String(salud.antes) })}
                </span>
              )}
            </div>
          </div>

          {/* Qué cambió, dimensión por dimensión. Lo que más pesó, primero. */}
          {salud.cambio.length > 0 && (
            <p className="prose" style={{ fontSize: 13, marginBottom: 10 }}>
              {t.rich("cambio", {
                c: () =>
                  salud.cambio.slice(0, 2).map((c, i) => (
                    <span key={c.dimension}>
                      {i > 0 && ` ${t("y")} `}
                      {t.rich(c.cambio > 0 ? "mejoro" : "empeoro", {
                        dimension: t(`dimension.${c.id}`).toLowerCase(),
                        antes: String(c.antes),
                        ahora: String(c.ahora),
                        b: (x) => <strong>{x}</strong>,
                      })}
                    </span>
                  )),
              })}
            </p>
          )}

          {salud.aviso && (
            <p className="prose" style={{ fontSize: 12, opacity: 0.65, marginBottom: 10 }}>
              {frasear(salud.aviso)}
            </p>
          )}
        </>
      )}

      {/* Los hallazgos, con su evidencia. */}
      {hallazgos.length > 0 ? (
        <div className="fin-rows">
          {hallazgos.map((h) => (
            <div className="fin-row" key={h.clave} style={{ alignItems: "flex-start" }}>
              <span className="fin-row-label" style={{ flex: 1 }}>
                <strong>{frasear(h.frases.titulo)}</strong>
                <span className="prose" style={{ display: "block", fontSize: 12, opacity: 0.7 }}>
                  {delServidor(h.evidencia, frasear(h.frases.evidencia))}
                </span>
              </span>
              <span
                className={`fin-badge ${
                  h.severidad === "critico"
                    ? "fin-badge-accion"
                    : h.severidad === "atencion"
                      ? "fin-badge-atencion"
                      : "fin-badge-neutral"
                }`}
                style={{ flexShrink: 0 }}
              >
                {t(
                  h.severidad === "critico"
                    ? "severidad.critico"
                    : h.severidad === "atencion"
                      ? "severidad.atencion"
                      : "severidad.dato",
                )}
              </span>
            </div>
          ))}
        </div>
      ) : (
        <p className="prose" style={{ fontSize: 14 }}>
          {t("nada")}
        </p>
      )}

      {/* Los indicadores, chicos y abajo: son el respaldo, no la conclusión. */}
      {indicadores.length > 0 && (
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            marginTop: 12,
            paddingTop: 10,
            borderTop: "1px solid var(--line-soft)",
          }}
        >
          {indicadores.map((i) => (
            <div key={i.id} style={{ minWidth: 110 }}>
              <div className="prose" style={{ fontSize: 11, opacity: 0.65 }}>
                {nombreDe(i.id, i.nombre)}
              </div>
              <div style={{ fontSize: 15, fontWeight: 600 }}>
                {escribir(i)}
                {i.variacion !== null && i.variacion !== 0 && (
                  <span style={{ fontSize: 11, opacity: 0.6, marginLeft: 4 }}>
                    {i.variacion > 0 ? "▲" : "▼"}
                  </span>
                )}
              </div>
            </div>
          ))}
        </div>
      )}

      {conEscenario && <Escenario moneda={moneda} />}
    </div>
  );
}

/** "¿Puedo comprar esto?" en su propia tarjeta. Es el mismo cálculo y no toca ningún dato. */
export function FinanzasPuedoComprar({ moneda = "PYG" }: { moneda?: string }) {
  const t = useTranslations("finanzas.comprar");
  return (
    <div className="card fin-card">
      <div className="fin-head">
        <span className="fin-badge fin-badge-neutral">
          <Sparkles size={14} />
          {t("titulo")}
        </span>
      </div>
      <Escenario moneda={moneda} />
    </div>
  );
}

const CUOTAS = [1, 3, 6, 12, 18];

/** "¿Puedo comprar esto?" — el cálculo completo, sin tocar ningún dato. */
function Escenario({ moneda }: { moneda: string }) {
  const t = useTranslations("finanzas.comprar");
  const idioma = useLocale();
  const formato = useFormato();
  const { delServidor } = useErrores();
  const frasear = useFrases();
  const [monto, setMonto] = useState("");
  const [cuotas, setCuotas] = useState("1");
  const [resultado, setResultado] = useState<Escenario | null>(null);
  const [calculando, setCalculando] = useState(false);
  const [error, setError] = useState("");

  const fmt = (n: number) => formato.dinero(n, moneda);

  async function preguntar() {
    // "1.500.000" y "300 mil" se leen igual que en el alta rápida de gastos.
    // Y en la moneda de la pregunta: "100 usd" sobre un saldo en guaraníes no se compara.
    const leido = leerMonto(monto, moneda as MonedaRapida);
    if (!leido || leido.moneda !== moneda) {
      setResultado(null);
      setError(t("ilegible", { ejemplo: formato.numero(1500000) }));
      return;
    }

    setCalculando(true);
    setError("");

    try {
      const res = await fetch("/api/finanzas/pulso", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          monto: leido.monto,
          cuotas: Number(cuotas) || 1,
        }),
      });

      const cuerpo = (await res.json()) as { escenario?: Escenario; error?: string };

      if (!res.ok || !cuerpo.escenario) {
        setError(delServidor(cuerpo.error, t("no_calculo")));
        return;
      }

      setResultado(cuerpo.escenario);
    } catch {
      setError(t("no_calculo"));
    } finally {
      setCalculando(false);
    }
  }

  return (
    <div style={{ marginTop: 14, paddingTop: 12, borderTop: "1px solid var(--line-soft)" }}>
      <p className="prose" style={{ fontSize: 13, marginBottom: 8 }}>
        <Sparkles size={13} style={{ display: "inline", marginRight: 5, verticalAlign: -1 }} />
        {t("explica")}
      </p>

      <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
        <input
          type="text"
          inputMode="numeric"
          value={monto}
          onChange={(e) => setMonto(e.target.value)}
          placeholder={t("cuanto")}
          aria-label={t("cuanto_gastar")}
          style={{ ...campo(0), flex: 1, minWidth: 110 }}
        />
        <select
          value={cuotas}
          onChange={(e) => setCuotas(e.target.value)}
          style={campo(120)}
          aria-label={t("en_cuantas")}
        >
          {CUOTAS.map((c) => (
            <option key={c} value={c}>
              {t("cuotas", { cuotas: c })}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="chip"
          onClick={() => void preguntar()}
          disabled={calculando || monto.trim() === ""}
          style={{ cursor: calculando ? "wait" : "pointer" }}
        >
          {calculando ? "…" : t("preguntar")}
        </button>
      </div>

      {error && (
        <p className="prose" style={{ marginTop: 8, color: "var(--amber)" }}>
          {error}
        </p>
      )}

      {resultado && (
        <div style={{ marginTop: 10 }}>
          <p className="prose" style={{ fontSize: 14 }}>
            <strong>
              {t(`veredicto.${resultado.veredicto}`)}
            </strong>{" "}
            {resultado.cuotas > 1 && <>{t("salen", { monto: fmt(resultado.sale_ahora) })} </>}
            {resultado.veredicto !== "no_entra"
              ? t("quedarian", { monto: fmt(resultado.disponible_despues) })
              : resultado.cuando_si
                ? t("hasta_y_cuando", {
                    monto: fmt(resultado.hasta_cuanto),
                    fecha: diaYMes(resultado.cuando_si, idioma),
                  })
                : t("hasta", { monto: fmt(resultado.hasta_cuanto) })}
          </p>

          <div className="fin-rows" style={{ marginTop: 8 }}>
            {resultado.consecuencias.map((c, i) => (
              <div className="fin-row" key={i} style={{ alignItems: "flex-start" }}>
                <span className="fin-row-label" style={{ flex: 1 }}>
                  <strong
                    style={{
                      color:
                        c.gravedad === "impide"
                          ? "var(--amber)"
                          : c.gravedad === "advierte"
                            ? "inherit"
                            : "inherit",
                      opacity: c.gravedad === "informa" ? 0.75 : 1,
                    }}
                  >
                    {frasear(c.frases.titulo)}
                  </strong>
                  <span className="prose" style={{ display: "block", fontSize: 12, opacity: 0.7 }}>
                    {frasear(c.frases.detalle)}
                  </span>
                </span>
              </div>
            ))}
          </div>

          {resultado.confianza.frases.length > 0 && (
            <p className="prose" style={{ marginTop: 8, fontSize: 12, opacity: 0.6 }}>
              {resultado.confianza.frases.map(frasear).join("; ")}.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

function campo(ancho: number) {
  return {
    padding: "9px 10px",
    borderRadius: 8,
    border: "1px solid var(--border, #e2e8f0)",
    fontSize: 16,
    ...(ancho ? { width: ancho } : {}),
  } as const;
}
