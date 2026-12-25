"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  BadgeCheck,
  CalendarClock,
  Camera,
  ChevronRight,
  Pencil,
  ShieldCheck,
  ShoppingBag,
  SlidersHorizontal,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";
import { cercania, diaDelMes, diaYMes } from "@/lib/eos/fecha-corta";
import type { Escudo } from "@/lib/finanzas/escudo";
import type { SaldoLibre } from "@/lib/finanzas/saldoLibre";
import type { Trazado } from "@/lib/finanzas/trazabilidad";
import { claveDeCategoria } from "@/lib/regional/textos";
import FinanzasCandidatos from "../FinanzasCandidatos";
import FinanzasConciliar from "../FinanzasConciliar";
import { useFormato } from "../regional/ProveedorRegional";
import Traza from "../Traza";
import Hoja from "./Hoja";
import { BarraLibre, PuedoComprarlo, ResumenEscudo } from "./InicioAncho";
import type { Nombrado } from "@/lib/regional/frases";
import { useNombre } from "../regional/useFrases";
import { Grupo, LineaDeTiempo, NumeroGrande, VerTodos, plata, soloNumero, type EventoLinea } from "./piezas";
import { useShell } from "./ShellContext";
import { useAncho } from "./useAncho";

/** Lo que el Inicio usa de `/api/finanzas/estado`. */
type Estado = {
  configurado: true;
  sin_datos: boolean;
  desde_cuentas?: boolean;
  moneda: string;
  saldo_estimado: number;
  saldo_libre: SaldoLibre;
  trazas: Trazado[];
  conciliacion?: { veces: number; conviene_preguntar: boolean };
  monedas?: { moneda: string; principal: boolean; sin_datos: boolean; disponible_real: number }[];
};

type EventoCalendario = Nombrado & { fecha: string; monto: number; direccion: "entra" | "sale" };

type Movimiento = {
  id: string;
  tipo: "ingreso" | "gasto";
  monto: number;
  moneda: string;
  descripcion: string;
  fecha: string;
  categoria: string;
  etiqueta: string;
};

/** Las cifras del saldo que son pagos por venir, con su fecha. */
const DE_PAGOS = ["compromisos", "gastos_previsibles", "cuotas"];

type Lectura = "cargando" | "sin-modulo" | "error" | "sin-configurar" | "lista";

async function leer<T>(url: string): Promise<{ status: number; datos: T | null }> {
  try {
    const r = await fetch(url, { cache: "no-store" });
    return { status: r.status, datos: r.ok ? ((await r.json()) as T) : null };
  } catch {
    return { status: 0, datos: null };
  }
}

/**
 * El Inicio de Personal: cuánto podés gastar de verdad.
 *
 * Un solo número manda. Debajo, en orden: qué hacer con él, lo que pide
 * atención, lo que viene y lo último que pasó. Los números llegan calculados
 * del servidor; acá no se recalcula nada.
 */
