"use client";

import { renderizarTextoEnLinea } from "./MessageBubble";
import type { EstadoEnVivo } from "../hooks/useChat";

/**
 * La respuesta de EOS mientras se escribe (streaming).
 *
 * Arriba, qué está haciendo: «Pensando…» con un brillo que recorre la palabra
 * mientras no hay texto, y «Pensó N s» cuando empieza a escribir. Debajo, los
 * pasos que de verdad pasaron (los emite el servidor; ninguno se inventa acá).
 * Después, el texto, con cada pedazo nuevo entrando con un fundido.
 *
 * Es una vista previa: cuando llega la respuesta de verdad, esta pieza
 * desaparece y la burbuja normal ocupa su lugar con el texto final.
 */
export default function RespuestaEnVivo({ vivo }: { vivo: EstadoEnVivo }) {
  const { pasos, texto, ultimo, pensoSeg } = vivo;
  const hayTexto = texto !== "";
  const cabeza = hayTexto ? texto.slice(0, texto.length - ultimo.length) : "";

  return (
    <div className="envivo" aria-live="polite">
      <div className="envivo-cabeza">
        {hayTexto ? (
          pensoSeg !== null && <span className="envivo-penso">Pensó {pensoSeg} s</span>
        ) : (
          <span className="envivo-brillo">Pensando…</span>
        )}
      </div>

      {pasos.length > 0 && (
        <ul className="envivo-pasos">
          {pasos.map((paso) => (
            <li key={paso}>{paso}</li>
          ))}
        </ul>
      )}

      {hayTexto && (
        <div className="assistant-text">
          {cabeza.split("\n").map((linea, i, todas) => (
            <span key={i}>
              {renderizarTextoEnLinea(linea)}
              {i < todas.length - 1 && "\n"}
            </span>
          ))}
          <span key={texto.length} className="envivo-nuevo">
            {ultimo}
          </span>
        </div>
      )}
    </div>
  );
}
