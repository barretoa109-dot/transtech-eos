"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  Check,
  Copy,
  Download,
  Globe,
  MessageSquareQuote,
  RefreshCw,
  Play,
  ShieldCheck,
  X,
} from "lucide-react";
import { useTranslations } from "use-intl";

import { armarCita, type Cita } from "@/lib/eos/cita";
import { separarReferencia, textoSinReferenciaDeFotos } from "@/lib/eos/fotos-chat";
import { formatoDuracion } from "@/lib/eos/videos";
import { leerRespuestaConFuentes, sitioDe } from "@/lib/eos/fuentes-web";
import RespuestaWeb from "./RespuestaWeb";
import ReportarRespuesta from "./ReportarRespuesta";
import type { ImagenDelMensaje } from "../types/chat";

type MessageBubbleProps = {
  rol: "usuario" | "eos";
  texto: string;
  nombre: string;
  /** Para poder decirle al backend sobre QUÉ mensaje se está preguntando. */
  mensajeId?: string;
  onRegenerar?: () => void;
  regenerando?: boolean;
  /** Sin esto no aparece nada: la burbuja sigue siendo texto y se copia igual. */
  onPreguntarSobre?: (cita: Cita) => void;
  /** Las fotos que mandó la persona, como miniaturas arriba del texto. */
  imagenes?: ImagenDelMensaje[];
};

function esEnlace(texto: string) {
  return (
    texto.startsWith("http://") ||
    texto.startsWith("https://") ||
    texto.startsWith("/descargar")
  );
}

/**
 * ¿Es un archivo que generó EOS? Solo entonces la tarjeta dice "Descargar
 * archivo". Cualquier otro enlace (una fuente, una página) se abre: antes
 * todos decían "Documento generado por EOS", aunque fueran de un diario.
 */
function esArchivoDeEOS(enlace: string): boolean {
  if (enlace.startsWith("/descargar") || enlace.startsWith("/api/documentos/")) return true;
  try {
    const u = new URL(enlace);
    return /(^|\.)transtech\.com\.py$|\.vercel\.app$/.test(u.hostname) && /^\/(descargar|api\/documentos\/)/.test(u.pathname);
  } catch {
    return false;
  }
}

/**
 * Los documentos que arma EOS se guardan como DESCRIPCIÓN, no como archivo, así
 * que el mismo enlace sirve para las tres extensiones: lo único que cambia es
 * `?formato=`. Por eso la burbuja ofrece los tres y no uno solo — pedirle a EOS
 * "ahora pasámelo en PDF" gastaría un mensaje del plan para rehacer algo que ya
 * está hecho.
 */
const FORMATOS_DOCUMENTO = [
  { clave: "excel", etiqueta: "Excel" },
  { clave: "pdf", etiqueta: "PDF" },
  { clave: "word", etiqueta: "Word" },
] as const;

function documentoDeEOS(texto: string): string | null {
  const enlace = texto.match(/^\/api\/documentos\/([0-9a-f-]{36})(\?[^\s]*)?$/i);
  return enlace ? enlace[1] : null;
}

function aprobacionDeEOS(texto: string): string | null {
  const enlace = texto.match(/https?:\/\/[^\s]+\/eos\/autonomy(?:\?[^\s]*)?/i);
  return enlace?.[0] ?? null;
}

