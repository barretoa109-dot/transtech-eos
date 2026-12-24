import { SECCIONES, seccionesDe, type SeccionEOS } from "@/app/eos/components/espacios";

const COMPARTIDAS = [SECCIONES.escudo, SECCIONES.agenda, SECCIONES.decisiones, SECCIONES.aprobaciones];

const GRUPOS: { para: string; secciones: SeccionEOS[] }[] = [
  { para: "Para vos", secciones: seccionesDe("personal") },
  { para: "Para tu negocio", secciones: seccionesDe("negocio") },
  { para: "En los dos", secciones: COMPARTIDAS },
];

/**
 * La lista completa. Sale del mapa de la app (`espacios.ts`), así que la web no
 * puede ofrecer una sección que la app no tiene, ni olvidarse de una nueva.
 */
export default function TodoLoQueIncluye() {
  return (
    <div className="ew-todo">
      <h3 data-revelar>Todo lo que vas a encontrar adentro</h3>
      {GRUPOS.map(({ para, secciones }) => (
        <section key={para} aria-label={para}>
          <h4>{para}</h4>
          <ul>
            {secciones.map(({ id, etiqueta, detalle, partes, Icono }) => (
              <li key={id} data-revelar>
                <Icono size={22} aria-hidden="true" />
                <b>{etiqueta}</b>
                <p>{detalle}</p>
                {partes.length > 1 ? <small>{partes.map((p) => p.etiqueta).join(", ")}</small> : null}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}
