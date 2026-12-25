"use client";

import { CalendarDays, Eye, EyeOff, History, House, LayoutGrid, MessageCircle, Plus, TextAlignStart } from "lucide-react";
import { useTranslations } from "use-intl";

import type { Destino, Espacio, Lugar } from "../espacios";
import CajaDeTexto from "./CajaDeTexto";
import { Segmento, inicialesDe } from "./piezas";
import { useShell } from "./ShellContext";
import { useSecciones } from "./useSecciones";

export function BarraSuperior({
  lugar,
  corrida,
  espacio,
  nombre,
  onMenu,
  onEspacio,
  onChats,
  onOcultarMontos,
}: {
  lugar: Lugar;
  /** Hay contenido pasando por debajo: la barra se separa con una línea. */
  corrida: boolean;
  espacio: Espacio;
  nombre: string;
  onMenu: () => void;
  onEspacio: (espacio: Espacio) => void;
  onChats: () => void;
  onOcultarMontos: () => void;
}) {
  const t = useTranslations();
  const { irA, capturar, montosOcultos } = useShell();
  const { seccion } = useSecciones();

  return (
    <header className={`eo-arriba en-${lugar}${corrida ? " corrida" : ""}`}>
      <button type="button" className="eo-redondo eo-solo-angosto" aria-label={t("marco.barra.menu")} onClick={onMenu}>
        <TextAlignStart size={22} />
      </button>

      <div className="eo-solo-angosto">
        <Segmento espacio={espacio} onCambiar={onEspacio} />
      </div>

      <Migas tramos={[lugar === "inicio" ? t("inicio.titulo") : t(`marco.lugares.${lugar}`)]} />

      <button type="button" className="eo-boton eo-solo-ancho eo-anotar" onClick={() => capturar()}>
        <Plus size={20} /> {t("common.acciones.anotar_o_subir")}
      </button>

      <div className="eo-par">
        {lugar === "chat" ? (
          <button type="button" aria-label={t("marco.barra.conversaciones")} onClick={onChats}>
            <History size={22} />
          </button>
        ) : lugar === "mas" ? (
          <button type="button" aria-label={seccion("agenda").etiqueta} onClick={() => irA("agenda")}>
            <CalendarDays size={22} />
          </button>
        ) : (
          <button
            type="button"
            aria-label={montosOcultos ? t("marco.barra.mostrar_montos") : t("marco.barra.ocultar_montos")}
            aria-pressed={montosOcultos}
            onClick={onOcultarMontos}
          >
            {montosOcultos ? <EyeOff size={22} /> : <Eye size={22} />}
          </button>
        )}
        <button type="button" aria-label={seccion("ajustes").etiqueta} onClick={() => irA("ajustes")}>
          <span className="eo-avatar">{inicialesDe(nombre)}</span>
        </button>
      </div>
    </header>
  );
}

const LUGARES: { clave: Lugar; Icono: typeof House }[] = [
  { clave: "inicio", Icono: House },
  { clave: "chat", Icono: MessageCircle },
  { clave: "mas", Icono: LayoutGrid },
];

/** Dónde estás, en la computadora. El primer tramo vuelve al Inicio. */
export function Migas({ tramos }: { tramos: string[] }) {
  const t = useTranslations("marco");
  const { irA } = useShell();
  const actual = tramos[tramos.length - 1];

  return (
    <nav className="eo-migas eo-solo-ancho" aria-label={t("barra.donde_estas")}>
      <button type="button" onClick={() => irA("inicio")}>
        {t("lugares.inicio")}
      </button>
      {tramos.slice(0, -1).map((t) => (
        <span key={t}>{t}</span>
      ))}
      <span aria-current="page">{actual}</span>
    </nav>
  );
}

/** La barra de abajo: escribir, moverse entre los tres lugares y anotar. */
export function Muelle({ lugar, espacio }: { lugar: Lugar; espacio: Espacio }) {
  const t = useTranslations();
  const { irA, preguntar, capturar } = useShell();
  const indice = LUGARES.findIndex((l) => l.clave === lugar);

  return (
    <div className={`eo-muelle en-${lugar}`}>
      {/* El chat trae su propia caja, con adjuntos y citas. Más tiene su buscador arriba de la lista. */}
      {lugar === "inicio" ? (
        <CajaDeTexto
          key={espacio}
          placeholder={espacio === "personal" ? t("marco.barra.escribir_personal") : t("marco.barra.escribir_negocio")}
          onEnviar={preguntar}
        />
      ) : null}

      <div className="eo-barra-fila">
        <nav className="eo-barra" aria-label={t("marco.barra.principal")}>
          <i aria-hidden="true" style={{ transform: `translateX(${indice * 100}%)` }} />
          {LUGARES.map(({ clave, Icono }) => (
            <button
              key={clave}
              type="button"
              aria-label={t(`marco.lugares.${clave}`)}
              aria-current={lugar === clave ? "page" : undefined}
              onClick={() => irA(clave as Destino)}
            >
              <Icono size={26} />
            </button>
          ))}
        </nav>
        <button type="button" className="eo-mas-azul" aria-label={t("common.acciones.anotar_o_subir")} onClick={() => capturar()}>
          <Plus size={26} />
        </button>
      </div>
    </div>
  );
}
