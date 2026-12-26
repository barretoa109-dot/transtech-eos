"use client";

import { useCallback, useEffect, useState } from "react";
import { AlertTriangle, CalendarDays, Check, ChevronDown, Lock, Receipt, ShieldCheck, SlidersHorizontal } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import FinanzasSetup from "./FinanzasSetup";
import FinanzasCandidatos from "./FinanzasCandidatos";
import FinanzasBuzon from "./FinanzasBuzon";
import AvisosDescartados from "./AvisosDescartados";
import FinanzasConciliar from "./FinanzasConciliar";
import FinanzasFijos from "./FinanzasFijos";
import { useFormato } from "./regional/ProveedorRegional";
import { diaYMes } from "@/lib/eos/fecha-corta";
import Traza, { Cifra } from "./Traza";
import type { ClaveCifra, Trazado } from "@/lib/finanzas/trazabilidad";
import type { Periodicidad } from "@/lib/finanzas/recurrencia";
import type { SaldoLibre } from "@/lib/finanzas/saldoLibre";
import { nombreDeMonedaEn } from "@/lib/finanzas/monedas";
import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";

type Estado = "seguro" | "atencion" | "accion";

type EstadoFinanciero = {
  /** Ver `lib/finanzas/saldoLibre.ts`. */
  saldo_libre: SaldoLibre;
  configurado: true;
  sin_datos: boolean;
  /** Sin Constitución: el punto de partida es el saldo declarado de las cuentas, con reserva y ahorro en cero. */
  desde_cuentas?: boolean;
  moneda: string;
  estado: Estado;
  disponible_real: number;
  saldo_estimado: number;
  ingresos: number;
  gastos: number;
  reserva_minima: number;
  ahorro_comprometido: number;
  compromisos: {
    total: number;
    cantidad: number;
    cubiertos: boolean;
    proximo: { fecha: string; descripcion: string | null } | null;
  };
  reserva_protegida: boolean;
  objetivos_en_ritmo: boolean;
  objetivos_activos: number;
  movimientos_registrados: number;
  /** De dónde sale cada cifra. Ver `lib/finanzas/trazabilidad.ts`. */
  trazas: Trazado[];
  conciliacion: {
    confianza: "alta" | "media" | "baja";
    veces: number;
    dias_desde_ultima: number | null;
    gasto_invisible: number;
    aprendido: boolean;
    conviene_preguntar: boolean;
  };
  /**
   * Cada moneda del usuario, calculada entera y por separado. La primera es la
   * principal y sus números son los mismos que están en la raíz.
   */
  monedas?: BloqueMoneda[];
  prevision: {
    proximo_ingreso: { fecha: string; monto: number; descripcion: string; confianza: number } | null;
    gastos_previsibles: {
      total: number;
      cantidad: number;
      hasta: string;
      detalle: { fecha: string; descripcion: string; monto: number; periodicidad: Periodicidad }[];
    };
    cuotas: {
      total: number;
      cantidad: number;
      detalle: { fecha: string; descripcion: string; monto: number }[];
    };
    series_detectadas: number;
    fijos_declarados: number;
    fijos_confirmados: number;
  };
};

type BloqueMoneda = {
  moneda: string;
  principal: boolean;
  estado: Estado;
  sin_datos: boolean;
  disponible_real: number;
  saldo_estimado: number;
  ingresos: number;
  gastos: number;
  movimientos_registrados: number;
  trazas: Trazado[];
  punto_de_partida: {
    base: number;
    desde: string;
    origen: "constitucion" | "cuentas" | "sin_declarar";
  };
  cuentas: {
    nombre: string;
    tipo: string;
    saldo_declarado: number | null;
    saldo_declarado_el: string | null;
  }[];
  compromisos: { total: number; cantidad: number; cubiertos: boolean };
  prevision: {
    cuotas: { total: number; cantidad: number };
    gastos_previsibles: { total: number; cantidad: number };
  };
};

type Respuesta = EstadoFinanciero | { configurado: false };

