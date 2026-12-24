"use client";

import { useCallback, useEffect, useState, type ReactNode } from "react";
import { CalendarClock, ChevronRight, CircleAlert, FileText, HandCoins, ShoppingCart, Tag } from "lucide-react";

import { formatearMonto } from "@/lib/finanzas/formato";
import type { Escudo } from "@/lib/finanzas/escudo";
import type { SaldoLibreNegocio } from "@/lib/empresa/saldoLibre";
import { NegocioSinLeer, SinGestion } from "../NegocioView";
import { useNegocio } from "../negocio/useNegocio";
import { seccionDeParte } from "../espacios";
import Hoja from "./Hoja";
import { BarraLibre, ResumenEscudo } from "./InicioAncho";
import { FilaAprobaciones, FilaEscudo } from "./InicioPersonal";
import { Grupo, LineaDeTiempo, NumeroGrande, SaldoPorCargar, VerTodos, soloNumero, type EventoLinea } from "./piezas";
import { useShell } from "./ShellContext";
import { useAncho } from "./useAncho";

/**
 * El Inicio del negocio: cuánto de la caja es tuyo de verdad.
 *
 * El número sale de `/api/empresa/saldo-libre`: la caja menos lo que vence en
 * 30 días. Sin caja cargada no se inventa: se pide.
 */
