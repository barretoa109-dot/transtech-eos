"use client";

import { useEffect } from "react";

import { sinMovimiento } from "./numeros";

/**
 * Hace aparecer lo marcado con `data-revelar` al llegar con el scroll, y avisa
 * con `data-visto` a lo que se anima una vez en pantalla.
 *
 * El HTML sale visible del servidor: acá solo se esconde lo que todavía está
 * más abajo. Sin JavaScript, o con "reducir movimiento", se ve todo.
 */
export default function Aparecer() {
  useEffect(() => {
    if (sinMovimiento() || !("IntersectionObserver" in window)) return;

    const elementos = [...document.querySelectorAll<HTMLElement>(".eos-web [data-revelar]")].filter(
      (el) => el.getBoundingClientRect().top > window.innerHeight,
    );
    for (const el of elementos) {
      const lugar = el.parentElement ? [...el.parentElement.children].indexOf(el) : 0;
      el.style.setProperty("--lugar", String(Math.min(lugar, 5)));
      el.dataset.porVer = "";
    }

    const vigia = new IntersectionObserver(
      (entradas) => {
        for (const { isIntersecting, boundingClientRect, target } of entradas) {
          // Lo que quedó arriba (se llegó por un enlace) también se muestra.
          if (!isIntersecting && boundingClientRect.top > 0) continue;
          const el = target as HTMLElement;
          delete el.dataset.porVer;
          el.dataset.visto = "";
          vigia.unobserve(el);
        }
      },
      { rootMargin: "0px 0px -8% 0px" },
    );
    for (const el of elementos) vigia.observe(el);

    return () => {
      vigia.disconnect();
      for (const el of elementos) delete el.dataset.porVer;
    };
  }, []);

  return null;
}