export default function InicioPersonal({
  version,
  vencidos,
  escudo,
  aprobaciones,
}: {
  /** Sube cuando se anotó algo: se vuelve a leer todo. */
  version: number;
  vencidos: number;
  /** Lo que el Escudo encontró. `null` mientras no se sabe. */
  escudo: Escudo | null;
  aprobaciones: number;
}) {
  const t = useTranslations("inicio");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const f = useFormato();
  const nombrar = useNombre();
  const { irA, capturar, sacarFoto, subirArchivo } = useShell();
  const ancho = useAncho();
  const cobros = escudo?.hallazgos.length ?? 0;
  const campoCompra = useRef<HTMLInputElement | null>(null);
  const [lectura, setLectura] = useState<Lectura>("cargando");
  const [estado, setEstado] = useState<Estado | null>(null);
  const [eventos, setEventos] = useState<EventoCalendario[]>([]);
  const [movimientos, setMovimientos] = useState<Movimiento[]>([]);
  const [verTraza, setVerTraza] = useState(false);

  const cargar = useCallback(async () => {
    const [e, c, d] = await Promise.all([
      leer<Estado | { configurado: false }>("/api/finanzas/estado"),
      leer<{ configurado: boolean; eventos?: EventoCalendario[] }>("/api/finanzas/calendario"),
      leer<{ movimientos?: Movimiento[] }>("/api/finanzas/diario?ventana=mes"),
    ]);

    setEventos(c.datos?.eventos ?? []);
    setMovimientos(d.datos?.movimientos ?? []);

    if (e.status === 403) setLectura("sin-modulo");
    else if (!e.datos) setLectura("error");
    else if (!e.datos.configurado) setLectura("sin-configurar");
    else {
      setEstado(e.datos);
      setLectura("lista");
    }
  }, []);

  useEffect(() => {
    const espera = window.setTimeout(() => void cargar(), 0);
    return () => window.clearTimeout(espera);
  }, [cargar, version]);

  const libre = estado?.saldo_libre;
  const moneda = estado?.moneda ?? "PYG";
  const hayTraza = estado?.trazas?.some((x) => x.cifra === "disponible_real") ?? false;
  const otrasMonedas = (estado?.monedas ?? []).filter((m) => !m.principal && !m.sin_datos);

  const saldoALaVista = lectura === "lista" && estado !== null && !estado.sin_datos;

  /*
   * El calendario pide los datos base; el saldo ya sale con el de las cuentas.
   * Mientras falten, se muestran los mismos pagos que el saldo está
   * descontando: decir que no hay ninguno sería mentira.
   */
  const deLaTraza: EventoCalendario[] = (estado?.trazas ?? [])
    .flatMap((x) => (x.tipo === "suma" && DE_PAGOS.includes(x.cifra) ? x.partidas : []))
    .map((p) => ({ ...p, direccion: "sale" as const }))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));

  const linea: EventoLinea[] = (eventos.length > 0 ? eventos : deLaTraza).slice(0, 4).map((e, i) => ({
    clave: `${e.fecha}-${e.descripcion}-${i}`,
    fecha: e.fecha,
    titulo: e.direccion === "entra" ? t("cobras", { descripcion: nombrar(e) }) : nombrar(e),
    monto: Math.abs(e.monto),
    moneda,
    entra: e.direccion === "entra",
  }));

  const faltaBase = lectura === "sin-configurar" || (lectura === "lista" && estado?.desde_cuentas === true);
  const conciliar = lectura === "lista" && estado?.conciliacion?.conviene_preguntar ? estado.conciliacion : null;
  const paraAtender = (vencidos > 0 ? 1 : 0) + (cobros > 0 ? 1 : 0) + (aprobaciones > 0 ? 1 : 0) + (faltaBase ? 1 : 0) + (conciliar ? 1 : 0);

  const atender = paraAtender > 0 ? (
      <Grupo titulo={t("atender.titulo")} cantidad={paraAtender}>
        {vencidos > 0 ? (
          <div className="eo-fila">
            <span className="eo-icono suelto eo-atencion">
              <CalendarClock size={24} />
            </span>
            <span className="eo-fila-texto">
              <b>{t("atender.vencidos", { n: vencidos })}</b>
              <small>{t("atender.vencidos_ayuda")}</small>
            </span>
            <button type="button" className="eo-pildora" onClick={() => irA("pagos", "fijos")}>
              {tc("acciones.ver")}
            </button>
          </div>
        ) : null}
        <FilaEscudo cantidad={cobros} />
        <FilaAprobaciones cantidad={aprobaciones} />
        {faltaBase ? (
          <div className="eo-fila">
            <span className="eo-icono suelto">
              <SlidersHorizontal size={24} />
            </span>
            <span className="eo-fila-texto">
              <b>{t("atender.base")}</b>
              <small>{t("atender.base_ayuda")}</small>
            </span>
            <button type="button" className="eo-pildora" onClick={() => irA("ajustes", "base")}>
              {t("atender.completar")}
            </button>
          </div>
        ) : null}
        {conciliar && estado ? (
          <div className="eo-conciliar">
            <FinanzasConciliar
              compacto
              moneda={moneda}
              saldoCalculado={estado.saldo_estimado}
              vecesConciliado={conciliar.veces}
              onListo={() => void cargar()}
            />
          </div>
        ) : null}
      </Grupo>
    ) : null;

  const candidatos = <FinanzasCandidatos onImportado={() => void cargar()} />;

  const pagos = linea.length > 0 ? (
      <Grupo titulo={t("pagos.titulo")} cantidad={libre?.pagos.cantidad}>
        <LineaDeTiempo eventos={linea} conSimbolo={ancho} />
        <div className="eo-ver-par">
          <VerTodos onClick={() => irA("pagos", "calendario")} />
          {ancho ? <VerTodos onClick={() => irA("pagos", "fijos")}>{t("pagos.agregar")}</VerTodos> : null}
        </div>
      </Grupo>
    ) : lectura === "lista" ? (
      <Grupo titulo={t("pagos.titulo")}>
        <p className="eo-vacio">
          {vencidos > 0
            ? t("pagos.solo_vencidos")
            : t("pagos.vacio")}
        </p>
        <VerTodos onClick={() => irA("pagos", "fijos")}>{vencidos > 0 ? t("pagos.ir") : t("pagos.cargar")}</VerTodos>
      </Grupo>
    ) : null;

  const ultimos = movimientos.length > 0 ? (
      <Grupo titulo={t("ultimos")}>
        {movimientos.slice(0, 3).map((m) => {
          // Una devolución es un gasto de monto negativo: entró plata.
          const entra = m.tipo === "ingreso" || m.monto < 0;
          return (
            <button
              key={m.id}
              type="button"
              className="eo-fila"
              onClick={() => irA("movimientos", "movimientos")}
            >
              <span className="eo-fila-texto">
                <b>{m.descripcion || tc("estados.sin_detalle")}</b>
                <small>
                  {tc("fecha.relativa", { cuando: cercania(m.fecha), fecha: diaYMes(m.fecha, idioma) })} ·{" "}
                  {tc.has(claveDeCategoria(m.categoria)) ? tc(claveDeCategoria(m.categoria)) : m.etiqueta}
                </small>
              </span>
              <span className="eo-fila-monto eo-plata">
                {entra ? "+" : ""}
                {soloNumero(Math.abs(m.monto), m.moneda, f.dinero)}
              </span>
            </button>
          );
        })}
        <VerTodos onClick={() => irA("movimientos", "movimientos")} />
      </Grupo>
    ) : null;

  return (
    <div className="eo-inicio">
      <div className="eo-protagonista">
        <h1>{t("titulo")}</h1>

        {lectura === "cargando" ? (
          <div className="eo-espera" role="status" aria-label={t("calculando")}>
            <i />
            <i />
          </div>
        ) : saldoALaVista && libre ? (
          <button
            type="button"
            className="eo-saldo"
            disabled={!hayTraza}
            aria-label={t("saldo_abrir", { monto: f.dinero(libre.monto, moneda) })}
            onClick={() => setVerTraza(true)}
          >
            <NumeroGrande valor={libre.monto} moneda={moneda} />
            <span className="eo-saldo-pie">
              {libre.monto < 0 ? (
                t("falta")
              ) : libre.hasta_un_ingreso && libre.por_dia !== null ? (
                <span>
                  {t.rich("por_dia", {
                    plata,
                    monto: f.dinero(Math.floor(libre.por_dia), moneda),
                    dia: diaDelMes(libre.hasta, undefined, idioma),
                  })}
                </span>
              ) : (
                t("ya_descontado", { dia: diaDelMes(libre.hasta, undefined, idioma) })
              )}
              {hayTraza ? <ChevronRight size={18} /> : null}
            </span>
          </button>
        ) : (
          <div className="eo-saldo-vacio">
            {lectura === "sin-modulo" ? (
              <>
                <p>{t("sin_modulo")}</p>
                <SoloEnWeb>
                  <a className="eo-boton" href="/planes">
                    {t("sumar")}
                  </a>
                </SoloEnWeb>
              </>
            ) : lectura === "error" ? (
              <>
                <p>{t("error")}</p>
                <button
                  type="button"
                  className="eo-boton"
                  onClick={() => {
                    setLectura("cargando");
                    void cargar();
                  }}
                >
                  {tc("acciones.reintentar")}
                </button>
              </>
            ) : lectura === "sin-configurar" ? (
              <>
                <p>{t("sin_configurar")}</p>
                <button type="button" className="eo-boton" onClick={() => irA("cuentas", "cuentas")}>
                  {t("cargar_saldo")}
                </button>
              </>
            ) : (
              <>
                <p>{t("sin_datos")}</p>
                <button type="button" className="eo-boton" onClick={() => capturar()}>
                  {t("anotar_algo")}
                </button>
              </>
            )}
          </div>
        )}

        {ancho && saldoALaVista && libre ? (
          <BarraLibre
            total={estado.saldo_estimado}
            libre={libre.monto}
            moneda={moneda}
            // Con reserva o ahorro cargados, no todo lo apartado es para pagar algo.
            apartado={
              estado.saldo_estimado - libre.monto - libre.pagos.total >= 1
                ? "pagos_y_ahorro"
                : "comprometidos"
            }
          />
        ) : null}

        {otrasMonedas.length > 0 ? (
          <p className="eo-otras">
            {t.rich("tambien", {
              plata,
              montos: otrasMonedas.map((m) => f.dinero(m.disponible_real, m.moneda)).join(" · "),
            })}
          </p>
        ) : null}
      </div>

      <div className="eo-acciones">
        <button type="button" onClick={() => capturar()}>
          <span className="eo-redondo">
            <Pencil size={22} />
          </span>
          {tc("acciones.anotar")}
        </button>
        <button type="button" onClick={ancho ? subirArchivo : sacarFoto}>
          <span className="eo-redondo">
            <Camera size={22} />
          </span>
          {t("foto")}
        </button>
        <button
          type="button"
          onClick={() => (campoCompra.current ? campoCompra.current.focus() : irA("metas", "comprar"))}
        >
          <span className="eo-redondo">
            <ShoppingBag size={22} />
          </span>
          {t("comprar")}
        </button>
      </div>

      {ancho ? (
        <>
          {saldoALaVista && libre && libre.monto > 0 ? (
            <PuedoComprarlo libre={libre.monto} moneda={moneda} campo={campoCompra} />
          ) : null}
          <div className="eo-columnas">
            <div>
              {pagos}
              {ultimos}
            </div>
            <div>
              <ResumenEscudo datos={escudo} hayQueRevisar={movimientos.length > 0} />
              {atender}
              {candidatos}
            </div>
          </div>
        </>
      ) : (
        <div className="eo-dos">
          <div className="eo-dos-b">
            {atender}
            {candidatos}
          </div>
          <div className="eo-dos-a">{pagos}</div>
          <div className="eo-dos-b">{ultimos}</div>
        </div>
      )}

      <Hoja abierta={verTraza} titulo={t("de_donde_sale")} onCerrar={() => setVerTraza(false)}>
        {estado ? (
          <Traza trazas={estado.trazas} inicial="disponible_real" moneda={moneda} onCerrar={() => setVerTraza(false)} />
        ) : null}
      </Hoja>
    </div>
  );
}

