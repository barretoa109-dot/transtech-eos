"use client";

import { useEffect, useRef, useState } from "react";
import { Archive, ArchiveRestore, ChevronRight, Ellipsis, Pencil, Plus, Search, Share2, Trash2 } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { filtrarConversaciones } from "@/lib/eos/buscar-chats";
import { REGION } from "@/lib/regional/formato";
import type { Idioma } from "@/lib/regional/idiomas";

export type Conversacion = {
  id: string;
  titulo: string | null;
  created_at?: string;
  archivada_at?: string | null;
};

/** Ancho del menú de tres puntos, para alinearlo al borde derecho del chat. */
const ANCHO_MENU = 196;
/** Alto aproximado: si no entra debajo del chat, se abre hacia arriba. */
const ALTO_MENU = 200;

type MenuAbierto = { id: string; top: number; left: number; haciaArriba: boolean };
type TextoCompartir = { id: string; texto: Promise<string | null>; listo?: string | null };

export type ListaChatsProps = {
  /** La conversación abierta, si se está mirando el chat. */
  abierta: string | null;
  conversaciones: Conversacion[];
  busqueda: string;
  /** Chats con un mensaje que coincide con la búsqueda, y el pedazo que coincide. */
  coincidencias: Record<string, string>;
  /** Mientras se busca en los mensajes. */
  buscando: boolean;
  onBusqueda: (valor: string) => void;
  onNuevo: () => void;
  onAbrir: (id: string) => void;
  /** Cada una devuelve si se pudo; si no, la lista avisa y no cambia nada. */
  onRenombrar: (id: string, titulo: string) => Promise<boolean>;
  onArchivar: (id: string, archivar: boolean) => Promise<boolean>;
  onEliminar: (id: string) => Promise<boolean>;
  /** El texto de la conversación para compartir, o null si no se pudo leer. */
  onTextoParaCompartir: (id: string, titulo: string) => Promise<string | null>;
};

