"use client";

import { useEffect, useRef, useState } from "react";

import { conPuntos, sinMovimiento } from "./numeros";

/** Lo mismo que `--mov-largo` en `web.css`. */
const DURACION = 450;

/**
 * Un número que pasa de un valor al otro contando. Con `alVer` cuenta desde
 * cero la primera vez que llega a la pantalla.
 *
 * Los números son de ancho fijo, así que nada se corre mientras cuenta. El
 * lector de pantalla recibe solo el valor final.
 */
export default function Monto({ valor, alVer = false }: { valor: number; alVer?: boolean }) {
  const [visible, setVisible] = useState(valor);
  const actual = useRef(valor);
  const donde = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    let cuadro = 0;
    const contar = (desde: number) => {
      const inicio = performance.now();
      const duracion = sinMovimiento() ? 0 : DURACION;
      // Los montos grandes saltan de a mil: los últimos tres dígitos no parpadean.
      const salto = valor >= 100_000 ? 1000 : 1;
      cuadro = requestAnimationFrame(function paso(ahora) {
        const t = duracion === 0 ? 1 : Math.min(1, Math.max(0, ahora - inicio) / duracion);
        const avance = 1 - (1 - t) ** 4;
        actual.current = t === 1 ? valor : Math.round((desde + (valor - desde) * avance) / salto) * salto;
        setVisible(actual.current);
        if (t < 1) cuadro = requestAnimationFrame(paso);
      });
    };

    if (actual.current !== valor) contar(actual.current);

    let vigia: IntersectionObserver | undefined;
    if (alVer && donde.current && !sinMovimiento() && "IntersectionObserver" in window) {
      vigia = new IntersectionObserver(([entrada]) => {
        if (!entrada.isIntersecting) return;
        vigia?.disconnect();
        contar(0);
      });
      vigia.observe(donde.current);
    }

    return () => {
      vigia?.disconnect();
      cancelAnimationFrame(cuadro);
    };
  }, [valor, alVer]);

  return (
    <>
      <span aria-hidden="true" ref={donde}>
        {conPuntos(visible)}
      </span>
      <span className="ew-oculto">{conPuntos(valor)}</span>
    </>
  );
}
