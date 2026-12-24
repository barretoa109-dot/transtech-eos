import type { ReactNode } from "react";

/** Una función: arriba se la ve trabajando, abajo se dice qué resuelve. */
export function Ficha({ titulo, texto, children }: { titulo: string; texto: string; children: ReactNode }) {
  return (
    <li className="ew-ficha" data-revelar>
      <div aria-hidden="true">{children}</div>
      <h4>{titulo}</h4>
      <p>{texto}</p>
    </li>
  );
}

export type Fila = { que: string; detalle?: string; cuanto?: string };

export function Filas({ filas, numeradas = false }: { filas: Fila[]; numeradas?: boolean }) {
  return (
    <ul className="ew-filas" data-numeradas={numeradas || undefined}>
      {filas.map((f) => (
        <li key={f.que}>
          <span>
            {f.que}
            {f.detalle ? <small>{f.detalle}</small> : null}
          </span>
          {f.cuanto ? <b>{f.cuanto}</b> : null}
        </li>
      ))}
    </ul>
  );
}

/** Barras que comparan: el largo es la parte del más grande. */
export function Barras({ filas }: { filas: { que: string; cuanto: string; parte: number; mal?: boolean }[] }) {
  return (
    <ul className="ew-barras">
      {filas.map((f) => (
        <li key={f.que} data-mal={f.mal || undefined}>
          <span>{f.que}</span>
          <b>{f.cuanto}</b>
          <i style={{ width: `${f.parte * 100}%` }} />
        </li>
      ))}
    </ul>
  );
}