type FinanzasPanelProps = {
  /**
   * Avisa si la Constitución Financiera ya está configurada, apenas se sabe.
   *
   * Varias tarjetas hermanas (Trayectoria, Calendario, Deudas, Objetivos,
   * Fondo, Plan de deudas) se callan solas —`return null`— cuando no hay
   * nada que mostrar, a propósito: así una cuenta nueva no ve cajas vacías
   * dentro de cada pestaña. El problema es que en "Lo que viene", "Lo que
   * debo" y "Lo que quiero" TODAS las tarjetas de esa pestaña se callan a la
   * vez sin la Constitución, y la pestaña entera queda en blanco — peor que
   * una caja vacía, porque no dice nada en absoluto. `GastosView` usa este
   * aviso para mostrar ahí un único mensaje compartido en vez de que cada
   * pestaña lo repita.
   */
  onConfiguradoChange?: (configurado: boolean) => void;
  /**
   * Sin los fijos ni el buzón arriba del panel. Personal los muestra en su
   * engranaje de Ajustes: se configuran una vez y, apilados encima del
   * "¿estoy bien?", empujaban la respuesta del día hacia abajo. Lo que sí
   * queda arriba es lo que EOS necesita que la persona confirme —la
   * conciliación y los movimientos detectados—, que aparece solo cuando hay
   * algo.
   */
  sinAjustes?: boolean;
  /** Lo que Ajustes necesita del estado para mostrar los fijos igual que acá. */
  onEstado?: (estado: { moneda: string; fijosConfirmados: number }) => void;
  /**
   * Cómo se muestra.
   *
   * - `completo` (el de siempre): la tarjeta entera con lo que EOS necesita
   *   confirmar arriba.
   * - `resumen`: cuatro tarjetas chicas —disponible real, para el día a día,
   *   lo que viene y la reserva— y lo que EOS necesita confirmar. Es la cabeza
   *   de Personal: la respuesta en una mirada.
   * - `detalle`: solo la tarjeta entera, con la traza de cada cifra y los
   *   detalles. Vive en Hoy › ¿Cómo estoy?, debajo de un resumen que ya dijo
   *   si falta configurar, así que en ese caso se calla.
   */
  modo?: "completo" | "resumen" | "detalle";
  /** En `resumen`, lleva al detalle completo. */
  onVerDetalle?: () => void;
};

