"use client";

import { CalendarDays, Eye, EyeOff, History, House, LayoutGrid, MessageCircle, Plus, TextAlignStart } from "lucide-react";

import type { Destino, Espacio, Lugar } from "../espacios";
import CajaDeTexto from "./CajaDeTexto";
import { Segmento, inicialesDe } from "./piezas";
import { useShell } from "./ShellContext";

export function BarraSuperior({
  lugar,
  espacio,
  nombre,
  onMenu,
  onEspacio,
  onChats,
  onOcultarMontos,
}: {
  lugar: Lugar;
  espacio: Espacio;
  nombre: string;
  onMenu: () => void;
  onEspacio: (espacio: Espacio) => void;
  onChats: () => void;
  onOcultarMontos: () => void;
}) {
  const { irA, capturar, montosOcultos } = useShell();

  return (
    <header className="eo-arriba">
      <button type="button" className="eo-redondo eo-solo-angosto" aria-label="Abrir el menú" onClick={onMenu}>
        <TextAlignStart size={22} />
      </button>

      <div className="eo-solo-angosto">
        <Segmento espacio={espacio} onCambiar={onEspacio} />
      </div>

      <button type="button" className="eo-boton eo-solo-ancho eo-anotar" onClick={() => capturar()}>
        <Plus size={20} /> Anotar o subir
      </button>

      <div className="eo-par">
        {lugar === "chat" ? (
          <button type="button" aria-label="Tus conversaciones" onClick={onChats}>
            <History size={22} />
          </button>
        ) : lugar === "mas" ? (
          <button type="button" aria-label="Agenda" onClick={() => irA("agenda")}>
            <CalendarDays size={22} />
          </button>
        ) : (
          <button
            type="button"
            aria-label={montosOcultos ? "Mostrar los montos" : "Ocultar los montos"}
            aria-pressed={montosOcultos}
            onClick={onOcultarMontos}
          >
            {montosOcultos ? <EyeOff size={22} /> : <Eye size={22} />}
          </button>
        )}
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

/** La barra de abajo: escribir, moverse entre los tres lugares y anotar. */
export function Muelle({
  lugar,
  espacio,
  busqueda,
  onBusqueda,
}: {
  lugar: Lugar;
  espacio: Espacio;
  busqueda: string;
  onBusqueda: (valor: string) => void;
}) {
  const { irA, preguntar, capturar } = useShell();
  const indice = LUGARES.findIndex((l) => l.clave === lugar);

  return (
    <div className={`eo-muelle en-${lugar}`}>
      {/* El chat trae su propia caja, con adjuntos y citas. */}
      {lugar === "inicio" ? (
        <CajaDeTexto
          key={espacio}
          placeholder={espacio === "personal" ? "Anotá un gasto o preguntá" : "Anotá una venta o preguntá"}
          onEnviar={preguntar}
        />
      ) : lugar === "mas" ? (
        <CajaDeTexto
          key="mas"
          placeholder="Buscar una función"
          onEnviar={() => undefined}
          busqueda={{ valor: busqueda, onCambiar: onBusqueda }}
        />
      ) : null}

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
        <button type="button" className="eo-mas-azul" aria-label="Anotar o subir" onClick={() => capturar()}>
          <Plus size={26} />
        </button>
      </div>
    </div>
  );
}