/** Lo que el Escudo encontró y nadie miró todavía. */
export function FilaEscudo({ cantidad }: { cantidad: number }) {
  const t = useTranslations("inicio.atender");
  const tc = useTranslations("common");
  const { irA } = useShell();
  if (cantidad === 0) return null;

  return (
    <div className="eo-fila">
      <span className="eo-icono suelto">
        <ShieldCheck size={24} />
      </span>
      <span className="eo-fila-texto">
        <b>{t("cobros", { n: cantidad })}</b>
        <small>{t("cobros_ayuda", { n: cantidad })}</small>
      </span>
      <button type="button" className="eo-pildora" onClick={() => irA("escudo")}>
        {tc("acciones.ver")}
      </button>
    </div>
  );
}

export function FilaAprobaciones({ cantidad }: { cantidad: number }) {
  const t = useTranslations("inicio.atender");
  const tc = useTranslations("common");
  const { irA } = useShell();
  if (cantidad === 0) return null;

  return (
    <div className="eo-fila">
      <span className="eo-icono suelto">
        <BadgeCheck size={24} />
      </span>
      <span className="eo-fila-texto">
        <b>{t("aprobar")}</b>
        <small>{t("aprobar_ayuda", { n: cantidad })}</small>
      </span>
      <button type="button" className="eo-pildora" onClick={() => irA("aprobaciones")}>
        {tc("acciones.ver")}
      </button>
    </div>
  );
}
