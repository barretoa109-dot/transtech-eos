"use client";

import { useId, useState, type CSSProperties } from "react";

/**
 * Un número que se escribe o se arrastra: la casilla y la barra son el mismo
 * valor. La barra recorre `escala`, que avanza de a poco en los montos chicos;
 * la casilla acepta también lo que queda afuera de ella.
 */
export default function CampoConBarra({
  etiqueta,
  valor,
  escala,
  ejemplo,
  modo = "numeric",
  escribir,
  leer,
  onValor,
}: {
  etiqueta: string;
  valor: number | null;
  /** De menor a mayor. */
  escala: number[];
  ejemplo?: string;
  modo?: "numeric" | "decimal";
  escribir: (valor: number) => string;
  leer: (texto: string) => number | null;
  onValor: (valor: number | null) => void;
}) {
  const id = useId();
  /** Lo que se está escribiendo. Al salir se muestra cómo lo entendió EOS. */
  const [texto, setTexto] = useState<string | null>(null);

  const ultima = escala.length - 1;
  const encima = valor === null ? 0 : escala.findIndex((e) => e >= valor);
  const lugar = encima === -1 ? ultima : encima;

  return (
    <div className="pr-campo">
      <label htmlFor={id}>{etiqueta}</label>
      <input
        id={id}
        type="text"
        inputMode={modo}
        autoComplete="off"
        placeholder={ejemplo}
        value={texto ?? (valor === null ? "" : escribir(valor))}
        onFocus={(e) => e.target.select()}
        onChange={(e) => {
          setTexto(e.target.value);
          onValor(leer(e.target.value));
        }}
        onBlur={() => setTexto(null)}
      />
      <input
        type="range"
        className="eo-deslizador"
        aria-label={etiqueta}
        aria-valuetext={valor === null ? undefined : escribir(valor)}
        min={0}
        max={ultima}
        value={lugar}
        style={{ "--avance": `${(lugar / ultima) * 100}%` } as CSSProperties}
        onChange={(e) => {
          setTexto(null);
          onValor(escala[Number(e.target.value)]);
        }}
        // Arrastrar desde el borde izquierdo es mover la barra, no volver atrás.
        onTouchStart={(e) => e.stopPropagation()}
      />
    </div>
  );
}