export default function InicioNegocio({
  version,
  vencidos,
  escudo,
  aprobaciones,
  briefing,
  indicadores,
}: {
  version: number;
  vencidos: number;
  /** Lo que el Escudo encontró. `null` mientras no se sabe. */
  escudo: Escudo | null;
  aprobaciones: number;
  /** El resumen que EOS preparó hoy, si hay. */
  briefing: string | null;
  /** Lo que ve quien no tiene el módulo de gestión. */
  indicadores: ReactNode;
}) {
  const { irA, capturar } = useShell();
  const ancho = useAncho();
  const cobros = escudo?.hallazgos.length ?? 0;
  const { pulso, avisos, vencidas, sinModulo, error, cargando, cargar, reintentar } = useNegocio();
  const [monedas, setMonedas] = useState<SaldoLibreNegocio[] | null>(null);
  const [fallo, setFallo] = useState(false);
  const [verDetalle, setVerDetalle] = useState(false);

  const cargarSaldo = useCallback(
    () =>
      fetch("/api/empresa/saldo-libre", { cache: "no-store" })
        .then((r) => {
          // Sin empresa todavía (409) no hay caja: se pide, igual que con la caja vacía.
          if (r.status === 409) return { monedas: [] };
          if (!r.ok) throw new Error("SALDO");
          return r.json();
        })
        .then((d: { monedas?: SaldoLibreNegocio[] }) => {
          setMonedas(d.monedas ?? []);
          setFallo(false);
        })
        .catch(() => setFallo(true)),
    [],
  );

  useEffect(() => {
    void cargarSaldo();
    if (version > 0) void cargar();
  }, [cargarSaldo, cargar, version]);

  if (sinModulo) {
    return (
      <div className="eo-inicio">
        <h1 className="eo-solo-lectores">Tu negocio</h1>
        <SinGestion />
        {indicadores}
      </div>
    );
  }

  const principal = monedas?.find((m) => m.moneda === "PYG") ?? monedas?.[0] ?? null;
  const otras = (monedas ?? []).filter((m) => m !== principal && m.monto !== null);
  const moneda = principal?.moneda ?? "PYG";
  const pagos = principal?.detalle ?? [];
  const paraAtender = avisos.length + (vencidos > 0 ? 1 : 0) + (cobros > 0 ? 1 : 0) + (aprobaciones > 0 ? 1 : 0);

  const linea: EventoLinea[] = pagos.slice(0, 4).map((p, i) => ({
    clave: `${p.fecha}-${p.descripcion}-${i}`,
    fecha: p.fecha,
    titulo: p.descripcion,
    monto: p.monto,
    moneda,
    vencido: p.vencido,
  }));

  const atender = paraAtender > 0 ? (
      <Grupo titulo="Para atender" cantidad={paraAtender}>
        {avisos.map((a) => (
          <div className="eo-fila" key={a.clave}>
            <span className={`eo-icono suelto${a.tono === "mal" ? " eo-atencion" : ""}`}>
              <CircleAlert size={24} />
            </span>
            <span className="eo-fila-texto eo-fila-frase">{a.texto}</span>
            <button type="button" className="eo-pildora" onClick={() => irA(seccionDeParte("negocio", a.ir), a.ir)}>
              {a.accion}
            </button>
          </div>
        ))}
        {vencidos > 0 ? (
          <div className="eo-fila">
            <span className="eo-icono suelto eo-atencion">
              <CalendarClock size={24} />
            </span>
            <span className="eo-fila-texto">
              <b>{vencidos === 1 ? "Un pago fijo vencido" : `${vencidos} pagos fijos vencidos`}</b>
              <small>Si ya lo pagaste, registralo</small>
            </span>
            <button type="button" className="eo-pildora" onClick={() => irA("compras", "fijos")}>
              Ver
            </button>
          </div>
        ) : null}
        <FilaEscudo cantidad={cobros} />
        <FilaAprobaciones cantidad={aprobaciones} />
      </Grupo>
    ) : !cargando && !error && pulso.sinVentas ? (
      <Grupo titulo="Para empezar">
        <div className="eo-fila">
          <span className="eo-icono suelto">
            <Tag size={24} />
          </span>
          <span className="eo-fila-texto">
            <b>Anotá tu primera venta</b>
            <small>Escribí «vendí 2 a 50 mil» y listo</small>
          </span>
          <button type="button" className="eo-pildora" onClick={() => capturar("venta")}>
            Anotar
          </button>
        </div>
      </Grupo>
    ) : null;

  const porPagar = linea.length > 0 ? (
      <Grupo titulo="Próximos pagos" cantidad={principal?.pagos.cantidad}>
        <LineaDeTiempo eventos={linea} conSimbolo={ancho} />
        <VerTodos onClick={() => irA("compras", "pagar")} />
      </Grupo>
    ) : null;

  const resumen = briefing ? (
      <Grupo titulo="Briefing del día">
        <button type="button" className="eo-fila" onClick={() => irA("numeros", "briefing")}>
          <span className="eo-icono">
            <FileText size={22} />
          </span>
          <span className="eo-fila-texto">
            <b className="eo-dos-lineas">{briefing}</b>
            <small>El resumen que EOS te preparó hoy</small>
          </span>
          <ChevronRight size={20} className="eo-suave" />
        </button>
      </Grupo>
    ) : null;

  return (
    <div className="eo-inicio">
      <div className="eo-protagonista">
        <h1>Saldo Libre Real</h1>

        {fallo ? (
          <div className="eo-saldo-vacio">
            <p>No pudimos calcular tu saldo libre. Tus datos están; falló la lectura.</p>
            <button type="button" className="eo-boton" onClick={() => void cargarSaldo()}>
              Probar de nuevo
            </button>
          </div>
        ) : monedas === null ? (
          <div className="eo-espera" role="status" aria-label="Calculando el saldo libre del negocio">
            <i />
            <i />
          </div>
        ) : principal && principal.monto !== null ? (
          <button
            type="button"
            className="eo-saldo"
            aria-label={`${formatearMonto(principal.monto, moneda)}. Ver de dónde sale`}
            onClick={() => setVerDetalle(true)}
          >
            <NumeroGrande valor={principal.monto} moneda={moneda} />
            <span className="eo-saldo-pie">
              {principal.monto < 0
                ? "Te falta para cubrir lo que viene"
                : `Ya descontados ${principal.dias} días de pagos`}
              <ChevronRight size={18} />
            </span>
          </button>
        ) : (
          <SaldoPorCargar
            falta="Falta cargar cuánto hay en la caja"
            accion="Cargar la caja"
            onCargar={() => irA("numeros", "caja")}
          />
        )}

        {ancho && !fallo && principal && principal.monto !== null ? (
          <BarraLibre
            total={principal.caja ?? 0}
            libre={principal.monto}
            moneda={moneda}
            apartado="comprometidos"
          />
        ) : null}

        {otras.length > 0 ? (
          <p className="eo-otras">
            También:{" "}
            <span className="eo-plata">{otras.map((m) => formatearMonto(m.monto ?? 0, m.moneda)).join(" · ")}</span>
          </p>
        ) : null}
      </div>

      <div className="eo-acciones">
        <button type="button" onClick={() => capturar("venta")}>
          <span className="eo-redondo">
            <Tag size={22} />
          </span>
          Anotar venta
        </button>
        <button type="button" onClick={() => capturar("compra")}>
          <span className="eo-redondo">
            <ShoppingCart size={22} />
          </span>
          Anotar compra
        </button>
        <button type="button" onClick={() => irA("ventas", "cobrar")}>
          <span className="eo-redondo">
            <HandCoins size={22} />
          </span>
          Cobrar
        </button>
      </div>

      {error ? (
        <NegocioSinLeer error={error} onReintentar={reintentar} />
      ) : cargando ? null : pulso.sinVentas ? null : (
        <div className="eo-tarjeta eo-tres">
          <button type="button" onClick={() => irA("ventas", "ventas")}>
            <small>Vendiste hoy</small>
            <b className="eo-plata">{soloNumero(pulso.hoy, "PYG")}</b>
          </button>
          <button type="button" onClick={() => irA("ventas", "ventas")}>
            <small>Este mes</small>
            <b className="eo-plata">{soloNumero(pulso.mes, "PYG")}</b>
          </button>
          <button type="button" onClick={() => irA("ventas", "cobrar")}>
            <small className={vencidas > 0 ? "eo-atencion" : undefined}>
              {vencidas > 0 ? `Te deben, ${vencidas} vencido${vencidas === 1 ? "" : "s"}` : "Te deben"}
            </small>
            <b className="eo-plata">{soloNumero(pulso.teDeben, "PYG")}</b>
          </button>
        </div>
      )}

      {ancho ? (
        <div className="eo-columnas">
          <div>
            {porPagar}
            {resumen}
          </div>
          <div>
            <ResumenEscudo datos={escudo} hayQueRevisar={!cargando && !pulso.sinVentas} />
            {atender}
          </div>
        </div>
      ) : (
        <div className="eo-dos">
          <div className="eo-dos-b">{atender}</div>
          <div className="eo-dos-a">{porPagar}</div>
          <div className="eo-dos-b">{resumen}</div>
        </div>
      )}

      <Hoja abierta={verDetalle} titulo="De dónde sale" onCerrar={() => setVerDetalle(false)}>
        {principal && principal.monto !== null ? (
          <>
            <ul className="eo-cuenta">
              <li>
                <span>En la caja</span>
                <b>{formatearMonto(principal.caja ?? 0, moneda)}</b>
              </li>
              {pagos.map((p, i) => (
                <li key={`${p.fecha}-${i}`}>
                  <span>
                    {p.descripcion}
                    <small className={p.vencido ? "eo-atencion" : undefined}>
                      {p.vencido ? "Vencido" : `Vence el ${p.fecha.slice(8, 10)}/${p.fecha.slice(5, 7)}`}
                    </small>
                  </span>
                  <b>−{formatearMonto(p.monto, moneda)}</b>
                </li>
              ))}
              <li className="total">
                <span>Te queda libre</span>
                <b>{formatearMonto(principal.monto, moneda)}</b>
              </li>
            </ul>
            {principal.faltantes.map((f) => (
              <p className="eo-nota" key={f}>
                {f}
              </p>
            ))}
            <VerTodos
              onClick={() => {
                setVerDetalle(false);
                irA("numeros", "caja");
              }}
            >
              Contar la caja
            </VerTodos>
          </>
        ) : null}
      </Hoja>
    </div>
  );
}