export default function FinanzasPanel({
  onConfiguradoChange,
  sinAjustes = false,
  onEstado,
  modo = "completo",
  onVerDetalle,
}: FinanzasPanelProps = {}) {
  const t = useTranslations("finanzas.panel");
  const idioma = useLocale();
  const { dinero } = useFormato();
  const [data, setData] = useState<Respuesta | null>(null);
  const [error, setError] = useState(false);
  /*
   * Un 403 acá no es una falla de lectura: es `exigirModulo("dashboard")`
   * diciendo que el Panel financiero todavía no está contratado. Antes las
   * dos cosas caían en el mismo `catch` y mostraban "no pudimos leer tus
   * finanzas, volvé a entrar en un rato" — un mensaje que promete que
   * reintentar sirve, cuando reintentar JAMÁS va a andar hasta que se active
   * el módulo. Confundir un candado con un error deja a cualquier cuenta sin
   * ese módulo pensando que EOS está roto, para siempre.
   */
  const [sinModulo, setSinModulo] = useState(false);
  const [detalles, setDetalles] = useState(false);
  const [configurando, setConfigurando] = useState(false);
  /** Qué cifra está abierta mostrando de dónde sale. */
  const [abierta, setAbierta] = useState<ClaveCifra | null>(null);

  const cargar = useCallback(() => {
    // Nada de estado se toca antes del `fetch`: las tres banderas
    // (`error`, `sinModulo`, `data`) se resuelven juntas, dentro de la
    // cadena de promesas, para que una recarga limpie de verdad el estado
    // de la anterior en vez de sumarse a él.
    return fetch("/api/finanzas/estado", { cache: "no-store" })
      .then((res) => {
        if (res.status === 403) {
          setSinModulo(true);
          setError(false);
          return null;
        }
        if (!res.ok) return Promise.reject(new Error("fallo"));
        return res.json();
      })
      .then((payload) => {
        if (!payload) return;
        setSinModulo(false);
        setError(false);
        setData(payload);
      })
      .catch(() => {
        setSinModulo(false);
        setError(true);
      });
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    // Calculado desde las cuentas no es "configurado": lo que depende de la
    // Constitución (presupuesto, proyección, fondo) todavía no tiene con qué.
    if (data) onConfiguradoChange?.(data.configurado === true && !data.desde_cuentas);
  }, [data, onConfiguradoChange]);

  useEffect(() => {
    if (data?.configurado) {
      onEstado?.({ moneda: data.moneda, fijosConfirmados: data.prevision?.fijos_confirmados ?? 0 });
    }
  }, [data, onEstado]);

  if (configurando) {
    return (
      <FinanzasSetup
        onListo={() => {
          setConfigurando(false);
          void cargar();
        }}
        onCancelar={data?.configurado ? () => setConfigurando(false) : undefined}
      />
    );
  }

  // El detalle vive debajo del resumen, que ya dice si falta configurar o si
  // algo no se pudo leer. Repetirlo acá sería decir lo mismo dos veces.
  if (modo === "detalle" && (sinModulo || error || data === null || !data.configurado)) return null;

  if (sinModulo) {
    return (
      <div className="card fin-card">
        <div className="fin-head">
          <span className="fin-badge fin-badge-neutral">{t("finanzas")}</span>
        </div>
        <div className="card-title">{t("sin_modulo.titulo")}</div>
        <p className="prose">
          {t("sin_modulo.explica")}
        </p>
        <SoloEnWeb>
          <a className="reco-btn" href="/planes" style={{ display: "inline-flex", marginTop: 12 }}>
            {t("sin_modulo.ver")}
          </a>
        </SoloEnWeb>
      </div>
    );
  }

  /*
   * Esta tarjeta es la primera del panel y responde la pregunta de todos los
   * días: "¿estoy bien?". No puede desaparecer sin decir nada.
   *
   * Antes, `error || data === null` en una línea la borraba tanto mientras
   * cargaba como cuando se caía, y el Dashboard quedaba en un encabezado
   * flotando arriba de un selector de período.
   */
  if (error) {
    return (
      <div className="card fin-card">
        <div className="fin-head">
          <span className="fin-badge fin-badge-neutral">{t("finanzas")}</span>
        </div>
        <p className="neg-load-error" role="alert">
          {t("no_cargo")}
        </p>
      </div>
    );
  }

  /*
   * Mientras carga sí muestra algo, y no un esqueleto vacío: en una conexión
   * lenta esta tarjeta puede tardar segundos, y es la que la persona vino a
   * mirar. Un "calculando" le dice que espere; la nada le dice que no hay.
   */
  if (data === null) {
    return (
      <div className="card fin-card">
        <div className="fin-head">
          <span className="fin-badge fin-badge-neutral">{t("finanzas")}</span>
        </div>
        <p className="neg-loading" role="status">
          {t("calculando")}
        </p>
      </div>
    );
  }

  // Todavía sin Constitución Financiera: EOS no inventa un estado.
  if (!data.configurado) {
    return (
      <div className="card fin-card">
        <div className="fin-head">
          <span className="fin-badge fin-badge-neutral">{t("sin_configurar")}</span>
        </div>
        <p className="prose" style={{ marginTop: 10 }}>
          {t("sin_configurar_explica")}
        </p>
        <button type="button" className="reco-btn" style={{ marginTop: 12 }} onClick={() => setConfigurando(true)}>
          {t("configurar")}
        </button>
      </div>
    );
  }

  const fmt = (valor: number) => dinero(valor, data.moneda);
  const trazas = data.trazas ?? [];

  /** Cualquier cifra del panel, tocable si sabemos de dónde sale. */
  const cifra = (valor: number, clave: ClaveCifra, className?: string) => (
    <Cifra
      valor={valor}
      moneda={data.moneda}
      cifra={clave}
      trazas={trazas}
      onAbrir={setAbierta}
      className={className}
    />
  );

  /*
   * Cuando el número sale del saldo de las cuentas y no de la Constitución,
   * se dice: la reserva y el ahorro están en cero porque nadie los declaró, y
   * la persona tiene que saberlo antes de gastar lo que dice "disponible".
   */
  const avisoDesdeCuentas = data.desde_cuentas ? (
    <div className="fin-desde-cuentas">
      <p>
        {t("desde_cuentas")}
      </p>
      <button type="button" className="reco-btn" onClick={() => setConfigurando(true)}>
        {t("configurar")}
      </button>
    </div>
  ) : null;

  if (modo === "resumen" && !data.sin_datos) {
    const hayAvisoCompacto = Boolean(data.conciliacion?.conviene_preguntar) || data.desde_cuentas;

    return (
      <>
        <FinanzasCandidatos onImportado={() => void cargar()} />
        <ResumenPersonal data={data} fmt={fmt} onVerDetalle={onVerDetalle} />
        {hayAvisoCompacto && (
          <div className="fin-aviso-compacto">
            {data.conciliacion?.conviene_preguntar && (
              <FinanzasConciliar
                compacto
                moneda={data.moneda}
                saldoCalculado={data.saldo_estimado}
                vecesConciliado={data.conciliacion.veces}
                onListo={() => void cargar()}
              />
            )}
            {data.desde_cuentas && (
              <p className="fin-aviso-compacto-linea">
                <span>{t("desde_cuentas_corto")}</span>
                <button type="button" className="reco-btn" onClick={() => setConfigurando(true)}>
                  {t("configurar")}
                </button>
              </p>
            )}
          </div>
        )}
      </>
    );
  }

  return (
    <>
    {modo !== "detalle" && data.conciliacion?.conviene_preguntar && (
      <FinanzasConciliar
        moneda={data.moneda}
        saldoCalculado={data.saldo_estimado}
        vecesConciliado={data.conciliacion.veces}
        onListo={() => void cargar()}
      />
    )}
    {!sinAjustes && modo !== "detalle" && (
      <>
        <FinanzasFijos
          moneda={data.moneda}
          confirmados={data.prevision?.fijos_confirmados ?? 0}
          onGuardado={() => void cargar()}
        />
        <AvisosDescartados />
        <FinanzasBuzon />
      </>
    )}
    {modo !== "detalle" && <FinanzasCandidatos onImportado={() => void cargar()} />}

    <div className="card fin-card">
      <div className="fin-head">
        <span className={`fin-badge fin-badge-${data.estado}`}>
          {data.estado === "seguro" ? <ShieldCheck size={14} /> : <AlertTriangle size={14} />}
          {t(`estado.${data.estado}.titulo`)}
        </span>
        <button
          type="button"
          className="fin-editar"
          onClick={() => setConfigurando(true)}
          aria-label={t("editar_politica")}
          title={t("editar_politica")}
        >
          <SlidersHorizontal size={14} />
        </button>
      </div>
      <div className="fin-sub">{t(`estado.${data.estado}.sub`)}</div>
      {modo !== "detalle" && avisoDesdeCuentas}

      {data.sin_datos ? (
        <p className="prose" style={{ marginTop: 14 }}>
          {t("sin_movimientos")}
        </p>
      ) : (
        <>
          <div className="fin-main">
            <div className="fin-main-label">{t("disponible")}</div>
            <div className="fin-main-value">
              {cifra(data.disponible_real, "disponible_real")}
            </div>
            <div className="fin-main-hint">
              {t("disponible_sub")}
            </div>
            {/*
              La doctrina pone esta línea al lado del disponible real porque es
              la que lo vuelve una respuesta: no es lo mismo tener este monto
              con el sueldo entrando mañana que con el sueldo a 26 días.
            */}
            {data.prevision.proximo_ingreso && (
              <div className="fin-main-hint">
                {t("proximo_ingreso", {
                  fecha: diaYMes(data.prevision.proximo_ingreso.fecha, idioma),
                  monto: fmt(data.prevision.proximo_ingreso.monto),
                })}
              </div>
            )}
          </div>

          {/*
            La traza va acá, pegada al disponible real y no al final: quien
            toca un número quiere ver de dónde sale ese número, no bajar
            buscándolo. Abrir otra cifra reemplaza esta, no apila paneles.
          */}
          {abierta && (
            // La key reinicia el panel al tocar otra cifra. Ver el porqué en Traza.tsx.
            // (No se había notado: acá también hay más de una cifra tocable —
            // disponible real, ingresos, gastos, compromisos, previsibles.)
            <Traza
              key={abierta}
              trazas={trazas}
              inicial={abierta}
              moneda={data.moneda}
              onCerrar={() => setAbierta(null)}
            />
          )}

          <ComposicionSaldo data={data} fmt={fmt} />

          <OtrasMonedas monedas={data.monedas ?? []} principal={data.moneda} />

          <div className="fin-rows">
            <FinRow
              label={t("filas.compromisos")}
              ok={data.compromisos.cubiertos}
              okText={t("filas.cubiertos")}
              badText={t("filas.sin_cobertura")}
            />
            {data.prevision.gastos_previsibles.cantidad > 0 && (
              <div className="fin-row">
                <span className="fin-row-label">{t("filas.previsibles")}</span>
                <span className="fin-row-value is-ok">
                  <Check size={13} />
                  {t("filas.contemplados", { cantidad: data.prevision.gastos_previsibles.cantidad })}
                </span>
              </div>
            )}
            <FinRow
              label={t("filas.reserva")}
              ok={data.reserva_protegida}
              okText={t("filas.protegida")}
              badText={t("filas.bajo_minimo")}
            />
            <FinRow
              label={t("filas.objetivos")}
              ok={data.objetivos_en_ritmo}
              okText={data.objetivos_activos === 0 ? t("filas.sin_objetivos") : t("filas.en_ritmo")}
              badText={t("filas.necesitan")}
            />
            <div className="fin-row">
              <span className="fin-row-label">{t("filas.de_vos")}</span>
              <span className={`fin-row-value ${data.estado === "accion" ? "is-bad" : "is-ok"}`}>
                {data.estado === "accion" ? t("filas.una_decision") : t("filas.nada")}
              </span>
            </div>
          </div>

          <button type="button" className="fin-toggle" onClick={() => setDetalles((v) => !v)}>
            <ChevronDown size={13} className={detalles ? "fin-chevron-open" : ""} />
            {detalles ? t("detalles.ocultar") : t("detalles.ver")}
          </button>

          {detalles && (
            <div className="fin-detalles">
              <div className="field-row">
                <span className="field-label">{t("detalles.saldo")}</span>
                <span className="field-value">{cifra(data.saldo_estimado, "saldo_estimado")}</span>
              </div>
              <div className="field-row">
                <span className="field-label">{t("detalles.ingresos")}</span>
                <span className="field-value">{cifra(data.ingresos, "ingresos")}</span>
              </div>
              <div className="field-row">
                <span className="field-label">{t("detalles.gastos")}</span>
                <span className="field-value">{cifra(data.gastos, "gastos")}</span>
              </div>
              <div className="field-row">
                <span className="field-label">
                  {t("detalles.por_pagar")}
                  {data.compromisos.cantidad > 0 && (
                    <span className="field-hint">{t("detalles.pendientes", { cantidad: data.compromisos.cantidad })}</span>
                  )}
                </span>
                <span className="field-value">{cifra(data.compromisos.total, "compromisos")}</span>
              </div>
              {data.prevision.gastos_previsibles.cantidad > 0 && (
                <div className="field-row">
                  <span className="field-label">
                    {t("filas.previsibles")}
                    <span className="field-hint">
                      {t("detalles.detectados", { fecha: diaYMes(data.prevision.gastos_previsibles.hasta, idioma) })}
                    </span>
                  </span>
                  <span className="field-value">
                    {cifra(data.prevision.gastos_previsibles.total, "gastos_previsibles")}
                  </span>
                </div>
              )}
              {data.prevision.gastos_previsibles.detalle.map((p) => (
                <div className="field-row" key={`${p.descripcion}-${p.fecha}`}>
                  <span className="field-label">
                    <span className="field-hint">
                      {diaYMes(p.fecha, idioma)} · {p.descripcion} ({t(`periodicidad.${p.periodicidad}`)})
                    </span>
                  </span>
                  <span className="field-value">{fmt(p.monto)}</span>
                </div>
              ))}
              {/*
                Las cuotas se descuentan del disponible real igual que todo lo
                demás, así que tienen que poder verse acá. Un descuento que no
                se puede rastrear hasta su origen es exactamente lo que hace
                que alguien deje de creerle al número de arriba.
              */}
              {data.prevision.cuotas.cantidad > 0 && (
                <div className="field-row">
                  <span className="field-label">
                    {t("detalles.cuotas")}
                    <span className="field-hint">
                      {t("detalles.en_tramo", { cantidad: String(data.prevision.cuotas.cantidad) })}
                    </span>
                  </span>
                  <span className="field-value">{fmt(data.prevision.cuotas.total)}</span>
                </div>
              )}
              {data.prevision.cuotas.detalle.map((c) => (
                <div className="field-row" key={`cuota-${c.descripcion}-${c.fecha}`}>
                  <span className="field-label">
                    <span className="field-hint">
                      {diaYMes(c.fecha, idioma)} · {c.descripcion}
                    </span>
                  </span>
                  <span className="field-value">{fmt(c.monto)}</span>
                </div>
              ))}
              {/*
                Solo aparece cuando EOS ya aprendió el ritmo. Es la prueba de
                que dejó de necesitar al usuario: descuenta lo que no ve, solo.
              */}
              {data.conciliacion?.aprendido && data.conciliacion.gasto_invisible > 0 && (
                <div className="field-row">
                  <span className="field-label">
                    {t("detalles.no_ve")}
                    <span className="field-hint">
                      {t("detalles.no_ve_sub")}
                    </span>
                  </span>
                  <span className="field-value">{fmt(data.conciliacion.gasto_invisible)}</span>
                </div>
              )}
              <div className="field-row">
                <span className="field-label">{t("detalles.reserva")}</span>
                <span className="field-value">{fmt(data.reserva_minima)}</span>
              </div>
              <div className="field-row">
                <span className="field-label">{t("detalles.ahorro")}</span>
                <span className="field-value">{fmt(data.ahorro_comprometido)}</span>
              </div>
            </div>
          )}
        </>
      )}
    </div>
    </>
  );
}

