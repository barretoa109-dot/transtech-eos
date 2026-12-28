"use client";

import { ArrowRight } from "lucide-react";
import { useFormatter, useLocale, useTranslations } from "use-intl";

import { mesYAnio } from "@/lib/eos/fecha-corta";
import type { DatoQueFalta, Simulacion } from "@/lib/finanzas/salirDeDeudas";

import { useFormato } from "./regional/ProveedorRegional";

/** La parte de `GET /api/finanzas/plan` que dice cómo se sale. */
export type DatosDeSalida = {
  simulacion?: Simulacion | null;
  tasas?: { acreedor: string; anual: number; estimada: boolean }[];
  faltan?: DatoQueFalta[];
  repetidas?: { tarjeta: string; acreedor: string }[];
};

/**
 * Cuánto interés se ahorra siguiendo el plan y en qué mes termina cada deuda.
 *
 * El dato grande es el ahorro. Si no se puede calcular (faltan tasas o la
 * deuda no cobra interés), es el mes en que se termina: nunca un ahorro en cero
 * ni uno inventado. Lo que no se sabe se pide, y que es una estimación sin IVA
 * ni seguros va siempre escrito.
 */
export default function SalidaDeDeudas({
  datos,
  plan,
  moneda,
  onIrATarjetas,
}: {
  datos: DatosDeSalida;
  /** `null` si todavía no hay con qué armarlo. */
  plan: { capacidad_mensual: number; alcanza: boolean } | null;
  moneda: string;
  onIrATarjetas?: () => void;
}) {
  const t = useTranslations("finanzas.plan.salida");
  const idioma = useLocale();
  const palabras = useFormatter();
  const { dinero, porcentaje } = useFormato();
  // En columnas angostas el símbolo no se separa de su número.
  const plata = (n: number) => dinero(n, moneda).replace(" ", "\u00a0");

  const { simulacion = null, faltan = [], repetidas = [] } = datos;
  const estimadas = (datos.tasas ?? []).filter((x) => x.estimada);
  const mes = (m: string) => mesYAnio(m, idioma);
  const piso = simulacion?.es_piso ? "si" : "no";
  const ahorra = (simulacion?.ahorro ?? 0) > 0;
  const aportando = plata(plan?.capacidad_mensual ?? 0);

  const porAcreedor = new Map<string, DatoQueFalta["dato"][]>();
  for (const f of faltan) porAcreedor.set(f.acreedor, [...(porAcreedor.get(f.acreedor) ?? []), f.dato]);

  return (
    <>
      {simulacion && (
        <section className="sd-salida">
          <p className="sd-rotulo">{ahorra ? t("ahorras") : t("terminas")}</p>
          <p className={ahorra ? "sd-dato" : "sd-dato sd-mes"}>
            {ahorra ? plata(simulacion.ahorro ?? 0) : mes(simulacion.plan.termina)}
          </p>
          <p className="sd-nota">
            {ahorra
              ? t("cuando", { piso, mes: mes(simulacion.plan.termina), monto: aportando })
              : t("poniendo", { piso, meses: simulacion.plan.meses, monto: aportando })}
          </p>

          {ahorra || simulacion.minimo_no_termina ? (
            <dl className="sd-comparar" aria-label={t("comparar")}>
              {(simulacion.minimo || simulacion.minimo_no_termina) && (
                <div>
                  <dt>{t("solo_minimo")}</dt>
                  {simulacion.minimo ? (
                    <>
                      <dd>{mes(simulacion.minimo.termina)}</dd>
                      <dd className="sd-interes">
                        {t("interes")} {plata(simulacion.minimo.intereses)}
                      </dd>
                    </>
                  ) : (
                    <>
                      <dd className="sd-nunca">{t("nunca")}</dd>
                      <dd className="sd-interes">{t("crece")}</dd>
                    </>
                  )}
                </div>
              )}
              <div>
                <dt>{t("con_plan")}</dt>
                <dd>{mes(simulacion.plan.termina)}</dd>
                <dd className="sd-interes">
                  {t("interes")} {plata(simulacion.plan.intereses)}
                </dd>
              </div>
            </dl>
          ) : null}

          <h3 className="dest-seccion">{t("lista")}</h3>
          <ol className="fin-rows sd-lista">
            {simulacion.plan.orden.map((d, i) => (
              <li className="fin-row" key={`${d.acreedor}-${i}`}>
                <span className="fin-row-label">{d.acreedor}</span>
                <span className="fin-row-value">{mes(d.termina)}</span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {/* Si no alcanza para las cuotas, lo que toca es negociar, y eso ya lo dice la tarjeta. */}
      {!simulacion && plan?.alcanza && plan.capacidad_mensual > 0 && <p className="sd-nota sd-aparte">{t("no_termina")}</p>}

      {porAcreedor.size > 0 && (
        <section className="sd-falta">
          <h3>{plan ? t("falta") : t("falta_armar")}</h3>
          <ul>
            {[...porAcreedor].map(([acreedor, datosQueFaltan]) => (
              <li key={acreedor}>
                <b>{acreedor}</b>: {palabras.list([...new Set(datosQueFaltan)].map((d) => t(`dato.${d}`)))}
              </li>
            ))}
          </ul>
          {onIrATarjetas && (
            <button type="button" className="chip" onClick={onIrATarjetas}>
              {t("ir_tarjetas")} <ArrowRight size={14} aria-hidden="true" />
            </button>
          )}
          {plan && <p className="sd-pie">{t("falta_prestamo")}</p>}
        </section>
      )}

      {repetidas.map((r) => (
        <p className="sd-pie" key={`${r.tarjeta}-${r.acreedor}`}>
          {t.rich("repetida", { ...r, b: (x) => <strong>{x}</strong> })}
        </p>
      ))}
      {simulacion && (
        <>
          {estimadas.map((x) => (
            <p className="sd-pie" key={x.acreedor}>
              {t("estimada", { acreedor: x.acreedor, tasa: porcentaje(x.anual, 1) })}
            </p>
          ))}
          <p className="sd-pie">{t("aviso")}</p>
        </>
      )}
    </>
  );
}
