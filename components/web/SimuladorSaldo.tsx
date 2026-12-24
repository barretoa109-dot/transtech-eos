"use client";

import { useEffect, useRef, useState } from "react";

import Monto from "./Monto";
import { conPuntos, sinMovimiento } from "./numeros";

type Modo = "personal" | "negocio";

type Ejemplo = {
  saldo: number;
  /** Días hasta cobrar. El negocio mira los próximos 30 días y no reparte por día. */
  dias: number | null;
  pagos: { dia: string; nombre: string; monto: number }[];
  compras: number[];
};

/* Números inventados: el pie de la figura lo dice. */
const EJEMPLOS: Record<Modo, Ejemplo> = {
  personal: {
    saldo: 1_445_000,
    dias: 8,
    pagos: [
      { dia: "24", nombre: "Internet", monto: 180_000 },
      { dia: "26", nombre: "Tarjeta", monto: 450_000 },
      { dia: "28", nombre: "Colegio", monto: 530_000 },
    ],
    compras: [300_000, 800_000, 1_600_000],
  },
  negocio: {
    saldo: 8_260_000,
    dias: null,
    pagos: [
      { dia: "27", nombre: "Proveedor", monto: 1_850_000 },
      { dia: "30", nombre: "Alquiler", monto: 2_500_000 },
      { dia: "05", nombre: "Sueldos", monto: 4_200_000 },
    ],
    compras: [1_500_000, 4_000_000, 9_000_000],
  },
};

function explicacion(queda: number, dias: number | null): string {
  if (queda < 0) return "Te falta para cubrir lo que viene";
  if (dias === null) return "Ya descontado lo que vence en 30 días";
  return `₲ ${conPuntos(Math.floor(queda / dias))} por día hasta cobrar el 31`;
}

/** El teléfono de la portada: el Saldo Libre Real, y qué pasa si comprás algo. */
export default function SimuladorSaldo() {
  const [modo, setModo] = useState<Modo>("personal");
  const [compra, setCompra] = useState(0);
  const figura = useRef<HTMLElement>(null);

  const { saldo, dias, pagos, compras } = EJEMPLOS[modo];
  const queda = saldo - compra;

  // El teléfono se inclina apenas a medida que se va de la pantalla.
  useEffect(() => {
    const el = figura.current;
    if (!el || sinMovimiento()) return;

    let cuadro = 0;
    const medir = () => {
      cuadro = 0;
      const { top, height } = el.getBoundingClientRect();
      el.style.setProperty("--avance", String(Math.min(1, Math.max(0, (80 - top) / height))));
    };
    const alMover = () => {
      cuadro ||= requestAnimationFrame(medir);
    };
    window.addEventListener("scroll", alMover, { passive: true });
    return () => {
      window.removeEventListener("scroll", alMover);
      cancelAnimationFrame(cuadro);
    };
  }, []);

  return (
    <figure className="ew-ejemplo" ref={figura}>
      <div className="ew-telefono">
        <div className="ew-modo" data-modo={modo} role="group" aria-label="Qué plata mirar">
          {(["personal", "negocio"] as const).map((m) => (
            <button
              key={m}
              type="button"
              aria-pressed={modo === m}
              onClick={() => {
                setModo(m);
                setCompra(0);
              }}
            >
              {m === "personal" ? "Personal" : "Negocio"}
            </button>
          ))}
        </div>

        <div className="ew-saldo" aria-live="polite" aria-atomic="true">
          <span className="ew-suave">Saldo Libre Real</span>
          <p className="ew-numero" data-falta={queda < 0 || undefined}>
            <small>{queda < 0 ? "−" : ""}₲</small>
            <Monto valor={Math.abs(queda)} />
          </p>
          <span className="ew-suave">{explicacion(queda, dias)}</span>
        </div>

        <fieldset className="ew-compra">
          <legend>¿Y si compro algo de…?</legend>
          {compras.map((monto) => (
            <button
              key={monto}
              type="button"
              aria-pressed={compra === monto}
              onClick={() => setCompra(compra === monto ? 0 : monto)}
            >
              ₲ {conPuntos(monto)}
            </button>
          ))}
        </fieldset>

        <div className="ew-pagos">
          <span className="ew-suave">Próximos pagos, ya descontados</span>
          <ul>
            {pagos.map((p) => (
              <li key={p.nombre}>
                <b>{p.dia}</b>
                <span>{p.nombre}</span>
                {conPuntos(p.monto)}
              </li>
            ))}
          </ul>
        </div>
      </div>
      <figcaption>Probalo: tocá un monto. Los números son de ejemplo.</figcaption>
    </figure>
  );
}
