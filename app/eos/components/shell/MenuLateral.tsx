"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import {
  CalendarDays,
  House,
  LifeBuoy,
  MessageCircle,
  MessagesSquare,
  Plus,
  Settings,
  Store,
  UserRound,
  X,
} from "lucide-react";
import { useTranslations } from "use-intl";

import {
  COMUNES,
  PROXIMAMENTE,
  type Destino,
  type Espacio,
  type FuncionOcultable,
  type SeccionId,
} from "../espacios";
import { Segmento, inicialesDe } from "./piezas";
import { useShell } from "./ShellContext";
import { useSecciones } from "./useSecciones";

/** Personal, o uno de los negocios de la persona. */
export type OpcionEspacio = {
  /** "personal" o el id de la empresa. */
  clave: string;
  espacio: Espacio;
  nombre: string;
  detalle: string;
};

const CLAVE_CONSEJO = "eos-consejo-espacios";

/**
 * El menú. En el celular está detrás de la pantalla, que se corre para
 * mostrarlo; en la computadora está siempre a la vista: la marca arriba, las
 * secciones, y al pie las conversaciones y la cuenta.
 */
export default function MenuLateral({
  destino,
  espacio,
  opciones,
  claveActiva,
  ocultas,
  avisos,
  abierto,
  onElegir,
  onEspacio,
  nombre,
  onChats,
  onNuevoChat,
}: {
  destino: Destino;
  espacio: Espacio;
  opciones: OpcionEspacio[];
  claveActiva: string;
  ocultas: FuncionOcultable[];
  avisos: Partial<Record<string, number>>;
  abierto: boolean;
  onElegir: (opcion: OpcionEspacio) => void;
  onEspacio: (espacio: Espacio) => void;
  nombre: string;
  onChats: () => void;
  onNuevoChat: () => void;
}) {
  const t = useTranslations("marco");
  const { irA } = useShell();
  const { seccion, delEspacio } = useSecciones();
  const ajustes = seccion("ajustes").etiqueta;
  const negocios = opciones.filter((o) => o.espacio === "negocio");

  const item = (id: SeccionId) => {
    const { etiqueta, Icono, proximamente } = seccion(id);
    return (
      <button key={id} type="button" aria-current={destino === id ? "page" : undefined} onClick={() => irA(id)}>
        <Icono size={20} />
        <span>{etiqueta}</span>
        {avisos[id] ? <em aria-label={t("buscador.para_atender", { n: avisos[id] })}>{avisos[id]}</em> : null}
        {proximamente ? <small>{t("menu.pronto")}</small> : null}
      </button>
    );
  };

  return (
    <nav className="eo-menu" aria-label={t("menu.nombre")} data-abierto={abierto || undefined}>
      <div className="eo-menu-angosto">
        <div className="eo-marca">
          <Image src="/transtech-logo.png" alt="" width={36} height={36} unoptimized />
          EOS
        </div>

        {opciones.map((o) => {
          const activa = o.clave === claveActiva;
          const Icono = o.espacio === "personal" ? UserRound : Store;
          return (
            <div key={o.clave}>
              <button
                type="button"
                className="eo-espacio"
                aria-current={activa ? "true" : undefined}
                onClick={() => onElegir(o)}
              >
                <Icono size={24} />
                <span>
                  <b>{o.nombre}</b>
                  <small>{o.detalle}</small>
                </span>
              </button>
              {activa ? (
                <div className="eo-cuadros">
                  {delEspacio(o.espacio, ocultas).map((s) => (
                    <button key={s.id} type="button" onClick={() => irA(s.id)}>
                      <s.Icono size={24} />
                      <span>{s.etiqueta}</span>
                      {avisos[s.id] ? <em aria-label={t("buscador.para_atender", { n: avisos[s.id] ?? 0 })}>{avisos[s.id]}</em> : null}
                    </button>
                  ))}
                </div>
              ) : null}
            </div>
          );
        })}

        <Consejo />

        <div className="eo-menu-pie">
          <button type="button" className="eo-redondo" aria-label={seccion("agenda").etiqueta} onClick={() => irA("agenda")}>
            <CalendarDays size={22} />
          </button>
          <button type="button" className="eo-redondo" aria-label={ajustes} onClick={() => irA("ajustes")}>
            <Settings size={22} />
          </button>
          <button type="button" className="eo-redondo" aria-label={seccion("ayuda").etiqueta} onClick={() => irA("ayuda")}>
            <LifeBuoy size={22} />
          </button>
        </div>
      </div>

      <div className="eo-menu-ancho">
        <button type="button" className="eo-menu-marca" aria-label={t("menu.ir_al_inicio")} onClick={() => irA("inicio")}>
          <Image src="/transtech-logo.png" alt="" width={28} height={28} unoptimized />
          EOS
        </button>

        <div className="eo-menu-lista">
          <Segmento espacio={espacio} onCambiar={onEspacio} />

          {espacio === "negocio" && negocios.length > 1 ? (
            <div className="eo-items" role="group" aria-label={t("menu.tus_negocios")}>
              {negocios.map((o) => (
                <button
                  key={o.clave}
                  type="button"
                  aria-pressed={o.clave === claveActiva}
                  onClick={() => o.clave !== claveActiva && onElegir(o)}
                >
                  <Store size={20} />
                  <span>{o.nombre}</span>
                </button>
              ))}
            </div>
          ) : null}

          <div className="eo-items">
            <button type="button" aria-current={destino === "inicio" ? "page" : undefined} onClick={() => irA("inicio")}>
              <House size={20} />
              <span>{t("lugares.inicio")}</span>
            </button>
            <button type="button" aria-current={destino === "chat" ? "page" : undefined} onClick={() => irA("chat")}>
              <MessageCircle size={20} />
              <span>{t("lugares.chat")}</span>
            </button>
          </div>
          <div className="eo-items">{delEspacio(espacio, ocultas).map((s) => item(s.id))}</div>
          <div className="eo-items">
            {/* "Cuenta y ajustes" es la fila con tu nombre, al pie. */}
            {COMUNES.filter((id) => id !== "ajustes").map(item)}
            {PROXIMAMENTE.map(item)}
          </div>
        </div>

        <div className="eo-items eo-menu-fijo">
          <button type="button" aria-haspopup="dialog" onClick={onChats}>
            <MessagesSquare size={20} />
            <span>{t("menu.conversaciones")}</span>
          </button>
          <button type="button" onClick={onNuevoChat}>
            <Plus size={20} />
            <span>{t("chats.nuevo")}</span>
          </button>
          <button
            type="button"
            aria-current={destino === "ajustes" ? "page" : undefined}
            aria-label={t("menu.cuenta_de", { nombre: nombre || t("menu.tu_cuenta"), seccion: ajustes })}
            onClick={() => irA("ajustes")}
          >
            <span className="eo-avatar">{inicialesDe(nombre)}</span>
            <span>
              <b>{nombre || t("menu.tu_cuenta")}</b>
              <small>{ajustes}</small>
            </span>
          </button>
        </div>
      </div>
    </nav>
  );
}

function Consejo() {
  const t = useTranslations("marco.menu");
  const [visible, setVisible] = useState(false);

  useEffect(() => {
    const espera = window.setTimeout(() => {
      try {
        setVisible(window.localStorage.getItem(CLAVE_CONSEJO) !== "visto");
      } catch {
        setVisible(true);
      }
    }, 0);
    return () => window.clearTimeout(espera);
  }, []);

  if (!visible) return null;

  return (
    <div className="eo-consejo">
      <b>{t("consejo_titulo")}</b>
      {t("consejo")}
      <button
        type="button"
        aria-label={t("consejo_cerrar")}
        onClick={() => {
          setVisible(false);
          try {
            window.localStorage.setItem(CLAVE_CONSEJO, "visto");
          } catch {
            // Sin almacenamiento, vuelve a aparecer la próxima vez.
          }
        }}
      >
        <X size={18} />
      </button>
    </div>
  );
}
