"use client";

import { useEffect, useRef, useState } from "react";
import { FileSpreadsheet } from "lucide-react";

import { sinMovimiento } from "./numeros";

type Ejemplo = {
  boton: string;
  frase: string;
  titulo: string;
  filas: [string, string][];
  archivo?: string;
};

/* Lo que EOS hace hoy con cada frase. Los nombres y los montos son inventados. */
const EJEMPLOS: Ejemplo[] = [
  {
    boton: "Una venta",
    frase: "Vendí 3 paquetes de yerba a 18 mil a María",
    titulo: "Venta anotada",
    filas: [
      ["Total", "₲ 54.000"],
      ["Cliente", "María"],
      ["Stock de yerba", "de 24 a 21"],
    ],
  },
  {
    boton: "Una compra",
    frase: "Compré 10 cajas de gaseosa a 120 mil",
    titulo: "Compra anotada",
    filas: [
      ["Total", "₲ 1.200.000"],
      ["Stock de gaseosa", "de 4 a 14"],
      ["Costo por caja", "₲ 120.000"],
    ],
  },
  {
    boton: "Un gasto",
    frase: "Nafta 100 mil",
    titulo: "Gasto anotado",
    filas: [
      ["Monto", "₲ 100.000"],
      ["Categoría", "Transporte"],
      ["Te queda libre", "₲ 1.345.000"],
    ],
  },
  {
    boton: "Una pregunta",
    frase: "¿Quién me debe?",
    titulo: "Te deben ₲ 1.310.000",
    filas: [
      ["Carlos, hace 34 días", "₲ 620.000"],
      ["Rosa, hace 12 días", "₲ 450.000"],
      ["Despensa Lina, hace 5 días", "₲ 240.000"],
    ],
  },
  {
    boton: "Un documento",
    frase: "Armame el balance de noviembre en Excel",
    titulo: "Listo para bajar",
    filas: [
      ["Ventas", "₲ 18.400.000"],
      ["Gastos", "₲ 12.150.000"],
      ["Resultado", "₲ 6.250.000"],
    ],
    archivo: "Balance noviembre.xlsx",
  },
];

const CADA = 4500;

/**
 * Una frase y lo que EOS hace con ella.
 *
 * Pasa sola de un ejemplo al otro mientras está en pantalla, hasta que la
 * persona elige uno o se detiene encima. Con "reducir movimiento" no pasa sola.
 */
export default function Conversacion() {
  const [cual, setCual] = useState(0);
  const [elegida, setElegida] = useState(false);
  const caja = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = caja.current;
    if (elegida || !el || sinMovimiento() || !("IntersectionObserver" in window)) return;

    let enPantalla = false;
    const vigia = new IntersectionObserver(([e]) => (enPantalla = e.isIntersecting), { threshold: 0.4 });
    vigia.observe(el);
    const reloj = window.setInterval(() => {
      if (enPantalla && !document.hidden && !el.matches(":hover, :focus-within")) setCual((c) => (c + 1) % EJEMPLOS.length);
    }, CADA);
    return () => {
      vigia.disconnect();
      window.clearInterval(reloj);
    };
  }, [elegida]);

  const { frase, titulo, filas, archivo } = EJEMPLOS[cual];

  return (
    <div className="ew-conversacion" ref={caja}>
      <div className="ew-opciones" role="group" aria-label="Qué le decís a EOS">
        {EJEMPLOS.map((e, i) => (
          <button
            key={e.boton}
            type="button"
            aria-pressed={i === cual}
            onClick={() => {
              setCual(i);
              setElegida(true);
            }}
          >
            {e.boton}
          </button>
        ))}
      </div>
      {/* La clave vuelve a montar el ejemplo, y con eso entra de nuevo. */}
      <div className="ew-charla" key={cual}>
        <p>{frase}</p>
        <div>
          <b>{titulo}</b>
          <dl>
            {filas.map(([que, cuanto]) => (
              <div key={que}>
                <dt>{que}</dt>
                <dd>{cuanto}</dd>
              </div>
            ))}
          </dl>
          {archivo ? (
            <span className="ew-archivo">
              <FileSpreadsheet size={18} aria-hidden="true" />
              {archivo}
            </span>
          ) : null}
        </div>
      </div>
    </div>
  );
}