/**
 * Las otras monedas del usuario.
 *
 * ============================================================
 * POR QUÉ NO ESTÁN SUMADAS AL NÚMERO DE ARRIBA
 * ============================================================
 *
 * Hasta ahora lo estaban, y era un bug: el panel sumaba dólares con guaraníes
 * como si fueran lo mismo, y mostraba un total que no existe en ninguna moneda
 * del mundo. Ahora cada moneda tiene su propia línea de tiempo, su propio
 * disponible real y su propia tarjeta.
 *
 * No se convierten a guaraníes ni se muestra un gran total. El porqué está en
 * el comentario de cabecera de `lib/finanzas/monedas.ts`, pero se resume en
 * que la cotización no la sabe EOS y un total convertido no contesta ninguna
 * pregunta que alguien tenga de verdad.
 *
 * Cada tarjeta dice de dónde salió su punto de partida. "Según lo que
 * declaraste el 20 de agosto" y "desde tu primer movimiento" son dos niveles de
 * certeza muy distintos, y mostrarlos como el mismo número pelado es lo que
 * hace que alguien confíe de más en el segundo.
 */
type CotizacionLeida = { valor: number; obtenida_en: string } | null;

/**
 * La cotización de cada "otra" moneda contra la principal, si existe.
 *
 * Una por moneda, no una lista: con dos o tres monedas distintas da lo mismo
 * dos o tres llamadas chicas que una ruta que agrupe pares -- y así la ruta
 * de lectura (`GET /api/finanzas/cotizacion`) no necesita saber de esta
 * pantalla en particular.
 */
