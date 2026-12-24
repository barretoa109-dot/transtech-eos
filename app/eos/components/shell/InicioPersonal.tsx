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

import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";
import { diaDelMes, relativo } from "@/lib/eos/fecha-corta";
import { formatearMonto } from "@/lib/finanzas/formato";
import type { Escudo } from "@/lib/finanzas/escudo";
import type { SaldoLibre } from "@/lib/finanzas/saldoLibre";
import type { Trazado } from "@/lib/finanzas/trazabilidad";
import FinanzasCandidatos from "../FinanzasCandidatos";
import FinanzasConciliar from "../FinanzasConciliar";
import Traza from "../Traza";
import Hoja from "./Hoja";
import { BarraLibre, PuedoComprarlo, ResumenEscudo } from "./InicioAncho";
import { Grupo, LineaDeTiempo, NumeroGrande, VerTodos, soloNumero, type EventoLinea } from "./piezas";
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

type EventoCalendario = { fecha: string; descripcion: string; monto: number; direccion: "entra" | "sale" };

type Movimiento = {
  id: string;
  tipo: "ingreso" | "gasto";
  monto: number;
  moneda: string;
  descripcion: string;
  fecha: string;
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
  const hayTraza = estado?.trazas?.some((t) => t.cifra === "disponible_real") ?? false;
  const otrasMonedas = (estado?.monedas ?? []).filter((m) => !m.principal && !m.sin_datos);

  const saldoALaVista = lectura === "lista" && estado !== null && !estado.sin_datos;

  /*
   * El calendario pide los datos base; el saldo ya sale con el de las cuentas.
   * Mientras falten, se muestran los mismos pagos que el saldo está
   * descontando: decir que no hay ninguno sería mentira.
   */
  const deLaTraza: EventoCalendario[] = (estado?.trazas ?? [])
    .flatMap((t) => (t.tipo === "suma" && DE_PAGOS.includes(t.cifra) ? t.partidas : []))
    .map((p) => ({ ...p, direccion: "sale" as const }))
    .sort((a, b) => a.fecha.localeCompare(b.fecha));

  const linea: EventoLinea[] = (eventos.length > 0 ? eventos : deLaTraza).slice(0, 4).map((e, i) => ({
    clave: `${e.fecha}-${e.descripcion}-${i}`,
    fecha: e.fecha,
    titulo: e.direccion === "entra" ? `Cobrás: ${e.descripcion}` : e.descripcion,
    monto: Math.abs(e.monto),
    moneda,
    entra: e.direccion === "entra",
  }));

  const faltaBase = lectura === "sin-configurar" || (lectura === "lista" && estado?.desde_cuentas === true);
  const conciliar = lectura === "lista" && estado?.conciliacion?.conviene_preguntar ? estado.conciliacion : null;
  const paraAtender = (vencidos > 0 ? 1 : 0) + (cobros > 0 ? 1 : 0) + (aprobaciones > 0 ? 1 : 0) + (faltaBase ? 1 : 0) + (conciliar ? 1 : 0);

  const atender = paraAtender > 0 ? (
      <Grupo titulo="Para atender" cantidad={paraAtender}>
        {vencidos > 0 ? (
          <div className="eo-fila">
            <span className="eo-icono suelto eo-atencion">
              <CalendarClock size={24} />
            </span>
            <span className="eo-fila-texto">
              <b>{vencidos === 1 ? "Un pago vencido" : `${vencidos} pagos vencidos`}</b>
              <small>Si ya lo pagaste, registralo</small>
            </span>
            <button type="button" className="eo-pildora" onClick={() => irA("pagos", "fijos")}>
              Ver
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
              <b>Completá tus datos base</b>
              <small>Tu reserva y tu ahorro. Una sola vez</small>
            </span>
            <button type="button" className="eo-pildora" onClick={() => irA("ajustes", "base")}>
              Completar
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
      <Grupo titulo="Próximos pagos" cantidad={libre?.pagos.cantidad}>
        <LineaDeTiempo eventos={linea} conSimbolo={ancho} />
        <div className="eo-ver-par">
          <VerTodos onClick={() => irA("pagos", "calendario")} />
          {ancho ? <VerTodos onClick={() => irA("pagos", "fijos")}>Agregar un pago</VerTodos> : null}
        </div>
      </Grupo>
    ) : lectura === "lista" ? (
      <Grupo titulo="Próximos pagos">
        <p className="eo-vacio">
          {vencidos > 0
            ? "No hay nada nuevo por vencer. Los vencidos te esperan en Pagos."
            : "Cargá lo que pagás todos los meses y EOS lo descuenta de tu saldo."}
        </p>
        <VerTodos onClick={() => irA("pagos", "fijos")}>{vencidos > 0 ? "Ir a Pagos" : "Cargar mis pagos"}</VerTodos>
      </Grupo>
    ) : null;

  const ultimos = movimientos.length > 0 ? (
      <Grupo titulo="Últimos movimientos">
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
                <b>{m.descripcion || "Sin detalle"}</b>
                <small>
                  {relativo(m.fecha)} · {m.etiqueta}
                </small>
              </span>
              <span className="eo-fila-monto eo-plata">
                {entra ? "+" : ""}
                {soloNumero(Math.abs(m.monto), m.moneda)}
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
        <h1>Saldo Libre Real</h1>

        {lectura === "cargando" ? (
          <div className="eo-espera" role="status" aria-label="Calculando tu saldo libre">
            <i />
            <i />
          </div>
        ) : saldoALaVista && libre ? (
          <button
            type="button"
            className="eo-saldo"
            disabled={!hayTraza}
            aria-label={`${formatearMonto(libre.monto, moneda)}. Ver de dónde sale`}
            onClick={() => setVerTraza(true)}
          >
            <NumeroGrande valor={libre.monto} moneda={moneda} />
            <span className="eo-saldo-pie">
              {libre.monto < 0 ? (
                "Te falta para cubrir lo que viene"
              ) : libre.hasta_un_ingreso && libre.por_dia !== null ? (
                <>
                  <span className="eo-plata">{formatearMonto(Math.floor(libre.por_dia), moneda)}</span> por día hasta
                  cobrar el {diaDelMes(libre.hasta)}
                </>
              ) : (
                `Ya descontado lo que vence antes del ${diaDelMes(libre.hasta)}`
              )}
              {hayTraza ? <ChevronRight size={18} /> : null}
            </span>
          </button>
        ) : (
          <div className="eo-saldo-vacio">
            {lectura === "sin-modulo" ? (
              <>
                <p>Con el Panel financiero, EOS te dice cuánto podés gastar sin quedarte corto.</p>
                <SoloEnWeb>
                  <a className="eo-boton" href="/planes">
                    Ver cómo sumarlo
                  </a>
                </SoloEnWeb>
              </>
            ) : lectura === "error" ? (
              <>
                <p>No pudimos leer tus finanzas. Tus datos están; falló la lectura.</p>
                <button
                  type="button"
                  className="eo-boton"
                  onClick={() => {
                    setLectura("cargando");
                    void cargar();
                  }}
                >
                  Probar de nuevo
                </button>
              </>
            ) : lectura === "sin-configurar" ? (
              <>
                <p>Decile a EOS cuánta plata tenés hoy y acá vas a ver cuánto podés gastar.</p>
                <button type="button" className="eo-boton" onClick={() => irA("cuentas", "cuentas")}>
                  Cargar mi saldo
                </button>
              </>
            ) : (
              <>
                <p>Anotá tu primer gasto o ingreso y acá aparece cuánto te queda libre.</p>
                <button type="button" className="eo-boton" onClick={() => capturar()}>
                  Anotar algo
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
                ? "apartados para pagos, reserva y ahorro"
                : "comprometidos"
            }
          />
        ) : null}

        {otrasMonedas.length > 0 ? (
          <p className="eo-otras">
            También:{" "}
            <span className="eo-plata">
              {otrasMonedas.map((m) => formatearMonto(m.disponible_real, m.moneda)).join(" · ")}
            </span>
          </p>
        ) : null}
      </div>

      <div className="eo-acciones">
        <button type="button" onClick={() => capturar()}>
          <span className="eo-redondo">
            <Pencil size={22} />
          </span>
          Anotar
        </button>
        <button type="button" onClick={ancho ? subirArchivo : sacarFoto}>
          <span className="eo-redondo">
            <Camera size={22} />
          </span>
          Foto o extracto
        </button>
        <button
          type="button"
          onClick={() => (campoCompra.current ? campoCompra.current.focus() : irA("metas", "comprar"))}
        >
          <span className="eo-redondo">
            <ShoppingBag size={22} />
          </span>
          ¿Puedo comprarlo?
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

      <Hoja abierta={verTraza} titulo="De dónde sale" onCerrar={() => setVerTraza(false)}>
        {estado ? (
          <Traza trazas={estado.trazas} inicial="disponible_real" moneda={moneda} onCerrar={() => setVerTraza(false)} />
        ) : null}
      </Hoja>
    </div>
  );
}

/** Lo que el Escudo encontró y nadie miró todavía. */
export function FilaEscudo({ cantidad }: { cantidad: number }) {
  const { irA } = useShell();
  if (cantidad === 0) return null;

  return (
    <div className="eo-fila">
      <span className="eo-icono suelto">
        <ShieldCheck size={24} />
      </span>
      <span className="eo-fila-texto">
        <b>{cantidad === 1 ? "Un cobro para revisar" : `${cantidad} cobros para revisar`}</b>
        <small>{cantidad === 1 ? "Lo encontró" : "Los encontró"} tu Escudo</small>
      </span>
      <button type="button" className="eo-pildora" onClick={() => irA("escudo")}>
        Ver
      </button>
    </div>
  );
}

export function FilaAprobaciones({ cantidad }: { cantidad: number }) {
  const { irA } = useShell();
  if (cantidad === 0) return null;

  return (
    <div className="eo-fila">
      <span className="eo-icono suelto">
        <BadgeCheck size={24} />
      </span>
      <span className="eo-fila-texto">
        <b>EOS espera tu sí</b>
        <small>{cantidad === 1 ? "Una acción por aprobar" : `${cantidad} acciones por aprobar`}</small>
      </span>
      <button type="button" className="eo-pildora" onClick={() => irA("aprobaciones")}>
        Ver
      </button>
    </div>
  );
}
