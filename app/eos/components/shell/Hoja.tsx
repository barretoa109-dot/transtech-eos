"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { useTranslations } from "use-intl";

import { useEscape } from "../useEscape";

/**
 * La hoja que sube desde abajo.
 *
 * La pantalla de atrás se achica y se desenfoca, y no se puede tocar mientras
 * la hoja está abierta. Se cierra con la X, tocando afuera, con Escape o
 * arrastrándola hacia abajo. El foco vuelve a donde estaba.
 */
export default function Hoja({
  abierta,
  titulo,
  onCerrar,
  children,
}: {
  abierta: boolean;
  titulo: string;
  onCerrar: () => void;
  children: ReactNode;
}) {
  const t = useTranslations("common.acciones");
  // Sigue dibujada mientras baja: se saca recién cuando termina la animación.
  const [dibujada, setDibujada] = useState(abierta);
  if (abierta && !dibujada) setDibujada(true);

  const hojaRef = useRef<HTMLElement | null>(null);
  const arrastre = useRef<{ y: number; dy: number } | null>(null);

  useEscape(abierta, onCerrar);

  useEffect(() => {
    if (!abierta) return;
    const app = document.querySelector<HTMLElement>(".eos-app");
    const marco = app?.querySelector<HTMLElement>(".eo-marco");
    const antes = document.activeElement as HTMLElement | null;

    if (app) app.dataset.hoja = "";
    if (marco) marco.inert = true;
    hojaRef.current?.focus({ preventScroll: true });

    return () => {
      if (app) delete app.dataset.hoja;
      if (marco) marco.inert = false;
      antes?.focus?.({ preventScroll: true });
    };
  }, [abierta]);

  if (!dibujada) return null;
  const app = document.querySelector(".eos-app");
  if (!app) return null;

  return createPortal(
    <div className={`eo-capa${abierta ? "" : " saliendo"}`}>
      <button type="button" className="eo-velo" aria-label={t("cerrar")} tabIndex={-1} onClick={onCerrar} />
      <section
        ref={hojaRef}
        className="eo-hoja"
        role="dialog"
        aria-modal="true"
        aria-label={titulo}
        tabIndex={-1}
        onAnimationEnd={(e) => {
          if (e.target === e.currentTarget && !abierta) setDibujada(false);
        }}
      >
        <div
          className="eo-hoja-cabeza"
          onPointerDown={(e) => {
            if ((e.target as HTMLElement).closest("button")) return;
            arrastre.current = { y: e.clientY, dy: 0 };
            e.currentTarget.setPointerCapture(e.pointerId);
          }}
          onPointerMove={(e) => {
            if (!arrastre.current || !hojaRef.current) return;
            arrastre.current.dy = Math.max(0, e.clientY - arrastre.current.y);
            hojaRef.current.style.translate = `0 ${arrastre.current.dy}px`;
          }}
          onPointerUp={() => {
            const dy = arrastre.current?.dy ?? 0;
            arrastre.current = null;
            if (dy > 90) onCerrar();
            else if (hojaRef.current) hojaRef.current.style.translate = "";
          }}
          onPointerCancel={() => {
            arrastre.current = null;
            if (hojaRef.current) hojaRef.current.style.translate = "";
          }}
        >
          <span className="eo-asa" aria-hidden="true" />
          <h2>{titulo}</h2>
          <button type="button" className="eo-redondo" aria-label={t("cerrar")} onClick={onCerrar}>
            <X size={22} />
          </button>
        </div>
        <div className="eo-hoja-cuerpo">{children}</div>
      </section>
    </div>,
    app,
  );
}
