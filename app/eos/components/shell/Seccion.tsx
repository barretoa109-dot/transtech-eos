"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft } from "lucide-react";

import { SECCIONES, type SeccionId } from "../espacios";
import CajaDeTexto from "./CajaDeTexto";
import { inicialesDe } from "./piezas";
import { useShell } from "./ShellContext";

/**
 * Una sección: entra desde la derecha, encima del lugar donde estabas.
 *
 * Todas tienen la misma forma —qué es, para qué sirve, sus partes y qué hay en
 * la parte abierta— para que quien entendió una ya entienda las demás.
 */
export default function Seccion({
  id,
  parte,
  nombre,
  saliendo,
  onParte,
  onVolver,
  onSalio,
  children,
}: {
  id: SeccionId;
  parte: string;
  nombre: string;
  saliendo: boolean;
  onParte: (parte: string) => void;
  onVolver: () => void;
  onSalio: () => void;
  children: ReactNode;
}) {
  const { irA, preguntar } = useShell();
  const { etiqueta, detalle, Icono, partes, proximamente } = SECCIONES[id];
  const [bajo, setBajo] = useState(false);
  const cuerpo = useRef<HTMLDivElement | null>(null);
  const chips = useRef<HTMLDivElement | null>(null);
  const actual = partes.find((p) => p.clave === parte) ?? partes[0];

  useEffect(() => {
    cuerpo.current?.focus({ preventScroll: true });
  }, []);

  // La parte elegida siempre a la vista, aunque se haya llegado por un enlace.
  useEffect(() => {
    const fila = chips.current;
    const chip = fila?.querySelector<HTMLElement>("[aria-pressed=true]");
    if (fila && chip) fila.scrollTo({ left: chip.offsetLeft - (fila.clientWidth - chip.offsetWidth) / 2, behavior: "smooth" });
  }, [parte]);

  return (
    <article
      className={`eo-seccion${saliendo ? " saliendo" : ""}${bajo ? " bajo" : ""}`}
      aria-label={etiqueta}
      inert={saliendo}
      onAnimationEnd={(e) => {
        if (e.target === e.currentTarget && saliendo) onSalio();
      }}
    >
      <header className="eo-arriba">
        <button type="button" className="eo-redondo" aria-label="Volver" onClick={onVolver}>
          <ChevronLeft size={22} />
        </button>
        <b aria-hidden="true">{etiqueta}</b>
        <button type="button" className="eo-redondo eo-solo-angosto" aria-label="Cuenta y ajustes" onClick={() => irA("ajustes")}>
          <span className="eo-avatar">{inicialesDe(nombre)}</span>
        </button>
      </header>

      <div
        className="eo-seccion-cuerpo"
        ref={cuerpo}
        tabIndex={-1}
        onScroll={(e) => setBajo(e.currentTarget.scrollTop > 110)}
      >
        <div className="eo-seccion-cabeza">
          <span className="eo-circulo">
            <Icono size={36} />
          </span>
          <h1>{etiqueta}</h1>
          <p>{detalle}</p>
          {proximamente ? <p className="eo-pronto">Próximamente</p> : null}
        </div>

        {partes.length > 1 ? (
          <div className="eo-chips" role="group" aria-label={`Partes de ${etiqueta}`} ref={chips}>
            {partes.map((p) => (
              <button key={p.clave} type="button" aria-pressed={p.clave === actual.clave} onClick={() => onParte(p.clave)}>
                {p.etiqueta}
              </button>
            ))}
          </div>
        ) : null}

        <div className="eo-parte" key={actual.clave}>
          {actual.explica ? <p className="eo-explica">{actual.explica}</p> : null}
          <div className="incrustado">{children}</div>
        </div>
      </div>

      {proximamente ? null : (
        <div className="eo-muelle">
          <CajaDeTexto placeholder={`Preguntá sobre ${etiqueta}`} onEnviar={preguntar} />
        </div>
      )}
    </article>
  );
}
