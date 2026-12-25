"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronLeft, MessageCircle, Plus } from "lucide-react";
import { useTranslations } from "use-intl";

import type { SeccionId } from "../espacios";
import { Migas } from "./Barras";
import { FilaChips, inicialesDe } from "./piezas";
import { useShell } from "./ShellContext";
import { useSecciones } from "./useSecciones";

/** Acá no hay nada que preguntarle a EOS: se configura, se escribe o todavía no existe. */
const SIN_PREGUNTA: SeccionId[] = ["ajustes", "ayuda"];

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
  const t = useTranslations();
  const { irA, preguntarSobre, capturar } = useShell();
  const { seccion } = useSecciones();
  const { etiqueta, detalle, Icono, partes, proximamente } = seccion(id);
  const [bajo, setBajo] = useState(false);
  const cuerpo = useRef<HTMLDivElement | null>(null);
  const actual = partes.find((p) => p.clave === parte) ?? partes[0];

  useEffect(() => {
    cuerpo.current?.focus({ preventScroll: true });
  }, []);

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
        <button type="button" className="eo-redondo eo-solo-angosto" aria-label={t("common.acciones.volver")} onClick={onVolver}>
          <ChevronLeft size={22} />
        </button>
        <Migas tramos={partes.length > 1 ? [etiqueta, actual.etiqueta] : [etiqueta]} />
        <b className="eo-solo-angosto" aria-hidden="true">
          {etiqueta}
        </b>
        {proximamente || SIN_PREGUNTA.includes(id) ? (
          <button type="button" className="eo-redondo eo-solo-angosto" aria-label={seccion("ajustes").etiqueta} onClick={() => irA("ajustes")}>
            <span className="eo-avatar">{inicialesDe(nombre)}</span>
          </button>
        ) : (
          <button
            type="button"
            className="eo-redondo eo-preguntar"
            aria-label={t("marco.seccion.preguntar_sobre", { tema: etiqueta })}
            onClick={() => preguntarSobre(etiqueta)}
          >
            <MessageCircle size={22} />
            <span className="eo-solo-ancho">{t("marco.seccion.preguntar")}</span>
          </button>
        )}
        <button type="button" className="eo-boton eo-solo-ancho eo-anotar" onClick={() => capturar()}>
          <Plus size={20} /> {t("common.acciones.anotar_o_subir")}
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
          {proximamente ? <p className="eo-pronto">{t("marco.mas.proximamente")}</p> : null}
        </div>

        {partes.length > 1 ? (
          <FilaChips
            opciones={partes}
            elegida={actual.clave}
            onElegir={onParte}
            ariaLabel={t("marco.seccion.partes", { seccion: etiqueta })}
          />
        ) : null}

        <div className="eo-parte" key={actual.clave}>
          {actual.explica ? <p className="eo-explica">{actual.explica}</p> : null}
          <div className="incrustado">{children}</div>
        </div>
      </div>
    </article>
  );
}