function useCotizaciones(monedas: string[], hasta: string): Map<string, CotizacionLeida> {
  const [cotizaciones, setCotizaciones] = useState<Map<string, CotizacionLeida>>(new Map());
  const clave = monedas.join(",");

  useEffect(() => {
    let vigente = true;
    const lista = clave ? clave.split(",") : [];

    Promise.all(
      lista.map((desde) =>
        fetch(`/api/finanzas/cotizacion?desde=${desde}&hasta=${hasta}`, { cache: "no-store" })
          .then((r) => (r.ok ? r.json() : { disponible: false }))
          .then((d) => [desde, d?.disponible ? { valor: Number(d.valor), obtenida_en: d.obtenida_en } : null] as const)
          .catch(() => [desde, null] as const),
      ),
    ).then((pares) => {
      if (vigente) setCotizaciones(new Map(pares));
    });

    return () => {
      vigente = false;
    };
  }, [clave, hasta]);

  return cotizaciones;
}

function OtrasMonedas({ monedas, principal }: { monedas: BloqueMoneda[]; principal: string }) {
  const t = useTranslations("finanzas.panel.monedas");
  const idioma = useLocale();
  const { dinero } = useFormato();
  const otras = monedas.filter((m) => !m.principal);
  const cotizaciones = useCotizaciones(
    otras.map((m) => m.moneda),
    principal,
  );
  if (otras.length === 0) return null;

  /** De dónde salió el punto de partida de esta moneda. */
  function origenDelSaldo(m: BloqueMoneda): string {
    const fecha = diaYMes(m.punto_de_partida.desde, idioma);
    if (m.punto_de_partida.origen === "cuentas") {
      return t("parte_de", { base: dinero(m.punto_de_partida.base, m.moneda), fecha, cuentas: m.cuentas.length });
    }
    if (m.movimientos_registrados === 0) return t("sin_movimientos");

    // Sin saldo declarado, lo único que EOS puede afirmar es lo que vio pasar.
    return t("contado_desde", { fecha });
  }

  return (
    <div className="fin-monedas">
      <div className="fin-monedas-titulo">{t("titulo")}</div>

      {otras.map((m) => {
        const fmt = (valor: number) => dinero(valor, m.moneda);
        const comprometido =
          m.compromisos.total + m.prevision.cuotas.total + m.prevision.gastos_previsibles.total;
        const cot = cotizaciones.get(m.moneda);

        return (
          <div className={`fin-moneda fin-moneda-${m.estado}`} key={m.moneda}>
            <div className="fin-moneda-head">
              <span className="fin-moneda-nombre">{nombreDeMonedaEn(m.moneda, idioma)}</span>
              <span className="fin-moneda-valor">{fmt(m.disponible_real)}</span>
            </div>

            <div className="fin-moneda-hint">
              {comprometido > 0
                ? t("saldo_comprometido", { monto: fmt(m.saldo_estimado), comprometido: fmt(comprometido) })
                : t("saldo", { monto: fmt(m.saldo_estimado) })}
            </div>

            <div className="fin-moneda-hint">{origenDelSaldo(m)}</div>

            {/*
              Una vista más, nunca un reemplazo -- ver el comentario de
              cabecera de este componente y lib/finanzas/monedas.ts. No
              reemplaza ningún número de arriba: es informativo, y dice de
              dónde sale y de cuándo es, igual que el resto de esta tarjeta.
            */}
            {cot && (
              <div className="fin-moneda-hint fin-moneda-cotizacion">
                {t("google", {
                  monto: dinero(m.disponible_real * cot.valor, principal),
                  fecha: diaYMes(cot.obtenida_en, idioma),
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/**
 * Por qué el disponible real es ese y no el saldo entero.
 *
 * El número grande de arriba contesta "cuánto puedo gastar", pero deja una
 * pregunta abierta que hasta ahora había que ir a buscar en "Ver detalles":
 * dónde está el resto de la plata. Sin esta barra, alguien con 5.000.000 en el
 * banco ve "disponible real: 400.000" y lo lee como un error del sistema.
 *
 * Cada tramo es plata que sigue siendo del usuario; lo que cambia es que ya
 * tiene dueño. Por eso ninguno se pinta de rojo salvo el faltante real.
 */
function ComposicionSaldo({ data, fmt }: { data: EstadoFinanciero; fmt: (v: number) => string }) {
  const t = useTranslations("finanzas.panel");
  const comprometido =
    data.compromisos.total +
    data.prevision.gastos_previsibles.total +
    data.prevision.cuotas.total +
    data.reserva_minima +
    data.ahorro_comprometido;

  const alcanza = data.disponible_real >= 0;

  // Cuando no alcanza, la barra ya no puede representar el saldo: lo asumido
  // es más grande que lo que hay. La escala pasa a ser lo comprometido, y el
  // hueco se ve como lo que es — un tramo que no está cubierto por nada.
  const base = alcanza ? data.saldo_estimado : comprometido;
  if (base <= 0) return null;

  const tramos = [
    { clave: "compromisos", etiqueta: t("composicion.compromisos"), monto: data.compromisos.total },
    {
      clave: "previsibles",
      etiqueta: t("composicion.previsibles"),
      monto: data.prevision.gastos_previsibles.total,
    },
    {
      // Va separado de los previsibles a propósito: una cuota no es algo que
      // EOS dedujo, es algo que el usuario ya firmó. Verla en su propio tramo
      // es lo que hace que el descuento se entienda en vez de sorprender.
      clave: "cuotas",
      etiqueta: t("composicion.cuotas"),
      monto: data.prevision.cuotas.total,
    },
    { clave: "reserva", etiqueta: t("composicion.reserva"), monto: data.reserva_minima },
    { clave: "ahorro", etiqueta: t("composicion.ahorro"), monto: data.ahorro_comprometido },
    alcanza
      ? { clave: "libre", etiqueta: t("composicion.libre"), monto: data.disponible_real }
      : { clave: "faltante", etiqueta: t("composicion.faltante"), monto: -data.disponible_real },
  ].filter((x) => x.monto > 0);

  if (tramos.length === 0) return null;

  return (
    <div className="fin-composicion">
      <div className="fin-comp-label">
        {alcanza ? t("composicion.donde") : t("composicion.supera")}
        <span className="fin-comp-base">{fmt(base)}</span>
      </div>

      <div className="fin-comp-barra" role="img" aria-label={t("composicion.grafico")}>
        {tramos.map((x) => (
          <span
            key={x.clave}
            className={`fin-comp-tramo fin-comp-${x.clave}`}
            style={{ width: `${(x.monto / base) * 100}%` }}
            title={`${x.etiqueta}: ${fmt(x.monto)}`}
          />
        ))}
      </div>

      <div className="fin-comp-lista">
        {tramos.map((x) => (
          <span className="fin-comp-item" key={x.clave}>
            <span className={`fin-comp-punto fin-comp-${x.clave}`} />
            {x.etiqueta}
            <b>{fmt(x.monto)}</b>
          </span>
        ))}
      </div>
    </div>
  );
}

function FinRow({ label, ok, okText, badText }: { label: string; ok: boolean; okText: string; badText: string }) {
  return (
    <div className="fin-row">
      <span className="fin-row-label">{label}</span>
      <span className={`fin-row-value es-frase ${ok ? "is-ok" : "is-bad"}`}>
        {ok ? <Check size={13} /> : <AlertTriangle size={13} />}
        {ok ? okText : badText}
      </span>
    </div>
  );
}

/**
 * La cabeza de Personal: cuatro tarjetas con la respuesta del día.
 *
 * Mismo formato que el resumen de Negocio, a propósito: las dos secciones se
 * leen igual. Cada número sale del mismo estado que la tarjeta completa —que
 * sigue entera en Hoy › ¿Cómo estoy?, con la traza de cada cifra—, así que
 * acá no se calcula nada. El "por día" viene resuelto en `saldo_libre`:
 * el disponible real repartido en los días que faltan hasta el próximo
 * ingreso que EOS ya estimó. Sin ese ingreso, no se inventa un plazo.
 */
function ResumenPersonal({
  data,
  fmt,
  onVerDetalle,
}: {
  data: EstadoFinanciero;
  fmt: (valor: number) => string;
  onVerDetalle?: () => void;
}) {
  const t = useTranslations("finanzas.panel");
  const idioma = useLocale();
  const ingreso = data.prevision.proximo_ingreso;
  const porDia = ingreso ? data.saldo_libre.por_dia : null;
  const { total: porPagar, cantidad: cuantos } = data.saldo_libre.pagos;
  const tono = data.estado === "seguro" ? "ok" : data.estado === "atencion" ? "av" : "mal";

  return (
    <div className="neg-resumen is-negocio is-personal" aria-label={t("resumen.titulo")}>
      <button type="button" className="neg-resumen-card is-primary" onClick={onVerDetalle}>
        <ShieldCheck size={17} />
        <span>{t("disponible")}</span>
        <strong>{fmt(data.disponible_real)}</strong>
        <small>
          <span className={`neg-pill is-${tono}`}>{t(`estado.${data.estado}.corto`)}</span>
        </small>
      </button>
      <button type="button" className="neg-resumen-card" onClick={onVerDetalle}>
        <CalendarDays size={17} />
        <span>{t("resumen.dia_a_dia")}</span>
        <strong>{porDia === null ? fmt(data.saldo_estimado) : fmt(Math.floor(porDia))}</strong>
        <small>
          {porDia === null || !ingreso
            ? t("resumen.saldo_hoy")
            : t("resumen.por_dia", { fecha: diaYMes(ingreso.fecha, idioma) })}
        </small>
      </button>
      <button type="button" className="neg-resumen-card" onClick={onVerDetalle}>
        <Receipt size={17} />
        <span>{t("resumen.lo_que_viene")}</span>
        <strong>{fmt(porPagar)}</strong>
        <small>
          {t("resumen.pagos", { cantidad: cuantos })}
        </small>
      </button>
      <button type="button" className="neg-resumen-card" onClick={onVerDetalle}>
        <Lock size={17} />
        <span>{t("detalles.reserva")}</span>
        <strong>{fmt(data.reserva_minima)}</strong>
        <small className={data.reserva_protegida ? "" : "is-alert"}>
          {data.desde_cuentas
            ? t("resumen.sin_definir")
            : data.reserva_protegida
              ? t("resumen.no_se_toca")
              : t("filas.bajo_minimo")}
        </small>
      </button>
    </div>
  );
}
