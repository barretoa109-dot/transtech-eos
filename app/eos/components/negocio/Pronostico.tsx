"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, CalendarClock, HelpCircle } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import { diaYMesCorto } from "@/lib/eos/fecha-corta";

import type { Frase } from "@/lib/regional/frases";
import { useFormato } from "../regional/ProveedorRegional";
import { useFrases } from "../regional/useFrases";
import { useErrores } from "../regional/useErrores";

/**
 * Lo que viene: la caja a 30, 60 y 90 días.
 *
 * ============================================================
 * LO QUE NO SE CUENTA SE MUESTRA IGUAL
 * ============================================================
 *
 * El pronóstico deja afuera lo que ya venció y no se cobró, porque contarlo
 * daría un número que dice que la plata alcanza cuando no alcanza. Pero
 * dejarlo afuera Y no mostrarlo sería peor: alguien miraría un pronóstico
 * flaco sin entender que hay una fortuna en la calle. Va en su propia tarjeta,
 * al lado, con la lectura de por qué está aparte.
 *
 * ============================================================
 * LOS SUPUESTOS NO SE ESCONDEN EN UN TOOLTIP
 * ============================================================
 *
 * "Cada documento se cobra el día que vence" es una afirmación fuerte y casi
 * nunca cierta del todo. Va escrita debajo del número, en texto normal, no
 * detrás de un ícono que nadie toca. Un pronóstico cuyos supuestos hay que
 * buscar se lee como un hecho.
 *
 * ============================================================
 * "NO SE SABE" NO ES "ESTÁS BIEN"
 * ============================================================
 *
 * Sin el disponible de hoy no se puede decir qué día se cae la caja. La
 * pantalla dice eso mismo, y no muestra un saldo en cero ni un verde
 * tranquilizador, que es lo que haría creer que ya se comprobó que no hay
 * riesgo.
 */

type Partida = {
  fecha: string;
  monto: number;
  concepto: Frase;
  certeza: "comprometido" | "esperado" | "estimado";
  origen: "venta" | "compra" | "fijo";
  documento_id: string | null;
};

type Tramo = {
  dias: number;
  hasta: string;
  entradas: number;
  salidas: number;
  neto: number;
  saldo_proyectado: number | null;
  partidas: Partida[];
};

type Moneda = {
  moneda: string;
  saldo_inicial: number | null;
  tramos: Tramo[];
  vencido_sin_cobrar: number;
  vencido_documentos: number;
  vencido_sin_pagar: number;
  supuestos: Frase[];
  faltantes: Frase[];
  rojo: { fecha: string; saldo: number } | null;
};

type Escenario = {
  pregunta: Frase;
  diferencia: { moneda: string; neto: number; saldo: number | null }[];
  supuestos: Frase[];
};

type Respuesta = { hoy: string; monedas: Moneda[]; escenarios: Escenario[] };

