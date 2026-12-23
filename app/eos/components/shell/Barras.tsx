"use client";

import { History, House, LayoutGrid, MessageCircle, Plus, TextAlignStart } from "lucide-react";

import type { Destino, Espacio, Lugar } from "../espacios";
import { Segmento, inicialesDe } from "./piezas";
import { useShell } from "./ShellContext";

export function BarraSuperior({
  lugar,
  corrida,
  espacio,
  nombre,
  onMenu,
  onEspacio,
  onChats,
}: {
  lugar: Lugar;
  /** Hay contenido pasando por debajo: la barra se separa con una línea. */
  corrida: boolean;
  espacio: Espacio;
  nombre: string;
  onMenu: () => void;
  onEspacio: (espacio: Espacio) => void;
  onChats: () => void;
}) {
  const { irA, capturar } = useShell();

  return (
    <header className={`eo-arriba${corrida ? " corrida" : ""}`}>
      <button type="button" className="eo-redondo eo-solo-angosto" aria-label="Abrir el menú" onClick={onMenu}>
        <TextAlignStart size={22} />
      </button>

      <div className="eo-solo-angosto">
        <Segmento espacio={espacio} onCambiar={onEspacio} />
      </div>

      <button type="button" className="eo-boton eo-solo-ancho eo-anotar" onClick={() => capturar()}>
        <Plus size={20} /> Anotar o subir
      </button>

      {/* La cuenta, siempre en el mismo lugar. En Chat se suman las conversaciones. */}
      <div className="eo-par">
        {lugar === "chat" ? (
          <button type="button" aria-label="Tus conversaciones" onClick={onChats}>
            <History size={22} />
          </button>
        ) : null}
        <button type="button" aria-label="Cuenta y ajustes" onClick={() => irA("ajustes")}>
          <span className="eo-avatar">{inicialesDe(nombre)}</span>
        </button>
      </div>
    </header>
  );
}

const LUGARES: { clave: Lugar; etiqueta: string; Icono: typeof House }[] = [
  { clave: "inicio", etiqueta: "Inicio", Icono: House },
  { clave: "chat", etiqueta: "Chat", Icono: MessageCircle },
  { clave: "mas", etiqueta: "Más", Icono: LayoutGrid },
];

/**
 * La barra de abajo: los tres lugares y una sola acción principal.
 *
 * En Inicio y Más la acción es el "+", que abre la caja para escribir, dictar
 * o subir. En Chat la acción es la caja del chat, así que el "+" no aparece.
 */
export function Muelle({ lugar }: { lugar: Lugar }) {
  const { irA, capturar } = useShell();
  const indice = LUGARES.findIndex((l) => l.clave === lugar);

  return (
    <div className={`eo-muelle en-${lugar}`}>
      <div className="eo-barra-fila">
        <nav className="eo-barra" aria-label="Principal">
          <i aria-hidden="true" style={{ transform: `translateX(${indice * 100}%)` }} />
          {LUGARES.map(({ clave, etiqueta, Icono }) => (
            <button
              key={clave}
              type="button"
              aria-current={lugar === clave ? "page" : undefined}
              onClick={() => irA(clave as Destino)}
            >
              <Icono size={23} />
              {etiqueta}
            </button>
          ))}
        </nav>
        {lugar === "chat" ? null : (
          <button type="button" className="eo-mas-azul" aria-label="Anotar o subir" onClick={() => capturar()}>
            <Plus size={26} />
          </button>
        )}
      </div>
    </div>
  );
}
