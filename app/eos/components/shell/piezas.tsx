"use client";

import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { diaDeSemana } from "@/lib/eos/fecha-corta";
import { formatearMonto } from "@/lib/finanzas/formato";
import type { Espacio } from "../espacios";
import { useFormato } from "../regional/ProveedorRegional";

/** El monto adentro de una frase traducida: `t.rich("…", { plata })`. */
export const plata = (texto: ReactNode) => <span className="eo-plata">{texto}</span>;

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

export function VerTodos({ onClick, children }: { onClick: () => void; children?: ReactNode }) {
  const t = useTranslations("common");
  return (
    <button type="button" className="eo-ver" onClick={onClick}>
      {children ?? t("acciones.ver_todos")} <ChevronRight size={18} />
    </button>
  );
}

type Dinero = (valor: number, moneda: string) => string;

function partir(valor: number, moneda: string, dinero: Dinero): { simbolo: string; numero: string } {
  const texto = dinero(Math.abs(valor), moneda);
  const corte = texto.search(/\d/);
  return { simbolo: texto.slice(0, corte).trim(), numero: (valor < 0 ? "−" : "") + texto.slice(corte) };
}

/** El dato protagonista de la pantalla. Cuenta desde el valor anterior hasta el nuevo. */
export function NumeroGrande({ valor, moneda }: { valor: number; moneda: string }) {
  const caja = useRef<HTMLSpanElement | null>(null);
  const anterior = useRef(0);
  const { dinero } = useFormato();
  const { simbolo, numero } = partir(valor, moneda, dinero);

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
      el.textContent = partir(avance === 1 ? valor : desde + (valor - desde) * suave, moneda, dinero).numero;
      if (avance < 1) cuadro = requestAnimationFrame(paso);
    };
    cuadro = requestAnimationFrame(paso);

    return () => {
      cancelAnimationFrame(cuadro);
      el.textContent = partir(valor, moneda, dinero).numero;
    };
  }, [valor, moneda, dinero]);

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

/** Los próximos pagos sobre una línea: qué día, qué es, cuánto. */
export function LineaDeTiempo({ eventos, conSimbolo = false }: { eventos: EventoLinea[]; conSimbolo?: boolean }) {
  const t = useTranslations("common");
  const idioma = useLocale();
  const { dinero } = useFormato();
  return (
    <ul className="eo-linea">
      {eventos.map((e) => {
        const dia = e.fecha.slice(0, 10);
        return (
          <li key={e.clave} className={e.entra ? "entra" : e.vencido ? "vencido" : undefined}>
            <time dateTime={dia}>
              {Number(dia.slice(8, 10))}
              <small>{diaDeSemana(dia, idioma, "short")}</small>
            </time>
            <span className="nodo" aria-hidden="true" />
            <span className="eo-fila-texto">
              <b>{e.titulo}</b>
              {e.vencido ? <small className="eo-atencion">{t("estados.vencido")}</small> : null}
            </span>
            <span className="eo-fila-monto eo-plata">
              {e.entra ? "+" : ""}
              {conSimbolo ? dinero(e.monto, e.moneda) : partir(e.monto, e.moneda, dinero).numero}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** Solo el número, sin símbolo: para filas donde la moneda ya se sabe. */
export function soloNumero(valor: number, moneda: string, dinero: Dinero = formatearMonto): string {
  const { simbolo, numero } = partir(valor, moneda, dinero);
  return moneda.toUpperCase() === "PYG" ? numero : `${simbolo} ${numero}`;
}

/**
 * La fila de partes o filtros. Cuando no entra, se desliza y se desvanece del
 * lado donde hay más: un nombre cortado en seco parece un error.
 */
export function FilaChips<K extends string>({
  opciones,
  elegida,
  onElegir,
  ariaLabel,
}: {
  opciones: { clave: K; etiqueta: string }[];
  elegida: K;
  onElegir: (clave: K) => void;
  ariaLabel: string;
}) {
  const fila = useRef<HTMLDivElement | null>(null);
  const [hay, setHay] = useState({ antes: false, despues: false });

  const medir = useCallback(() => {
    const el = fila.current;
    if (!el) return;
    const antes = el.scrollLeft > 4;
    const despues = el.scrollLeft + el.clientWidth < el.scrollWidth - 4;
    setHay((v) => (v.antes === antes && v.despues === despues ? v : { antes, despues }));
  }, []);

  useEffect(() => {
    const el = fila.current;
    if (!el) return;
    const observador = new ResizeObserver(medir);
    observador.observe(el);
    return () => observador.disconnect();
  }, [medir]);

  // La elegida siempre a la vista, aunque se haya llegado por un enlace.
  useEffect(() => {
    const el = fila.current;
    const chip = el?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (el && chip) el.scrollTo({ left: chip.offsetLeft - (el.clientWidth - chip.offsetWidth) / 2, behavior: "smooth" });
  }, [elegida]);

  return (
    <div
      ref={fila}
      className={`eo-chips${hay.antes ? " hay-antes" : ""}${hay.despues ? " hay-despues" : ""}`}
      role="group"
      aria-label={ariaLabel}
      onScroll={medir}
    >
      {opciones.map((o) => (
        <button key={o.clave} type="button" aria-pressed={o.clave === elegida} onClick={() => onElegir(o.clave)}>
          {o.etiqueta}
        </button>
      ))}
    </div>
  );
}

/**
 * El lugar del número cuando todavía no hay de dónde sacarlo. El cero va
 * apagado y con su aclaración al lado: no es un saldo, es lo que falta cargar.
 */
export function SaldoPorCargar({ falta, accion, onCargar }: { falta: string; accion: string; onCargar: () => void }) {
  const { dinero } = useFormato();
  return (
    <div className="eo-por-cargar">
      <span className="eo-numero" aria-hidden="true">
        <span>{partir(0, "PYG", dinero).simbolo}</span>
        <span>0</span>
      </span>
      <button type="button" className="eo-boton" onClick={onCargar}>
        {accion}
      </button>
      <p>{falta}</p>
    </div>
  );
}

/** Personal o Negocio, con la pastilla que se desliza. */
export function Segmento({ espacio, onCambiar }: { espacio: Espacio; onCambiar: (espacio: Espacio) => void }) {
  const t = useTranslations("common.espacios");
  return (
    <div className={`eo-segmento en-${espacio}`} role="group" aria-label={t("grupo")}>
      <i aria-hidden="true" />
      {(["personal", "negocio"] as const).map((e) => (
        <button key={e} type="button" aria-pressed={espacio === e} onClick={() => onCambiar(e)}>
          {t(e)}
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