export default function Pronostico() {
  const t = useTranslations("negocio.pronostico");
  const tn = useTranslations("negocio.comun");
  const idioma = useLocale();
  const { dinero } = useFormato();
  const escribir = useFrases();
  const { delServidor } = useErrores();
  const [datos, setDatos] = useState<Respuesta | null>(null);
  const [cargando, setCargando] = useState(true);
  /** Lo que explicó el servidor, o "" si no dijo nada. */
  const [error, setError] = useState<string | null>(null);
  const [dias, setDias] = useState(30);

  useEffect(() => {
    let vivo = true;
    (async () => {
      const res = await traer();
      if (!vivo) return;
      if ("error" in res) setError(res.error);
      else setDatos(res);
      setCargando(false);
    })();
    return () => {
      vivo = false;
    };
  }, []);

  if (cargando) return <p className="neg-loading" role="status">{t("calculando")}</p>;
  if (error !== null) return <p className="neg-load-error" role="alert">{delServidor(error, t("fallo"))}</p>;
  if (!datos) return null;

  if (datos.monedas.length === 0) {
    return (
      <p className="neg-empty-state">
        {t("vacio")}
      </p>
    );
  }

  return (
    <div className="neg-pronostico">
      <div className="chip-row">
        {[30, 60, 90].map((d) => (
          <button
            key={d}
            type="button"
            className={`chip ${dias === d ? "active" : ""}`}
            onClick={() => setDias(d)}
          >
            {tn("dias", { dias: d })}
          </button>
        ))}
      </div>

      {datos.monedas.map((m) => {
        const tramo = m.tramos.find((x) => x.dias === dias) ?? m.tramos[0];

        return (
          <div key={m.moneda} className="card" style={{ marginBottom: 16 }}>
            <div className="card-title">
              <CalendarClock size={15} /> {t("proximos", { dias: String(dias), moneda: m.moneda })}
            </div>
            <div className="card-sub">{t("hasta", { fecha: diaYMesCorto(tramo.hasta, idioma) })}</div>

            <div className="neg-metricas">
              <div className="neg-metrica">
                <span>{t("entra")}</span>
                <strong>{dinero(tramo.entradas, m.moneda)}</strong>
              </div>
              <div className="neg-metrica">
                <span>{t("sale")}</span>
                <strong>{dinero(tramo.salidas, m.moneda)}</strong>
              </div>
              <div className={`neg-metrica${tramo.neto < 0 ? " is-danger" : ""}`}>
                <span>{t("queda")}</span>
                <strong>{dinero(tramo.neto, m.moneda)}</strong>
              </div>
            </div>

            {/*
              El saldo proyectado solo aparece cuando se conoce el de hoy. Un
              cero acá se leería como "no te queda nada", que es una afirmación
              muy distinta de "no sabemos con cuánto arrancás".
            */}
            {tramo.saldo_proyectado !== null ? (
              <p className="prose">
                {t.rich("arrancando", {
                  b: (x) => <strong>{x}</strong>,
                  inicial: dinero(m.saldo_inicial ?? 0, m.moneda),
                  fecha: diaYMesCorto(tramo.hasta, idioma),
                  monto: dinero(tramo.saldo_proyectado, m.moneda),
                })}
              </p>
            ) : null}

            {m.rojo && (
              <p className="neg-error" role="alert">
                <AlertTriangle size={13} /> {t("rojo", { fecha: diaYMesCorto(m.rojo.fecha, idioma) })}
              </p>
            )}

            {m.supuestos.length > 0 && (
              <div className="pron-supuestos">
                <span className="pron-supuestos-titulo">{t("supuestos")}</span>
                <ul>
                  {m.supuestos.map((s) => (
                    <li key={s.clave}>{escribir(s)}</li>
                  ))}
                </ul>
              </div>
            )}

            {m.faltantes.length > 0 && (
              <div className="pron-faltantes">
                {m.faltantes.map((f) => (
                  <p key={f.clave}>{escribir(f)}</p>
                ))}
              </div>
            )}

            {tramo.partidas.length > 0 && (
              <>
                <div className="emp-subtitulo">
                  {dias === 30 ? t("este_mes") : t("entre", { desde: String(dias - 30), hasta: String(dias) })}
                </div>
                <div className="neg-lista">
                  {tramo.partidas.map((p, i) => (
                    <div key={`${p.documento_id ?? p.concepto.clave}-${p.fecha}-${i}`} className="neg-fila">
                      <div className="neg-fila-texto">
                        <strong>{escribir(p.concepto)}</strong>
                        <small>
                          {diaYMesCorto(p.fecha, idioma)}
                          {p.certeza === "esperado" && ` · ${t("se_repite")}`}
                        </small>
                      </div>
                      <div className={`neg-fila-monto${p.monto < 0 ? " is-danger" : ""}`}>
                        {dinero(p.monto, m.moneda)}
                      </div>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        );
      })}

      {/* Lo que quedó afuera, y por qué. */}
      {datos.monedas
        .filter((m) => m.vencido_sin_cobrar > 0)
        .map((m) => (
          <div key={`vencido-${m.moneda}`} className="card" style={{ marginBottom: 16 }}>
            <div className="card-title">
              <AlertTriangle size={15} /> {t("fuera")}
            </div>
            <div className="neg-metricas">
              <div className="neg-metrica is-danger">
                <span>{t("vencido")}</span>
                <strong>{dinero(m.vencido_sin_cobrar, m.moneda)}</strong>
                <small className="neg-metrica-nota">
                  {tn("documentos", { cantidad: m.vencido_documentos })}
                </small>
              </div>
            </div>
            <p className="prose">
              {t("fuera_ayuda")}
            </p>
          </div>
        ))}

      {datos.escenarios.length > 0 && (
        <div className="card">
          <div className="card-title">
            <HelpCircle size={15} /> {t("y_si")}
          </div>
          <div className="card-sub">
            {t("y_si_ayuda")}
          </div>

          <div className="neg-lista">
            {datos.escenarios.map((e) => (
              <div key={e.pregunta.clave} className="pron-escenario">
                <strong>{escribir(e.pregunta)}</strong>
                <div className="pron-escenario-cifras">
                  {e.diferencia
                    .filter((d) => d.neto !== 0)
                    .map((d) => (
                      <span key={d.moneda} className={d.neto > 0 ? "is-mejor" : "is-peor"}>
                        {t("a_90", { monto: `${d.neto > 0 ? "+" : ""}${dinero(d.neto, d.moneda)}` })}
                      </span>
                    ))}
                  {e.diferencia.every((d) => d.neto === 0) && (
                    <span>{t("no_cambia")}</span>
                  )}
                </div>
                {e.supuestos.map((s) => (
                  <small key={s.clave}>{escribir(s)}</small>
                ))}
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

/** Fuera del componente: así el efecto no toca estado antes de su primer await. */
async function traer(): Promise<Respuesta | { error: string }> {
  try {
    const r = await fetch("/api/pronostico", { cache: "no-store" });
    if (!r.ok) {
      const cuerpo = await r.json().catch(() => ({}));
      return { error: cuerpo?.error ?? "" };
    }
    return (await r.json()) as Respuesta;
  } catch {
    return { error: "" };
  }
}
