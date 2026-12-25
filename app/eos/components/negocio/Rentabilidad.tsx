"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, BadgeDollarSign, CircleAlert, Info, RefreshCw, Tags, Target, TrendingDown, TrendingUp, Users } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import { diaMesCorto } from "@/lib/eos/fecha-corta";
import { calcularMargen } from "@/lib/erp/margen";
import { detectarPreciosDesalineados } from "@/lib/erp/precio-sugerido";
import type { Indicadores } from "@/lib/erp/indicadores";
import type { ResumenRentabilidad } from "@/lib/erp/rentabilidad";
import type { Producto } from "./tipos";
import type { Frase } from "@/lib/regional/frases";
import { useFormato } from "../regional/ProveedorRegional";
import { useFrases } from "../regional/useFrases";
import { useErrores } from "../regional/useErrores";

/*
 * Una métrica que sabe decir que no sabe.
 *
 * Cuando el número no se puede calcular muestra un guion Y la razón, en vez
 * de un cero. Un cero se lee como "vendiste cero", que es una respuesta
 * distinta a "todavía no cargaste el costo".
 */
function Metrica({ titulo, valor, nota, tono }: {
  titulo: string;
  valor: string;
  nota?: string;
  tono?: "good" | "danger";
}) {
  return (
    <div className={`neg-metrica${tono ? ` is-${tono}` : ""}`}>
      <span>{titulo}</span>
      <strong title={valor}>{valor}</strong>
      {nota && <small className="neg-metrica-nota">{nota}</small>}
    </div>
  );
}