export function renderizarTextoEnLinea(texto: string) {
  const partes = texto.split(/(\*\*[^*]+\*\*|`[^`]+`|https?:\/\/[^\s]+)/g);

  return partes.map((parte, index) => {
    if (!parte) return null;

    if (parte.startsWith("**") && parte.endsWith("**")) {
      return <strong key={`bold-${index}`}>{parte.slice(2, -2)}</strong>;
    }

    if (parte.startsWith("`") && parte.endsWith("`")) {
      return <code key={`code-${index}`}>{parte.slice(1, -1)}</code>;
    }

    if (/^https?:\/\//i.test(parte)) {
      return (
        <a
          key={`inline-link-${index}`}
          href={parte}
          target="_blank"
          rel="noopener noreferrer"
          className="message-inline-link"
        >
          {parte}
        </a>
      );
    }

    return <span key={`text-${index}`}>{parte}</span>;
  });
}

export default function MessageBubble({
  rol,
  texto,
  mensajeId = "",
  onRegenerar,
  regenerando = false,
  onPreguntarSobre,
  imagenes,
}: MessageBubbleProps) {
  const t = useTranslations("chat");
  const esUsuario = rol === "usuario";
  const fotos = esUsuario ? (imagenes ?? []).filter((i) => i.src) : [];

  // Con las miniaturas a la vista, la línea "[Imagen adjunta: …]" sobra.
  const sinFotos = fotos.length > 0 ? textoSinReferenciaDeFotos(texto, fotos.length) : texto;
  const referencia = esUsuario ? separarReferencia(sinFotos) : null;
  const textoVisible = referencia
    ? `${referencia.texto}\n\n[${t(`burbuja.adjunto.${referencia.etiqueta}`)}: ${referencia.nombres}]`.trimStart()
    : sinFotos;
  const lineas = textoVisible.split("\n");
  // Una respuesta con búsqueda web se muestra con citas tocables y tarjetas de fuentes.
  const conFuentes = esUsuario ? null : leerRespuestaConFuentes(textoVisible);
  // Un mensaje de solo fotos no lleva burbuja de texto vacía debajo.
  const mostrarBurbuja = !esUsuario || fotos.length === 0 || textoVisible.trim().length > 0;
  const [fotoAbierta, setFotoAbierta] = useState<ImagenDelMensaje | null>(null);

  useEffect(() => {
    if (!fotoAbierta) return;

    function alTeclear(evento: KeyboardEvent) {
      if (evento.key === "Escape") setFotoAbierta(null);
    }

    document.addEventListener("keydown", alTeclear);
    return () => document.removeEventListener("keydown", alTeclear);
  }, [fotoAbierta]);
  const [copiado, setCopiado] = useState(false);

  /*
   * ============================================================
   * PREGUNTAR SOBRE UN PEDAZO
   * ============================================================
   *
   * Se escucha `selectionchange` del documento y NO un `onMouseUp` de la
   * burbuja, por una razón que sólo se ve en el teléfono: ahí la selección la
   * hace el sistema operativo con sus manijas, y no hay ningún evento de mouse
   * que contar. `selectionchange` es el único que llega en los dos lados.
   *
   * Lo que NO se toca es la selección en sí: el menú nativo de copiar sigue
   * apareciendo y el Ctrl+C sigue funcionando. Esto se suma, no reemplaza.
   */
  const articuloRef = useRef<HTMLElement | null>(null);
  const [seleccion, setSeleccion] = useState<{ cita: Cita; x: number; y: number } | null>(null);

  const cerrarMenu = useCallback(() => setSeleccion(null), []);

  useEffect(() => {
    if (esUsuario || !onPreguntarSobre) return;

    function revisar() {
      const articulo = articuloRef.current;
      const sel = typeof window !== "undefined" ? window.getSelection() : null;

      if (!articulo || !sel || sel.isCollapsed || sel.rangeCount === 0) {
        setSeleccion(null);
        return;
      }

      // Las dos puntas adentro de ESTA burbuja. Una selección que empezó acá y
      // terminó en la de al lado no es una cita de este mensaje.
      const dentro =
        sel.anchorNode !== null &&
        sel.focusNode !== null &&
        articulo.contains(sel.anchorNode) &&
        articulo.contains(sel.focusNode);

      if (!dentro) {
        setSeleccion(null);
        return;
      }

      const cita = armarCita(sel.toString(), texto, mensajeId);
      if (!cita) {
        setSeleccion(null);
        return;
      }

      const rango = sel.getRangeAt(0).getBoundingClientRect();
      const caja = articulo.getBoundingClientRect();

      setSeleccion({
        cita,
        // Relativo a la burbuja: el chat se desplaza y una posición fija
        // quedaría flotando en el medio de la pantalla al hacer scroll.
        x: Math.max(0, Math.min(rango.left + rango.width / 2 - caja.left, caja.width)),
        y: Math.max(0, rango.top - caja.top),
      });
    }

    document.addEventListener("selectionchange", revisar);
    return () => document.removeEventListener("selectionchange", revisar);
  }, [esUsuario, mensajeId, onPreguntarSobre, texto]);

  function preguntarSobreLaSeleccion() {
    if (!seleccion || !onPreguntarSobre) return;

    onPreguntarSobre(seleccion.cita);
    window.getSelection()?.removeAllRanges();
    cerrarMenu();
  }

  async function copiarMensaje() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);

      window.setTimeout(() => {
        setCopiado(false);
      }, 1800);
    } catch (error) {
      console.error("No se pudo copiar el mensaje:", error);
    }
  }

  return (
    <div
      className={`message-row ${
        esUsuario ? "message-row-user" : "message-row-eos"
      }`}
    >
      <div className="message-column">
        {fotos.length > 0 ? (
          <div className={`message-fotos ${fotos.length === 1 ? "una" : ""}`}>
            {fotos.map((foto, indice) => (
              <button
                type="button"
                key={`${foto.ruta ?? foto.nombre}-${indice}`}
                className="message-foto"
                onClick={() => setFotoAbierta(foto)}
                aria-label={t("burbuja.ver_foto", { nombre: foto.nombre || t("burbuja.la_imagen") })}
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- base64 o enlace firmado de una hora: next/image no aporta nada acá. */}
                <img src={foto.src} alt={foto.nombre || t("burbuja.adjunto.imagen")} loading="lazy" />
                {foto.duracion ? (
                  // El video no se guarda: queda su primer cuadro, marcado como video.
                  <span className="message-video-marca" aria-hidden="true">
                    <Play size={10} fill="currentColor" strokeWidth={0} />
                    {formatoDuracion(foto.duracion)}
                  </span>
                ) : null}
              </button>
            ))}
          </div>
        ) : null}

        {fotoAbierta ? (
          <div
            className="message-foto-grande"
            role="dialog"
            aria-modal="true"
            aria-label={fotoAbierta.nombre || t("burbuja.adjunto.imagen")}
            onClick={() => setFotoAbierta(null)}
          >
            <button
              type="button"
              className="message-foto-cerrar"
              onClick={() => setFotoAbierta(null)}
              aria-label={t("burbuja.cerrar_foto")}
            >
              <X size={20} />
            </button>
            {/* eslint-disable-next-line @next/next/no-img-element -- ver arriba. */}
            <img
              src={fotoAbierta.src}
              alt={fotoAbierta.nombre || t("burbuja.adjunto.imagen")}
              onClick={(e) => e.stopPropagation()}
            />
          </div>
        ) : null}

        {mostrarBurbuja ? (
          <article
            ref={articuloRef}
            className={`message-bubble ${
              esUsuario ? "message-user" : "message-eos"
            }`}
          >
            {seleccion ? (
              <button
                type="button"
                className="message-quote-chip"
                style={{ left: `${seleccion.x}px`, top: `${seleccion.y}px` }}
                /*
                  `preventDefault` en el mousedown y en el touchstart: sin esto,
                  apretar el botón borra la selección ANTES del click y el
                  fragmento llega vacío. Es el detalle que hace que esto ande o
                  no ande, y no se ve hasta probarlo.
                */
                onMouseDown={(e) => e.preventDefault()}
                onTouchStart={(e) => e.preventDefault()}
                onClick={preguntarSobreLaSeleccion}
              >
                <MessageSquareQuote size={13} />
                <span>{t("burbuja.sobre_esto")}</span>
              </button>
            ) : null}

            <div className="message-content">
              {conFuentes ? (
                <RespuestaWeb datos={conFuentes} renderizarTexto={renderizarTextoEnLinea} />
              ) : lineas.map((linea, index) => {
                const limpio = linea.trim();

                if (!limpio) {
                  return (
                    <div
                      key={`space-${index}`}
                      className="message-space"
                    />
                  );
                }

                const documentoId = documentoDeEOS(limpio);
                const enlaceAprobacion = aprobacionDeEOS(limpio);

                if (enlaceAprobacion) {
                  return (
                    <div key={`aprobacion-${index}`} className="message-approval">
                      <span className="message-approval-icon">
                        <ShieldCheck size={19} />
                      </span>
                      <span className="message-file-text">
                        <strong>{t("burbuja.operacion")}</strong>
                        <small>{t("burbuja.operacion_detalle")}</small>
                      </span>
                      <a href={enlaceAprobacion} className="message-approval-button">
                        {t("burbuja.revisar")} <ArrowUpRight size={15} />
                      </a>
                    </div>
                  );
                }

                if (documentoId) {
                  return (
                    <div key={`documento-${index}`} className="message-file">
                      <span className="message-file-icon">
                        <Download size={18} />
                      </span>

                      <span className="message-file-text">
                        <strong>{t("burbuja.documento")}</strong>
                        <small>{t("burbuja.documento_detalle")}</small>
                      </span>

                      <span style={{ display: "inline-flex", gap: 8, flexWrap: "wrap" }}>
                        {FORMATOS_DOCUMENTO.map((formato) => (
                          <a
                            key={formato.clave}
                            href={`/api/documentos/${documentoId}?formato=${formato.clave}`}
                            className="message-file-formato"
                            rel="noopener noreferrer"
                          >
                            {formato.etiqueta}
                          </a>
                        ))}
                      </span>
                    </div>
                  );
                }

                if (esEnlace(limpio)) {
                  return (
                    <a
                      key={`link-${index}`}
                      href={limpio}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="message-file"
                    >
                      <span className="message-file-icon">
                        {esArchivoDeEOS(limpio) ? <Download size={18} /> : <Globe size={18} />}
                      </span>

                      <span className="message-file-text">
                        {esArchivoDeEOS(limpio) ? (
                          <>
                            <strong>{t("burbuja.descargar")}</strong>
                            <small>{t("burbuja.generado")}</small>
                          </>
                        ) : (
                          <>
                            <strong>{t("burbuja.abrir")}</strong>
                            <small>{sitioDe(limpio) || limpio}</small>
                          </>
                        )}
                      </span>

                      <ArrowUpRight size={17} />
                    </a>
                  );
                }

                if (
                  limpio.startsWith("•") ||
                  limpio.startsWith("-")
                ) {
                  return (
                    <div
                      key={`bullet-${index}`}
                      className="message-bullet"
                    >
                      <span className="message-bullet-dot" />

                      <span>
                        {renderizarTextoEnLinea(
                          limpio.replace(/^[-•]\s*/, ""),
                        )}
                      </span>
                    </div>
                  );
                }

                if (/^\d+\./.test(limpio)) {
                  const coincidencia = limpio.match(
                    /^(\d+)\.\s*(.*)$/,
                  );

                  return (
                    <div
                      key={`number-${index}`}
                      className="message-numbered"
                    >
                      <span>
                        {coincidencia?.[1] ?? index + 1}
                      </span>

                      <p>
                        {renderizarTextoEnLinea(
                          coincidencia?.[2] ?? limpio,
                        )}
                      </p>
                    </div>
                  );
                }

                if (
                  limpio.startsWith("### ") ||
                  limpio.startsWith("## ") ||
                  limpio.startsWith("# ")
                ) {
                  return (
                    <h3
                      key={`heading-${index}`}
                      className="message-heading"
                    >
                      {renderizarTextoEnLinea(
                        limpio.replace(/^#{1,3}\s*/, ""),
                      )}
                    </h3>
                  );
                }

                return (
                  <p
                    key={`paragraph-${index}`}
                    className="message-paragraph"
                  >
                    {renderizarTextoEnLinea(linea)}
                  </p>
                );
              })}
            </div>
          </article>
        ) : null}

        {!esUsuario ? (
          <div className="message-actions">
            <button
              type="button"
              onClick={copiarMensaje}
              className={`message-action ${
                copiado ? "message-action-success" : ""
              }`}
              title={t(copiado ? "burbuja.copiado" : "burbuja.copiar")}
              aria-label={
                t(copiado ? "burbuja.mensaje_copiado" : "burbuja.copiar_respuesta")
              }
            >
              {copiado ? <Check size={14} /> : <Copy size={14} />}
            </button>

            {/*
              El camino sin selección, que es el que salva al teléfono.

              En móvil la selección con las manijas del sistema funciona y
              muestra el mismo menú flotante, pero no siempre: hay teclados y
              navegadores donde el menú nativo tapa todo. Este botón cita el
              mensaje entero y deja preguntar igual, que es lo que importa.
            */}
            {onPreguntarSobre ? (
              <button
                type="button"
                onClick={() =>
                  onPreguntarSobre({ texto: texto.trim().slice(0, 1000), mensajeId })
                }
                className="message-action"
                title={t("burbuja.preguntar")}
                aria-label={t("burbuja.preguntar_respuesta")}
              >
                <MessageSquareQuote size={14} />
              </button>
            ) : null}

            {onRegenerar ? (
              <button
                type="button"
                onClick={onRegenerar}
                disabled={regenerando}
                className="message-action"
                title={t(regenerando ? "burbuja.regenerando" : "burbuja.regenerar")}
                aria-label={t("burbuja.regenerar_respuesta")}
              >
                <RefreshCw
                  size={14}
                  className={regenerando ? "message-regenerating" : ""}
                />
              </button>
            ) : null}

            <ReportarRespuesta mensajeId={mensajeId} texto={texto} />
          </div>
        ) : null}
      </div>

      <style jsx>{`
        .message-row {
          width: 100%;
          display: flex;
          align-items: flex-start;
          gap: 0;
          margin-bottom: 18px;
        }

        .message-row-user {
          justify-content: flex-end;
        }

        .message-row-eos {
          justify-content: flex-start;
        }

        .message-column {
          min-width: 0;
          max-width: min(780px, 100%);
          display: flex;
          flex-direction: column;
          align-items: flex-start;
        }

        .message-row-user .message-column {
          align-items: flex-end;
        }

        /*
          Las fotos van arriba de la burbuja, como en cualquier chat: cuadradas,
          recortadas al centro, en filas de hasta tres. Una sola va más grande
          y con su proporción, porque ahí sí se quiere ver entera.
        */
        .message-fotos {
          display: grid;
          grid-template-columns: repeat(3, 96px);
          gap: 6px;
          margin-bottom: 6px;
          justify-content: end;
        }

        .message-fotos.una {
          grid-template-columns: minmax(0, 240px);
        }

        .message-foto {
          position: relative;
          display: block;
          padding: 0;
          border: 1px solid rgba(120, 130, 150, 0.25);
          border-radius: 12px;
          overflow: hidden;
          background: rgba(120, 130, 150, 0.12);
          cursor: zoom-in;
          aspect-ratio: 1 / 1;
        }

        .message-fotos.una .message-foto {
          aspect-ratio: auto;
          max-height: 320px;
        }

        .message-foto img {
          display: block;
          width: 100%;
          height: 100%;
          object-fit: cover;
        }

        .message-fotos.una .message-foto img {
          height: auto;
          max-height: 320px;
          object-fit: contain;
        }

        .message-video-marca {
          position: absolute;
          left: 6px;
          bottom: 6px;
          display: inline-flex;
          align-items: center;
          gap: 4px;
          padding: 2px 7px;
          border-radius: 999px;
          background: rgba(8, 12, 20, 0.72);
          color: #fff;
          font-size: 13px;
          font-weight: 700;
          line-height: 16px;
        }

        .message-foto:focus-visible {
          outline: 2px solid #3b82f6;
          outline-offset: 2px;
        }

        .message-foto-grande {
          position: fixed;
          inset: 0;
          z-index: 1000;
          display: flex;
          align-items: center;
          justify-content: center;
          padding: 24px 16px;
          background: rgba(8, 12, 20, 0.86);
          cursor: zoom-out;
        }

        .message-foto-grande img {
          max-width: 100%;
          max-height: 100%;
          border-radius: 8px;
          object-fit: contain;
          cursor: default;
        }

        .message-foto-cerrar {
          position: absolute;
          top: max(16px, env(safe-area-inset-top));
          right: 16px;
          width: 40px;
          height: 40px;
          display: flex;
          align-items: center;
          justify-content: center;
          border: 0;
          border-radius: 999px;
          background: rgba(255, 255, 255, 0.14);
          color: #fff;
          cursor: pointer;
        }

        .message-bubble {
          width: fit-content;
          max-width: 100%;
          padding: 10px 16px;
          border-radius: 22px;
          font-size: 17px;
          line-height: 1.5;
          box-sizing: border-box;
          /* El chip flotante se ubica contra la burbuja, no contra la ventana. */
          position: relative;
        }

        /*
          El menú de "Preguntar sobre esto".

          Va POR ENCIMA de la selección y centrado en ella, como el de cualquier
          lector: abajo lo taparía el menú nativo del teléfono, que aparece
          exactamente ahí.

          Sin selección propia, para que apretarlo no se sume a la selección
          que justamente estamos por citar.
        */
        .message-quote-chip {
          position: absolute;
          z-index: 5;
          transform: translate(-50%, -118%);
          display: inline-flex;
          align-items: center;
          gap: 6px;
          padding: 7px 11px;
          border: 1px solid var(--linea-azul);
          border-radius: 999px;
          background: var(--panel);
          color: var(--blue);
          font-family: inherit;
          font-size: 13px;
          font-weight: 600;
          white-space: nowrap;
          cursor: pointer;
          user-select: none;
          box-shadow: 0 6px 18px var(--sombra);
        }

        .message-quote-chip:hover {
          background: var(--blue-light);
        }

        .message-user {
          border: 0;
          border-radius: 22px;
          background: var(--blue-light);
          color: var(--ink);
          box-shadow: none;
        }

        .message-eos {
          border: 0;
          border-radius: 0;
          background: transparent;
          color: var(--ink);
          box-shadow: none;
          padding-left: 0;
          padding-right: 0;
        }

        .message-content {
          display: block;
          overflow-wrap: anywhere;
        }

        .message-content :global(strong) {
          font-weight: 600;
        }

        .message-content :global(code) {
          padding: 2px 6px;
          border: 1px solid var(--line);
          border-radius: 7px;
          background: var(--line-soft);
          font-family:
            ui-monospace,
            SFMono-Regular,
            Menlo,
            Monaco,
            Consolas,
            monospace;
          font-size: 0.88em;
        }

        .message-user .message-content :global(code) {
          border-color: var(--linea-azul);
          background: rgba(255, 255, 255, 0.5);
        }

        .message-content :global(.message-inline-link) {
          color: var(--blue);
          font-weight: 600;
          text-decoration: underline;
          text-underline-offset: 3px;
        }

        .message-user
          .message-content
          :global(.message-inline-link) {
          color: var(--blue);
        }

        .message-space {
          height: 7px;
        }

        .message-paragraph {
          margin: 0 0 9px;
          white-space: pre-wrap;
        }

        .message-paragraph:last-child {
          margin-bottom: 0;
        }

        .message-heading {
          margin: 16px 0 8px;
          color: inherit;
          font-size: 19px;
          font-weight: 600;
          line-height: 1.3;
          letter-spacing: -0.02em;
        }

        .message-heading:first-child {
          margin-top: 0;
        }

        .message-bullet {
          display: flex;
          align-items: flex-start;
          gap: 10px;
          margin: 6px 0;
        }

        .message-bullet-dot {
          width: 6px;
          height: 6px;
          flex-shrink: 0;
          margin-top: 9px;
          border-radius: 999px;
          background: currentColor;
          opacity: 0.65;
        }

        .message-numbered {
          display: grid;
          grid-template-columns: 25px minmax(0, 1fr);
          gap: 9px;
          align-items: flex-start;
          margin: 7px 0;
        }

        .message-numbered > span {
          width: 23px;
          height: 23px;
          display: grid;
          place-items: center;
          margin-top: 1px;
          border-radius: 8px;
          background: var(--blue-light);
          color: var(--blue);
          font-size: 13px;
          font-weight: 600;
        }

        .message-user .message-numbered > span {
          background: rgba(255, 255, 255, 0.6);
          color: var(--blue);
        }

        .message-numbered p {
          margin: 0;
        }

        .message-file {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-top: 12px;
          padding: 12px;
          border: 1px solid var(--linea-azul);
          border-radius: 15px;
          background: var(--blue-light);
          color: var(--ink);
          text-decoration: none;
          transition:
            transform 180ms ease,
            border-color 180ms ease;
        }

        .message-approval {
          display: flex;
          align-items: center;
          gap: 12px;
          margin-top: 12px;
          padding: 13px;
          border: 1px solid var(--linea-azul);
          border-radius: 15px;
          background: var(--blue-light);
        }

        .message-approval-icon {
          width: 40px;
          height: 40px;
          flex-shrink: 0;
          display: grid;
          place-items: center;
          border-radius: 12px;
          background: var(--blue-solido);
          color: white;
        }

        .message-approval-button {
          min-height: 38px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          gap: 7px;
          flex-shrink: 0;
          padding: 0 13px;
          border-radius: 11px;
          background: var(--blue-solido);
          color: white;
          font-size: 13px;
          font-weight: 600;
          text-decoration: none;
        }

        .message-file:hover {
          transform: translateY(-2px);
          border-color: rgba(37, 99, 235, 0.35);
        }

        .message-file-icon {
          width: 39px;
          height: 39px;
          flex-shrink: 0;
          display: grid;
          place-items: center;
          border-radius: 12px;
          background: var(--blue-solido);
          color: white;
        }

        .message-file-text {
          min-width: 0;
          flex: 1;
          display: grid;
          gap: 2px;
        }

        .message-file-text strong {
          font-size: 14px;
          font-weight: 600;
        }

        .message-file-text small {
          color: var(--muted);
          font-size: 9px;
        }

        .message-actions {
          display: flex;
          align-items: center;
          gap: 7px;
          min-height: 30px;
          margin-top: 6px;
          padding-left: 3px;
        }

        .message-action {
          width: 27px;
          height: 27px;
          display: inline-flex;
          align-items: center;
          justify-content: center;
          border: 1px solid transparent;
          border-radius: 8px;
          background: transparent;
          color: var(--muted);
          font-family: inherit;
          cursor: pointer;
          transition:
            color 160ms ease,
            background 160ms ease,
            border-color 160ms ease;
        }

        .message-action:hover {
          border-color: var(--linea-azul);
          background: var(--blue-light);
          color: var(--blue);
        }

        .message-action:disabled {
          opacity: 0.55;
          cursor: not-allowed;
        }

        .message-action-success {
          color: var(--green-texto);
        }

        .message-regenerating {
          animation: message-spin 0.85s linear infinite;
        }

        @keyframes message-spin {
          to {
            transform: rotate(360deg);
          }
        }

        @media (max-width: 620px) {
          .message-column {
            max-width: 100%;
          }

          .message-fotos {
            grid-template-columns: repeat(3, 84px);
          }

          .message-bubble {
            padding: 10px 16px;
            font-size: 17px;
          }

          .message-approval {
            align-items: flex-start;
            flex-wrap: wrap;
          }

          .message-approval-button {
            width: 100%;
          }
        }
      `}</style>
    </div>
  );
}
