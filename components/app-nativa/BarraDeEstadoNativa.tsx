"use client";

import { useEffect } from "react";
import { barraDeEstadoNativa, estaEnAppNativa } from "@/lib/app-nativa/cliente";
import { barraPara, pantallaOscura } from "@/lib/app-nativa/barra-de-estado";

/**
 * Pone la barra de estado de la app nativa en el mismo tema que la pantalla:
 * texto claro sobre fondo oscuro, y al revés. Sigue al tema que declara la
 * página (`data-eos-theme`), que cambia al elegirlo en Ajustes o al navegar, y
 * si no hay, al del teléfono. En la web no hace nada.
 */
export default function BarraDeEstadoNativa() {
  useEffect(() => {
    if (!estaEnAppNativa()) return;

    const oscuroPorSistema = window.matchMedia("(prefers-color-scheme: dark)");
    let aplicado: boolean | null = null;

    const aplicar = () => {
      const tema = document.querySelector("[data-eos-theme]")?.getAttribute("data-eos-theme") ?? null;
      const oscura = pantallaOscura(tema, oscuroPorSistema.matches);
      if (oscura === aplicado) return;
      aplicado = oscura;

      const { estilo, fondo } = barraPara(oscura);
      const barra = barraDeEstadoNativa();
      barra.setStyle({ style: estilo }).catch(() => {});
      barra.setBackgroundColor({ color: fondo }).catch(() => {});
    };

    aplicar();
    oscuroPorSistema.addEventListener("change", aplicar);
    const observador = new MutationObserver(aplicar);
    observador.observe(document.body, { subtree: true, childList: true, attributeFilter: ["data-eos-theme"] });
    return () => {
      oscuroPorSistema.removeEventListener("change", aplicar);
      observador.disconnect();
    };
  }, []);

  return null;
}