export default function Rentabilidad({ productos }: { productos: Producto[] }) {
  const escribir = useFrases();
  const t = useTranslations("negocio.renta");
  const tn = useTranslations("negocio");
  const tc = useTranslations("common.acciones");
  const idioma = useLocale();
  const { dinero, numero, porcentaje } = useFormato();
  const { delServidor } = useErrores();
  const [resumen, setResumen] = useState<ResumenRentabilidad[]>([]);
  const [indicadores, setIndicadores] = useState<Indicadores[]>([]);
  const [periodo, setPeriodo] = useState<{ desde: string; hasta: string } | null>(null);
  const [falta, setFalta] = useState<{ indicador: Frase; necesita: Frase }[]>([]);
  const [ventana, setVentana] = useState<"dia" | "semana" | "mes">("mes");
  const [cargando, setCargando] = useState(true);
  // Sólo la primera carga tapa la pantalla. Cambiar de período no puede
  // hacer desaparecer todo y volver: se ve como si se hubiera roto.
  const [nuncaCargo, setNuncaCargo] = useState(true);
  const [error, setError] = useState("");

  const cargar = useCallback(() => {
    setCargando(true);
    setError("");
    return fetch(`/api/erp/rentabilidad?ventana=${ventana}`, { cache: "no-store" })
      .then(async (respuesta) => {
        const datos = await respuesta.json().catch(() => null);
        if (!respuesta.ok) {
          setError(delServidor(datos?.error, t("fallo")));
          return;
        }
        setResumen(Array.isArray(datos?.resumen) ? datos.resumen : []);
        setIndicadores(Array.isArray(datos?.indicadores) ? datos.indicadores : []);
        setPeriodo(datos?.periodo ?? null);
        setFalta(Array.isArray(datos?.falta) ? datos.falta : []);
      })
      .catch(() => setError(t("fallo")))
      .finally(() => {
        setCargando(false);
        setNuncaCargo(false);
      });
  }, [ventana, t, delServidor]);

  /** Un decimal. Más dígitos en un porcentaje de negocio es precisión falsa. */
  function pct(valor: number | null, signo = false): string {
    if (valor === null || !Number.isFinite(valor)) return "—";
    return `${signo && valor > 0 ? "+" : ""}${porcentaje(valor)}`;
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void cargar(), 0);
    return () => window.clearTimeout(timer);
  }, [cargar]);

  const catalogo = useMemo(() => productos.map((producto) => {
    const precio = Number(producto.precio_venta || 0);
    const costo = producto.costo === null || producto.costo === undefined ? null : Number(producto.costo);
    /*
     * El mismo cálculo que la ficha del producto y que los indicadores de
     * abajo: se le saca el IVA a las dos puntas antes de restar.
     *
     * Restar precio − costo a secas daba una ganancia inflada, y era el tercer
     * lugar de la app con una cuenta distinta para la misma plata. Dos
     * pantallas que muestran dos márgenes del mismo producto no se discuten:
     * se deja de creer en las dos.
     */
    const cuenta = calcularMargen({ costo, precio_venta: precio, iva: producto.iva, moneda: producto.moneda });
    return {
      ...producto,
      margen: cuenta.conocido ? cuenta.ganancia : null,
      porcentaje: cuenta.conocido ? cuenta.margen : null,
    };
  }).sort((a, b) => (b.margen ?? -Infinity) - (a.margen ?? -Infinity)), [productos]);

  const sinCosto = catalogo.filter((p) => p.costo === null).length;
  const conStockBajo = catalogo.filter((p) => p.bajo_minimo).length;
  const conPerdida = catalogo.filter((p) => p.margen !== null && p.margen < 0).length;

  /*
   * Optimization Engine, la parte de "precios" (ítem 18 del documento EOS
   * 2030): productos cuyo margen quedó muy por debajo del típico del propio
   * catálogo, con el precio que lo volvería a alinear. Ver
   * `lib/erp/precio-sugerido.ts` para el porqué completo.
   */
  const desalineados = useMemo(
    () =>
      detectarPreciosDesalineados(
        productos.map((p) => ({
          id: p.id,
          nombre: p.nombre,
          precio_venta: Number(p.precio_venta || 0),
          costo: p.costo === null || p.costo === undefined ? null : Number(p.costo),
          iva: p.iva,
          moneda: p.moneda,
        })),
      ),
    [productos],
  );

  if (cargando && nuncaCargo) return <div className="neg-loading" role="status"><span /> {t("calculando")}</div>;
  if (error) return <div className="card neg-empty-state is-error" role="alert"><AlertCircle size={26} /><strong>{t("fallo_titulo")}</strong><p>{error}</p><button type="button" className="chip active" onClick={() => void cargar()}><RefreshCw size={14} /> {tc("otro_intento")}</button></div>;

  return (
    <>
      <div className="card">
        <div className="neg-section-heading">
          <div>
            <div className="card-title">{t("titulo")}</div>
            <div className="card-sub">
              {periodo ? tn("resultado.del_al", { desde: diaMesCorto(periodo.desde, idioma), hasta: diaMesCorto(periodo.hasta, idioma) })
                : t("ultimos")}
              {" · "}{t("sin_iva")}
            </div>
          </div>
          <Target size={24} />
        </div>

        {/*
          Diario, semanal y mensual, como ventanas móviles que terminan hoy.

          No es el mes calendario a propósito: la primera versión lo era, y
          el día que se estrenó era 1 de septiembre — "el mes en curso" eran
          veinticuatro horas y la pantalla salía vacía para todo el mundo.
        */}
        <div className="neg-ventanas" role="group" aria-label={t("periodo")}>
          {([
            ["dia", t("hoy")],
            ["semana", tn("comun.dias", { dias: 7 })],
            ["mes", tn("comun.dias", { dias: 30 })],
          ] as const).map(([clave, texto]) => (
            <button
              key={clave}
              type="button"
              className={`chip${ventana === clave ? " active" : ""}`}
              aria-pressed={ventana === clave}
              onClick={() => setVentana(clave)}
            >
              {texto}
            </button>
          ))}
        </div>

        {indicadores.length === 0 && (
          <div className="neg-empty-state">
            <TrendingUp size={28} />
            <strong>{t("vacio_titulo")}</strong>
            <p>
              {t("vacio_ayuda")}
            </p>
          </div>
        )}

        {indicadores.map((i) => (
            <section className="neg-margin-group" key={i.moneda}>
              <header>
                <strong>{i.moneda}</strong>
                {i.ventas_sin_costo > 0 && (
                  <span className="neg-estado">
                    {t("ventas_sin_costo", { cantidad: i.ventas_sin_costo })}
                  </span>
                )}
              </header>

              <div className="neg-metricas">
                <Metrica
                  titulo={t("vendido")}
                  valor={dinero(i.ventas.neto, i.moneda)}
                  nota={t("ventas", { cantidad: i.ventas.cantidad })}
                />
                <Metrica
                  titulo={t("ticket")}
                  valor={i.ticket_promedio === null ? "—" : dinero(i.ticket_promedio, i.moneda)}
                  nota={i.ticket_promedio === null ? t("ticket_sin") : t("ticket_ayuda")}
                />
                <Metrica
                  titulo={tn("resultado.ganancia")}
                  valor={i.ganancia === null ? "—" : dinero(i.ganancia, i.moneda)}
                  nota={i.ganancia === null ? t("ganancia_sin") : t("ganancia_ayuda")}
                  tono={i.ganancia === null ? undefined : i.ganancia < 0 ? "danger" : "good"}
                />
                <Metrica
                  titulo={tn("catalogo.margen")}
                  valor={pct(i.margen)}
                  nota={t("margen_ayuda")}
                  tono={i.margen === null ? undefined : i.margen < 0 ? "danger" : "good"}
                />
                <Metrica
                  titulo="ROI"
                  valor={pct(i.roi)}
                  nota={t("roi_ayuda")}
                  tono={i.roi === null ? undefined : i.roi < 0 ? "danger" : "good"}
                />
                <Metrica
                  titulo={t("balance")}
                  valor={dinero(i.balance, i.moneda)}
                  nota={t("balance_ayuda")}
                  tono={i.balance < 0 ? "danger" : "good"}
                />
                <Metrica
                  titulo={t("crecimiento")}
                  valor={pct(i.crecimiento_ventas, true)}
                  nota={
                    i.crecimiento_ventas === null
                      ? t("crecimiento_sin")
                      : t("crecimiento_ayuda")
                  }
                  tono={
                    i.crecimiento_ventas === null
                      ? undefined
                      : i.crecimiento_ventas < 0
                        ? "danger"
                        : "good"
                  }
                />
                <Metrica
                  titulo={t("equilibrio")}
                  valor={i.punto_equilibrio === null ? "—" : dinero(i.punto_equilibrio, i.moneda)}
                  nota={
                    i.punto_equilibrio === null
                      ? t("equilibrio_sin")
                      : t("equilibrio_ayuda")
                  }
                />
              </div>

              {i.concentracion && i.concentracion.porcentaje >= 40 && (
                <p className="neg-growth-alert">
                  <Users size={15} /> {" "}
                  {t("concentracion", {
                    nombre: i.concentracion.nombre,
                    porcentaje: porcentaje(i.concentracion.porcentaje, 0),
                  })}
                </p>
              )}

              {i.crecimiento_ventas !== null && i.crecimiento_ventas < -15 && (
                <p className="neg-growth-alert">
                  <TrendingDown size={15} /> {" "}
                  {t("menos_ventas", { porcentaje: porcentaje(Math.abs(i.crecimiento_ventas), 0) })}
                </p>
              )}
            </section>
          ))}

        {falta.length > 0 && (
            <details className="neg-falta">
              <summary><Info size={14} /> {t("falta")}</summary>
              <ul>
                {falta.map((f) => (
                  <li key={f.indicador.clave}><strong>{escribir(f.indicador)}.</strong> {escribir(f.necesita)}</li>
                ))}
              </ul>
            </details>
          )}
      </div>

      <div className="card">
        <div className="neg-section-heading">
          <div><div className="card-title">{t("negocio_titulo")}</div><div className="card-sub">{t("negocio_ayuda")}</div></div>
          <BadgeDollarSign size={24} />
        </div>

        {resumen.length === 0 ? (
          <div className="neg-empty-state"><TrendingUp size={28} /><strong>{t("negocio_vacio")}</strong><p>{t("negocio_vacio_ayuda")}</p></div>
        ) : resumen.map((grupo) => (
          <section className="neg-margin-group" key={grupo.moneda}>
            <header><strong>{grupo.moneda}</strong>{grupo.contiene_estimaciones && <span className="neg-estado">{t("estimaciones")}</span>}</header>
            <div className="neg-metricas">
              <div className="neg-metrica"><span>{t("con_costo")}</span><strong>{dinero(grupo.ventas, grupo.moneda)}</strong></div>
              <div className="neg-metrica"><span>{t("costo_directo")}</span><strong>{dinero(grupo.costo, grupo.moneda)}</strong></div>
              <div className={`neg-metrica ${grupo.margen < 0 ? "is-danger" : "is-good"}`}><span>{t("margen_bruto")}</span><strong>{dinero(grupo.margen, grupo.moneda)}</strong></div>
              <div className="neg-metrica"><span>{tn("catalogo.margen")}</span><strong>{grupo.margen_porcentaje === null ? t("sin_datos") : pct(grupo.margen_porcentaje)}</strong></div>
            </div>
            {grupo.ventas_sin_costo > 0 && <p className="neg-growth-alert"><CircleAlert size={15} /> {t("lineas_sin_costo", { cantidad: grupo.ventas_sin_costo })}</p>}
            {grupo.productos.length > 0 && <div className="neg-margin-table"><div className="neg-margin-head"><span>{tn("comun.producto")}</span><span>{tn("ventas.titulo")}</span><span>{tn("catalogo.margen")}</span><span>%</span></div>{grupo.productos.slice(0, 10).map((p) => <div className="neg-margin-row" key={p.clave}><span><strong>{p.nombre}</strong><small>{t("unidades", { cantidad: numero(p.unidades, 3) })}{p.estimado ? ` · ${t("estimado")}` : ""}</small></span><span>{dinero(p.ventas, grupo.moneda)}</span><span className={p.margen < 0 ? "is-negative" : "is-positive"}>{dinero(p.margen, grupo.moneda)}</span><span>{pct(p.margen_porcentaje)}</span></div>)}</div>}
          </section>
        ))}
      </div>

      <div className="card">
        <div className="card-title">{t("oportunidades")}</div>
        <div className="neg-growth-grid">
          <article className={sinCosto ? "needs-attention" : "is-ready"}><strong>{sinCosto}</strong><span>{t("op_sin_costo", { cantidad: sinCosto })}</span><p>{sinCosto ? t("op_sin_costo_si") : t("op_sin_costo_no")}</p></article>
          <article className={conPerdida ? "needs-attention" : "is-ready"}><strong>{conPerdida}</strong><span>{t("op_bajo_costo", { cantidad: conPerdida })}</span><p>{conPerdida ? t("op_bajo_costo_si") : t("op_bajo_costo_no")}</p></article>
          <article><strong>{conStockBajo}</strong><span>{t("op_stock", { cantidad: conStockBajo })}</span><p>{t("op_stock_ayuda")}</p></article>
        </div>
      </div>

      {desalineados.length > 0 && (
        <div className="card fin-card">
          <div className="fin-head">
            <span className="fin-badge fin-badge-atencion">
              <Tags size={14} />
              {t("desalineados", { cantidad: desalineados.length })}
            </span>
          </div>
          <p className="prose" style={{ marginTop: 10 }}>
            {t("desalineados_ayuda")}
          </p>
          <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 10 }}>
            {desalineados.map((p) => (
              <div key={p.id} className="field-row" style={{ gap: 10, alignItems: "center" }}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div style={{ fontWeight: 600 }}>{p.nombre}</div>
                  <div className="fin-sub">
                    {t("margen_actual", {
                      precio: dinero(p.precio_actual, p.moneda),
                      margen: pct(p.margen_actual),
                      tipico: pct(p.margen_tipico),
                    })}
                  </div>
                </div>
                <div style={{ fontWeight: 700, whiteSpace: "nowrap", textAlign: "right" }}>
                  → {dinero(p.precio_sugerido, p.moneda)}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="card">
        <div className="card-title">{t("catalogo")}</div>
        <div className="card-sub">{t("catalogo_ayuda")}</div>
        <div className="neg-margin-table"><div className="neg-margin-head"><span>{tn("comun.producto")}</span><span>{tn("comun.precio")}</span><span>{tn("resultado.ganancia")}</span><span>%</span></div>{catalogo.map((p) => <div className="neg-margin-row" key={p.id}><span><strong>{p.nombre}</strong><small>{p.costo === null ? t("falta_costo") : `${tn("producto.costo")} ${dinero(Number(p.costo), p.moneda)}`}</small></span><span>{dinero(p.precio_venta, p.moneda)}</span><span className={(p.margen ?? 0) < 0 ? "is-negative" : "is-positive"}>{p.margen === null ? "—" : dinero(p.margen, p.moneda)}</span><span>{pct(p.porcentaje)}</span></div>)}</div>
      </div>
    </>
  );
}
