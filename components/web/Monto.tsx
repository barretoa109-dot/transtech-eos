"use client";

import { useEffect, useRef, useState } from "react";

import { conPuntos, sinMovimiento } from "./numeros";

/** Lo mismo que `--mov-largo` en `web.css`. */
const DURACION = 450;

/**
 * Un monto que pasa de un valor al otro contando.
 *
 * Los números son de ancho fijo, así que nada se corre mientras cuenta. El
 * lector de pantalla recibe solo el valor final.
 */
export default function Monto({ valor }: { valor: number }) {
  const [visible, setVisible] = useState(valor);
  const actual = useRef(valor);

  useEffect(() => {
    const desde = actual.current;
    if (desde === valor) return;

    const inicio = performance.now();
    const duracion = sinMovimiento() ? 0 : DURACION;
    let cuadro = requestAnimationFrame(function paso(ahora) {
      const t = duracion === 0 ? 1 : Math.min(1, Math.max(0, ahora - inicio) / duracion);
      const avance = 1 - (1 - t) ** 4;
      actual.current = t === 1 ? valor : Math.round((desde + (valor - desde) * avance) / 1000) * 1000;
      setVisible(actual.current);
      if (t < 1) cuadro = requestAnimationFrame(paso);
    });
    return () => cancelAnimationFrame(cuadro);
  }, [valor]);

  return (
    <>
      <span aria-hidden="true">{conPuntos(visible)}</span>
      <span className="ew-oculto">{conPuntos(valor)}</span>
    </>
  );
}
