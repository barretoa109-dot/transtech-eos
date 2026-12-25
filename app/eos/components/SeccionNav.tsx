"use client";

/**
 * La navegación de Negocio y de Personal: pestañas con verbos y, adentro de
 * cada una, subpestañas.
 *
 * Las dos secciones tienen el mismo esqueleto a propósito —resumen arriba,
 * pestañas, y la configuración aparte en el engranaje— para que quien aprende
 * a moverse en una ya sepa moverse en la otra.
 *
 * Antes eran dos navegaciones distintas: Negocio con cuatro bloques grises de
 * grupos que ocupaban media pantalla antes de la primera venta, y Personal con
 * siete chips del mismo peso. Las dos cosas pedían leer todo para encontrar
 * una.
 *
 * La pestaña marcada `ajuste` va sola a la derecha con el engranaje: lo que se
 * configura una vez no compite con lo que se usa todos los días.
 */
export type SubSeccion<K extends string> = {
  clave: K;
  etiqueta: string;
  /** Una línea que dice qué hay adentro. Se muestra al lado de las subpestañas. */
  detalle: string;
};

/**
 * Las pestañas de UNA sección (05/10/2026).
 *
 * Desde que cada sección es una entrada del menú del espacio, la fila de
 * secciones ya no hace falta adentro de la pantalla: la elige el lateral. Lo
 * que queda son las partes de esa sección, con el mismo subrayado azul de
 * siempre, y la línea que dice qué hay en la parte abierta.
 */
export function SubNav<K extends string>({
  subs,
  sub,
  onSub,
  ariaLabel,
}: {
  subs: SubSeccion<K>[];
  sub: K;
  onSub: (clave: K) => void;
  ariaLabel: string;
}) {
  const actual = subs.find((s) => s.clave === sub) ?? subs[0];
  if (!actual) return null;

  return (
    <>
      {subs.length > 1 && (
        <div className="sec-nav" role="tablist" aria-label={ariaLabel}>
          <div className="sec-tabs">
            {subs.map((s) => (
              <button
                key={s.clave}
                type="button"
                role="tab"
                aria-selected={s.clave === actual.clave}
                className={`sec-tab${s.clave === actual.clave ? " active" : ""}`}
                onClick={() => onSub(s.clave)}
              >
                <span className="sec-tab-texto">{s.etiqueta}</span>
              </button>
            ))}
          </div>
        </div>
      )}
      <p className="sec-sub-detalle sec-sub-linea">{actual.detalle}</p>
    </>
  );
}
