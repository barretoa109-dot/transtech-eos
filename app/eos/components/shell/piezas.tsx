"use client";

import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";

import { formatearMonto } from "@/lib/finanzas/formato";
import type { Espacio } from "../espacios";

/** Un bloque que se pliega: "Próximos pagos · 3 ⌄". */
export function Grupo({ titulo, cantidad, children }: { titulo: string; cantidad?: number; children: ReactNode }) {
  const [abierto, setAbierto] = useState(true);
  const id = useId();

  return (
    <section className="eo-grupo">
      <h2>
        <button type="button" aria-expanded={abierto} aria-controls={id} onClick={() => setAbierto((v) => !v)}>
          {titulo}
          {cantidad ? ` · ${cantidad}` : ""}
          <ChevronDown size={18} />
        </button>
      </h2>
      <div className={`eo-plegable${abierto ? "" : " cerrado"}`} id={id} inert={!abierto}>
        <div>{children}</div>
      </div>
    </section>
  );
}

export function VerTodos({ onClick, children = "Ver todos" }: { onClick: () => void; children?: ReactNode }) {
  return (
    <button type="button" className="eo-ver" onClick={onClick}>
      {children} <ChevronRight size={18} />
    </button>
  );
}

function partir(valor: number, moneda: string): { simbolo: string; numero: string } {
  const texto = formatearMonto(Math.abs(valor), moneda);
  const corte = texto.search(/\d/);
  return { simbolo: texto.slice(0, corte).trim(), numero: (valor < 0 ? "−" : "") + texto.slice(corte) };
}

/** El dato protagonista de la pantalla. Cuenta desde el valor anterior hasta el nuevo. */
export function NumeroGrande({ valor, moneda }: { valor: number; moneda: string }) {
  const caja = useRef<HTMLSpanElement | null>(null);
  const anterior = useRef(0);
  const { simbolo, numero } = partir(valor, moneda);

  useEffect(() => {
    const desde = anterior.current;
    anterior.current = valor;
    const el = caja.current;
    if (!el || desde === valor || window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    let cuadro = 0;
    const inicio = performance.now();
    const paso = (ahora: number) => {
      const avance = Math.min(1, (ahora - inicio) / 620);
      const suave = 1 - (1 - avance) ** 4;
      el.textContent = partir(avance === 1 ? valor : desde + (valor - desde) * suave, moneda).numero;
      if (avance < 1) cuadro = requestAnimationFrame(paso);
    };
    cuadro = requestAnimationFrame(paso);

    return () => {
      cancelAnimationFrame(cuadro);
      el.textContent = partir(valor, moneda).numero;
    };
  }, [valor, moneda]);

  return (
    <span className={`eo-numero eo-plata${numero.length > 10 ? " es-largo" : ""}`}>
      <span>{simbolo}</span>
      <span ref={caja}>{numero}</span>
    </span>
  );
}

export type EventoLinea = {
  clave: string;
  fecha: string;
  titulo: string;
  monto: number;
  moneda: string;
  entra?: boolean;
  vencido?: boolean;
};

const DIAS = ["dom", "lun", "mar", "mié", "jue", "vie", "sáb"];

/** Los próximos pagos sobre una línea: qué día, qué es, cuánto. */
export function LineaDeTiempo({ eventos }: { eventos: EventoLinea[] }) {
  return (
    <ul className="eo-linea">
      {eventos.map((e) => {
        const dia = new Date(`${e.fecha.slice(0, 10)}T12:00:00Z`);
        return (
          <li key={e.clave} className={e.entra ? "entra" : e.vencido ? "vencido" : undefined}>
            <time dateTime={e.fecha.slice(0, 10)}>
              {dia.getUTCDate()}
              <small>{DIAS[dia.getUTCDay()]}</small>
            </time>
            <span className="nodo" aria-hidden="true" />
            <span className="eo-fila-texto">
              <b>{e.titulo}</b>
              {e.vencido ? <small className="eo-atencion">Vencido</small> : null}
            </span>
            <span className="eo-fila-monto eo-plata">
              {e.entra ? "+" : ""}
              {partir(e.monto, e.moneda).numero}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Solo el número, sin símbolo: para filas donde la moneda ya se sabe. */
export function soloNumero(valor: number, moneda: string): string {
  return moneda.toUpperCase() === "PYG" ? partir(valor, moneda).numero : `${partir(valor, moneda).simbolo} ${partir(valor, moneda).numero}`;
}

/** Personal o Negocio, con la pastilla que se desliza. */
export function Segmento({ espacio, onCambiar }: { espacio: Espacio; onCambiar: (espacio: Espacio) => void }) {
  return (
    <div className={`eo-segmento en-${espacio}`} role="group" aria-label="Espacio">
      <i aria-hidden="true" />
      {(["personal", "negocio"] as const).map((e) => (
        <button key={e} type="button" aria-pressed={espacio === e} onClick={() => onCambiar(e)}>
          {e === "personal" ? "Personal" : "Negocio"}
        </button>
      ))}
    </div>
  );
}

export function inicialesDe(nombre: string): string {
  return (
    nombre
      .trim()
      .split(/\s+/)
      .slice(0, 2)
      .map((p) => p.charAt(0).toUpperCase())
      .join("") || "E"
  );
}