/** Las conversaciones: en el celular en una hoja, en la computadora en el lateral. */
export default function ListaChats({
  abierta,
  conversaciones,
  busqueda,
  coincidencias,
  buscando,
  onBusqueda,
  onNuevo,
  onAbrir,
  onRenombrar,
  onArchivar,
  onEliminar,
  onTextoParaCompartir,
}: ListaChatsProps) {
  const t = useTranslations("marco.chats");
  const idioma = useLocale();
  const [menu, setMenu] = useState<MenuAbierto | null>(null);
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [tituloEditado, setTituloEditado] = useState("");
  const [verArchivados, setVerArchivados] = useState(false);
  const [aviso, setAviso] = useState("");
  const cajaRef = useRef<HTMLDivElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  /*
   * El texto a compartir se empieza a leer al ABRIR el menú, no al tocar
   * "Compartir". En el celular, la hoja de compartir solo se abre si se pide
   * enseguida del toque; si antes hay que esperar a la base, Safari la
   * rechaza por no venir de un gesto de la persona.
   */
  const textoCompartirRef = useRef<TextoCompartir | null>(null);

  // Por título y por lo que se habló (`lib/eos/buscar-chats.ts`). Buscando
  // aparecen también los archivados: a veces lo que se busca está justo en
  // un chat que se guardó para que no estorbe.
  const conversacionesFiltradas = busqueda
    ? filtrarConversaciones(conversaciones, busqueda, coincidencias)
    : conversaciones.filter((c) => !c.archivada_at);
  const archivadas = busqueda ? [] : conversaciones.filter((c) => c.archivada_at);

  useEffect(() => {
    if (!menu) return;

    function alTocarAfuera(evento: PointerEvent) {
      if (menuRef.current && !menuRef.current.contains(evento.target as Node)) setMenu(null);
    }
    function alPresionarTecla(evento: KeyboardEvent) {
      if (evento.key === "Escape") setMenu(null);
    }

    document.addEventListener("pointerdown", alTocarAfuera);
    document.addEventListener("keydown", alPresionarTecla);
    return () => {
      document.removeEventListener("pointerdown", alTocarAfuera);
      document.removeEventListener("keydown", alPresionarTecla);
    };
  }, [menu]);

  useEffect(() => {
    if (!aviso) return;
    const timeout = window.setTimeout(() => setAviso(""), 3500);
    return () => window.clearTimeout(timeout);
  }, [aviso]);

  function abrirMenu(evento: React.MouseEvent<HTMLButtonElement>, c: Conversacion) {
    evento.stopPropagation();

    if (menu?.id === c.id) {
      setMenu(null);
      return;
    }

    /*
     * El menú se ubica a mano sobre la caja de la lista, y baja con ella
     * cuando se desplaza. En los últimos chats se abre hacia arriba.
     */
    const boton = evento.currentTarget;
    const lateral = cajaRef.current;
    if (!lateral) return;

    const b = boton.getBoundingClientRect();
    const l = lateral.getBoundingClientRect();
    const haciaArriba = b.bottom + ALTO_MENU > window.innerHeight - 8;

    setMenu({
      id: c.id,
      top: haciaArriba ? b.top - l.top - 4 : b.bottom - l.top + 4,
      left: Math.max(8, b.right - l.left - ANCHO_MENU),
      haciaArriba,
    });

    const pedido: TextoCompartir = { id: c.id, texto: onTextoParaCompartir(c.id, c.titulo || t("nuevo")) };
    void pedido.texto.then((texto) => {
      pedido.listo = texto;
    });
    textoCompartirRef.current = pedido;
  }

  async function compartir(c: Conversacion) {
    setMenu(null);

    const pedido = textoCompartirRef.current;
    const texto = pedido?.id === c.id ? (pedido.listo !== undefined ? pedido.listo : await pedido.texto) : null;

    if (!texto) {
      setAviso(t("error_leer"));
      return;
    }

    if (typeof navigator.share === "function") {
      try {
        await navigator.share({ title: c.titulo || t("nuevo"), text: texto });
        return;
      } catch (error) {
        // Cerrar la hoja sin elegir nada no es un error.
        if (error instanceof DOMException && error.name === "AbortError") return;
      }
    }

    try {
      await navigator.clipboard.writeText(texto);
      setAviso(t("copiado"));
    } catch {
      setAviso(t("error_compartir"));
    }
  }

  function empezarRenombrar(c: Conversacion) {
    setMenu(null);
    setEditandoId(c.id);
    setTituloEditado(c.titulo || "");
  }

  async function terminarRenombrar(c: Conversacion) {
    // Enter y después el blur del campo llaman dos veces: la segunda no hace nada.
    if (editandoId !== c.id) return;
    setEditandoId(null);

    const nuevo = tituloEditado.trim();
    if (!nuevo || nuevo === (c.titulo || "").trim()) return;

    if (!(await onRenombrar(c.id, nuevo))) setAviso(t("error_renombrar"));
  }

  async function archivar(c: Conversacion) {
    setMenu(null);
    const archivar = !c.archivada_at;

    if (await onArchivar(c.id, archivar)) {
      setAviso(archivar ? t("archivado_ok") : t("desarchivado_ok"));
    } else {
      setAviso(archivar ? t("error_archivar") : t("error_desarchivar"));
    }
  }

  async function eliminar(c: Conversacion) {
    setMenu(null);
    const titulo = c.titulo || t("nuevo");

    if (!window.confirm(t("confirmar_eliminar", { titulo }))) {
      return;
    }

    if (!(await onEliminar(c.id))) setAviso(t("error_eliminar"));
  }

  function filaDeChat(c: Conversacion) {
    const activo = c.id === abierta;
    const titulo = c.titulo || t("nuevo");

    if (editandoId === c.id) {
      return (
        <div key={c.id} className="conv-row">
          <div className={`conv editing ${activo ? "active" : ""}`}>
            <input
              className="conv-rename"
              aria-label={t("nuevo_nombre")}
              value={tituloEditado}
              maxLength={80}
              autoFocus
              onFocus={(e) => e.currentTarget.select()}
              onChange={(e) => setTituloEditado(e.target.value)}
              onBlur={() => void terminarRenombrar(c)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void terminarRenombrar(c);
                } else if (e.key === "Escape") {
                  e.stopPropagation();
                  setEditandoId(null);
                }
              }}
            />
          </div>
        </div>
      );
    }

    return (
      <div key={c.id} className={`conv-row ${menu?.id === c.id ? "menu-open" : ""}`}>
        <button
          type="button"
          className={`conv ${activo ? "active" : ""}`}
          onClick={() => onAbrir(c.id)}
        >
          <span className="t">{titulo}</span>
          {busqueda && coincidencias[c.id] ? <span className="frag">{coincidencias[c.id]}</span> : null}
          <span className="d">
            {formatearFecha(c.created_at, idioma)}
            {busqueda && c.archivada_at ? ` · ${t("archivado")}` : ""}
          </span>
        </button>
        <button
          type="button"
          className="conv-more"
          aria-label={t("opciones", { titulo })}
          aria-haspopup="menu"
          aria-expanded={menu?.id === c.id}
          onClick={(e) => abrirMenu(e, c)}
        >
          <Ellipsis size={16} />
        </button>
      </div>
    );
  }
  const conversacionDelMenu = menu ? conversaciones.find((c) => c.id === menu.id) : undefined;

  return (
    <div className="eo-chats" ref={cajaRef}>
      <button type="button" className="eo-chats-nuevo" onClick={onNuevo}>
        <Plus size={20} /> {t("nuevo")}
      </button>

      <label className="eo-chats-buscar">
        <Search size={18} />
        <input
          type="search"
          aria-label={t("buscar")}
          placeholder={t("buscar")}
          value={busqueda}
          onChange={(e) => onBusqueda(e.target.value)}
        />
      </label>

      {conversacionesFiltradas.length === 0 ? (
        <p className="eo-vacio">
          {busqueda ? (buscando ? t("buscando") : t("sin_resultados")) : t("vacio")}
        </p>
      ) : (
        conversacionesFiltradas.map(filaDeChat)
      )}

      {archivadas.length > 0 ? (
        <>
          <button
            type="button"
            className={`eo-archivados${verArchivados ? " abierto" : ""}`}
            aria-expanded={verArchivados}
            onClick={() => setVerArchivados((v) => !v)}
          >
            <ChevronRight size={16} />
            {t("archivados", { n: archivadas.length })}
          </button>
          {verArchivados ? archivadas.map(filaDeChat) : null}
        </>
      ) : null}

      {menu && conversacionDelMenu ? (
        <div
          ref={menuRef}
          className={`conv-menu ${menu.haciaArriba ? "up" : ""}`}
          role="menu"
          style={{ top: menu.top, left: menu.left, width: ANCHO_MENU }}
        >
          <button type="button" role="menuitem" onClick={() => void compartir(conversacionDelMenu)}>
            <Share2 size={15} /> {t("compartir")}
          </button>
          <button type="button" role="menuitem" onClick={() => empezarRenombrar(conversacionDelMenu)}>
            <Pencil size={15} /> {t("renombrar")}
          </button>
          <button type="button" role="menuitem" onClick={() => void archivar(conversacionDelMenu)}>
            {conversacionDelMenu.archivada_at ? (
              <>
                <ArchiveRestore size={15} /> {t("desarchivar")}
              </>
            ) : (
              <>
                <Archive size={15} /> {t("archivar")}
              </>
            )}
          </button>
          <button type="button" role="menuitem" className="danger" onClick={() => void eliminar(conversacionDelMenu)}>
            <Trash2 size={15} /> {t("eliminar")}
          </button>
        </div>
      ) : null}
      {aviso ? (
        <div className="conv-aviso" role="status">
          {aviso}
        </div>
      ) : null}
    </div>
  );
}

function formatearFecha(fecha: string | undefined, idioma: Idioma) {
  if (!fecha) return "";

  const valor = new Date(fecha);
  if (Number.isNaN(valor.getTime())) return "";

  return valor.toLocaleDateString(REGION[idioma], { day: "2-digit", month: "short" });
}
