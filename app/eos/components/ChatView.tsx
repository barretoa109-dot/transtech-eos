"use client";

import { useEffect, useRef, useState } from "react";
import { ArrowUp, Mic, Plus, Play, X } from "lucide-react";

import { formatoDuracion } from "@/lib/eos/videos";
import MessageBubble from "./MessageBubble";
import PrimerAja from "./negocio/PrimerAja";
import type { ArchivoAdjunto, Mensaje } from "../types/chat";
import { debeEnviarConEnter } from "@/lib/eos/composer";
import { fusionarDictado } from "@/lib/eos/dictado";
import type { Cita } from "@/lib/eos/cita";
import { useDictado, type Dictado } from "./useDictado";
import RespuestaEnVivo from "./RespuestaEnVivo";
import type { EstadoEnVivo } from "../hooks/useChat";
import { compartirRecibidoNativo, estaEnAppNativa } from "@/lib/app-nativa/cliente";
import { archivoDesdeCompartido } from "@/lib/app-nativa/compartido";
import { activarPushNativo, escucharToquesDePush } from "@/lib/push/cliente";
import { comienzo, rubroDe } from "@/lib/eos/rubros";

type PromptCard = {
  key: string;
  icon: React.ReactNode;
  title: string;
  subtitle: string;
  /** Se manda tal cual al tocar la tarjeta. */
  prompt?: string;
  /** Se escribe en la caja y se deja para que la persona lo complete. */
  relleno?: string;
  /** Además de escribir el relleno, abre el selector de fotos. */
  adjuntar?: boolean;
};

const PROMPTS: PromptCard[] = [
  {
    key: "finanzas",
    icon: (
      <svg viewBox="0 0 24 24">
        <line x1="12" y1="1" x2="12" y2="23" />
        <path d="M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6" />
      </svg>
    ),
    title: "Finanzas",
    subtitle: "Analizá el flujo de caja del mes",
    prompt: "Analizá el flujo de caja del mes",
  },
  {
    key: "negocio",
    icon: (
      <svg viewBox="0 0 24 24">
        <path d="M3 3v18h18" />
        <path d="M18 17V9M13 17V5M8 17v-3" />
      </svg>
    ),
    title: "Negocio",
    subtitle: "Resumen de objetivos del Q3",
    prompt: "Dame un resumen de mis objetivos actuales",
  },
  {
    key: "documentos",
    icon: (
      <svg viewBox="0 0 24 24">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
      </svg>
    ),
    title: "Documentos",
    subtitle: "Buscá en tus documentos",
    prompt: "Buscá en mis documentos",
  },
  {
    key: "tareas",
    icon: (
      <svg viewBox="0 0 24 24">
        <polyline points="9 11 12 14 22 4" />
        <path d="M21 12v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11" />
      </svg>
    ),
    title: "Tareas",
    subtitle: "¿Qué tengo pendiente hoy?",
    prompt: "¿Qué tengo pendiente hoy?",
  },
];

/*
 * Las tarjetas de una cuenta que nunca escribió.
 *
 * Las de arriba piden análisis, y en una cuenta vacía no hay nada que
 * analizar: el 26 de septiembre de 2026 un cliente nuevo tocó "Analizá el
 * flujo de caja del mes", EOS le dijo que no había métricas, y no volvió a
 * escribir. Estas invitan a cargar el primer dato. No mandan nada: dejan el
 * comienzo de la frase en la caja para que la persona la termine con lo suyo.
 */
const PROMPTS_CUENTA_NUEVA: PromptCard[] = [
  {
    key: "venta",
    icon: PROMPTS[0].icon,
    title: "Ventas",
    subtitle: "Anotá tu primera venta",
    relleno: "Vendí ",
  },
  {
    key: "gasto",
    icon: PROMPTS[1].icon,
    title: "Gastos",
    subtitle: "Anotá un gasto de hoy",
    relleno: "Pagué ",
  },
  {
    key: "cliente",
    icon: PROMPTS[2].icon,
    title: "Clientes",
    subtitle: "Agregá un cliente",
    relleno: "Agregá a mi cliente ",
  },
  /*
   * La foto del cuaderno (punto 2 del plan de aceptación, 21/11/2026).
   * Cargar el catálogo a mano es lo que más frena a una cuenta nueva, y EOS ya
   * carga una lista de 20 productos desde una foto con su precio (20/20 en
   * `evals/bateria/foto-catalogo.mts`). Lo que faltaba era decirlo. Reemplaza
   * a "Tareas", que no es lo primero que hace un negocio en EOS.
   */
  {
    key: "foto-lista",
    icon: (
      <svg viewBox="0 0 24 24">
        <path d="M23 19a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h4l2-3h6l2 3h4a2 2 0 0 1 2 2z" />
        <circle cx="12" cy="13" r="4" />
      </svg>
    ),
    title: "Tu lista de productos",
    subtitle: "Mandá una foto del cuaderno y la cargo",
    relleno: "Cargá los productos de esta foto, con su precio y stock",
    adjuntar: true,
  },
];

/*
 * Las mismas cuatro tarjetas, pero con ejemplos del rubro que la persona
 * eligió al empezar (`lib/eos/rubros.ts`). "Vendí 3 lechones a 450 mil" le
 * dice a un criador de cerdos que esto es para él; "Vendí 2 remeras", no.
 * Tampoco mandan nada: el ejemplo se muestra y en la caja queda el comienzo.
 */
function tarjetasDeCuentaNueva(rubro: string | null | undefined): PromptCard[] {
  const r = rubroDe(rubro);
  if (!r) return PROMPTS_CUENTA_NUEVA;

  return [
    { ...PROMPTS_CUENTA_NUEVA[0], subtitle: `Ej.: «${r.venta}»`, relleno: comienzo(r.venta) },
    { ...PROMPTS_CUENTA_NUEVA[1], title: "Compras", subtitle: `Ej.: «${r.compra}»`, relleno: comienzo(r.compra) },
    { ...PROMPTS_CUENTA_NUEVA[2], key: "tercero", title: r.tercero.titulo, subtitle: r.tercero.subtitulo, relleno: r.tercero.relleno },
    PROMPTS_CUENTA_NUEVA[3],
  ];
}

/**
 * El saludo según la hora del día (franjas usuales en Paraguay), como abre
 * cualquier asistente: "Hola, Marta" no dice nada que la persona no sepa ya.
 */
function saludoDeLaHora(): string {
  const hora = new Date().getHours();
  if (hora < 6) return "Buenas noches";
  if (hora < 12) return "Buen día";
  if (hora < 19) return "Buenas tardes";
  return "Buenas noches";
}

/*
 * La pregunta de abajo rota entre estas al abrir un chat nuevo, en vez de
 * repetir siempre "¿En qué te ayudo hoy?": así se siente una conversación
 * con alguien, no una pantalla fija.
 */
const PREGUNTAS_INICIO = [
  "¿Qué resolvemos hoy?",
  "¿Qué hacemos hoy?",
  "¿Por dónde arrancamos?",
  "¿En qué andamos hoy?",
  "¿Qué anotamos primero?",
];

type ChatViewProps = {
  historial: Mensaje[];
  nombre: string;
  mensaje: string;
  cargando: boolean;
  /** "buscando_web" mientras el servidor investiga en la web. */
  fase?: string | null;
  /** La respuesta mientras se escribe (streaming). Sin eso, los puntitos de siempre. */
  vivo?: EstadoEnVivo;
  archivosAdjuntos: ArchivoAdjunto[];
  chatRef: React.RefObject<HTMLDivElement | null>;
  onMensajeChange: (value: string) => void;
  onEnviar: (texto?: string) => void;
  onArchivosSeleccionados: (files: File[]) => void;
  onQuitarArchivo: (indice: number) => void;
  obtenerEtiquetaArchivo: (archivo: ArchivoAdjunto) => string;
  formatearTamanio: (bytes?: number) => string;
  onRegenerar?: () => void;
  /** El pedazo de una respuesta de EOS sobre el que se está preguntando. */
  cita: Cita | null;
  onCitaChange: (cita: Cita | null) => void;
  /** La persona todavía no le escribió nunca a EOS. */
  cuentaNueva?: boolean;
  /** El rubro que eligió al empezar, si eligió (`lib/eos/rubros.ts`). */
  rubro?: string | null;
  /** Ya se sabe quién es: hasta entonces no hay nombre que saludar. */
  usuarioCargado?: boolean;
};

export default function ChatView({
  historial,
  nombre,
  mensaje,
  cargando,
  fase = null,
  vivo,
  archivosAdjuntos,
  chatRef,
  onMensajeChange,
  onEnviar,
  onArchivosSeleccionados,
  onQuitarArchivo,
  obtenerEtiquetaArchivo,
  formatearTamanio,
  onRegenerar,
  cita,
  onCitaChange,
  cuentaNueva = false,
  rubro = null,
  usuarioCargado = true,
}: ChatViewProps) {
  const started = historial.length > 0;
  const [focused, setFocused] = useState(false);
  const [esMovil, setEsMovil] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  /*
   * El texto actual en un ref para que el dictado no lo pise.
   *
   * `useDictado` guarda el callback una sola vez; si acá se le pasara una
   * clausura sobre `mensaje`, cada tramo dictado se sumaría al texto que había
   * cuando arrancó el micrófono y borraría lo dictado antes.
   */
  const mensajeRef = useRef(mensaje);

  useEffect(() => {
    mensajeRef.current = mensaje;
  }, [mensaje]);

  const dictado = useDictado((texto) => {
    onMensajeChange(fusionarDictado(mensajeRef.current, texto));
  });

  /*
   * Texto compartido desde otra app (Android, "Compartir con EOS"). Entra en la
   * caja del chat sin enviarse: la persona lo revisa y lo manda ella.
   */
  useEffect(() => {
    if (!estaEnAppNativa()) return;

    let vigente = true;
    let escucha: { remove(): Promise<void> } | null = null;

    compartirRecibidoNativo()
      .addListener("compartido", ({ texto, archivo }) => {
        // Una imagen (foto, comprobante) entra como adjunto, igual que con el clip.
        if (archivo) {
          onArchivosSeleccionados([archivoDesdeCompartido(archivo)]);
          return;
        }
        if (!texto) return;
        onMensajeChange(fusionarDictado(mensajeRef.current, texto));
      })
      .then((e) => {
        if (vigente) escucha = e;
        else void e.remove();
      })
      .catch(() => {});

    return () => {
      vigente = false;
      void escucha?.remove();
    };
  }, [onMensajeChange, onArchivosSeleccionados]);

  /*
   * El permiso de notificaciones se pide después del primer momento de valor:
   * cuando EOS ya respondió algo a un mensaje de la persona, no al abrir la app.
   */
  useEffect(() => {
    escucharToquesDePush();
  }, []);

  useEffect(() => {
    if (!estaEnAppNativa()) return;
    const hayMensajeDeLaPersona = historial.some((m) => m.rol === "usuario");
    const hayRespuestaDeEOS = historial.some((m) => m.rol === "eos" && m.texto.trim() !== "");
    if (hayMensajeDeLaPersona && hayRespuestaDeEOS) void activarPushNativo();
  }, [historial]);

  useEffect(() => {
    const media = window.matchMedia("(hover: none), (pointer: coarse), (max-width: 700px)");
    const actualizar = () => setEsMovil(media.matches);
    actualizar();
    media.addEventListener("change", actualizar);
    return () => media.removeEventListener("change", actualizar);
  }, []);

  const primerNombre = nombre.split(" ")[0] || nombre;
  const palabrasSaludo = `${saludoDeLaHora()}, ${primerNombre}`.split(" ");
  // Rota con la hora en vez de Math.random: React no deja llamar algo impuro en el render.
  const preguntaInicio = PREGUNTAS_INICIO[new Date().getMinutes() % PREGUNTAS_INICIO.length];

  function enviar(texto?: string) {
    onEnviar(texto);
  }

  function tocarTarjeta(tarjeta: PromptCard) {
    if (tarjeta.prompt) {
      enviar(tarjeta.prompt);
      return;
    }

    onMensajeChange(tarjeta.relleno ?? "");
    if (tarjeta.adjuntar) fileInputRef.current?.click();
    requestAnimationFrame(() => {
      const caja = document.querySelector<HTMLTextAreaElement>("#view-chat textarea");
      if (!caja) return;
      caja.focus();
      caja.setSelectionRange(caja.value.length, caja.value.length);
    });
  }

  function manejarTecla(event: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (
      debeEnviarConEnter({
        key: event.key,
        shiftKey: event.shiftKey,
        isComposing: event.nativeEvent.isComposing,
        esMovil,
      })
    ) {
      event.preventDefault();
      enviar();
    }
  }

  function manejarArchivoInput(event: React.ChangeEvent<HTMLInputElement>) {
    const archivos = Array.from(event.target.files ?? []);
    if (archivos.length > 0) onArchivosSeleccionados(archivos);

    // Se limpia siempre: sin esto, volver a elegir EL MISMO archivo no dispara
    // `change` —el valor no cambió— y el segundo intento parece no hacer nada.
    event.target.value = "";
  }

  return (
    <div className="view" id="view-chat" style={{ display: "flex", flexDirection: "column" }}>
      {!started && !usuarioCargado && (
        /*
         * Todavía no se sabe quién es. Antes acá se dibujaba el saludo con un
         * nombre de relleno ("Buenas tardes, Usuario") y al llegar el real
         * cambiaba a la vista. Mejor esperar: el bloque entra una sola vez,
         * ya con el nombre del cliente y con su animación de entrada.
         */
        <div className="hero-wrap">
          <div className="neg-loading" role="status">
            <span /> Cargando…
          </div>
        </div>
      )}

      {!started && usuarioCargado && (
        <div className="hero-wrap">
          <div className="greet-stage">
            <div className="greet">
              {palabrasSaludo.map((palabra, idx) => (
                <span
                  key={`${palabra}-${idx}`}
                  className="word"
                  style={{ animationDelay: `${0.05 + idx * 0.11}s, 1.4s` }}
                >
                  {palabra}
                </span>
              ))}
            </div>
          </div>
          <div className="greet-sub">{preguntaInicio}</div>

          <div className="prompts">
            {(cuentaNueva ? tarjetasDeCuentaNueva(rubro) : PROMPTS).map((p) => (
              <button key={p.key} type="button" className="prompt-card" onClick={() => tocarTarjeta(p)}>
                <div className="ic">{p.icon}</div>
                <div className="t">{p.title}</div>
                <div className="s">{p.subtitle}</div>
              </button>
            ))}
          </div>

          <div className="composer-wrap">
            <Composer
              mensaje={mensaje}
              cargando={cargando}
              archivosAdjuntos={archivosAdjuntos}
              focused={focused}
              setFocused={setFocused}
              onMensajeChange={onMensajeChange}
              onKeyDown={manejarTecla}
              onEnviar={() => enviar()}
              onArchivoClick={() => fileInputRef.current?.click()}
              onQuitarArchivo={onQuitarArchivo}
              obtenerEtiquetaArchivo={obtenerEtiquetaArchivo}
              formatearTamanio={formatearTamanio}
              dictado={dictado}
              cita={cita}
              onQuitarCita={() => onCitaChange(null)}
            />
          </div>
        </div>
      )}

      {started && (
        <div className="chat-wrap">
          <div className="messages" ref={chatRef}>
            {historial.map((m, i) => {
              /*
               * Solo la ÚLTIMA burbuja de EOS puede regenerarse: `regenerarRespuesta`
               * (en useChat.ts) resuelve "el último mensaje del usuario" y "la
               * última respuesta de EOS" sin más contexto, así que ofrecerlo en un
               * intercambio viejo regeneraría el más reciente, no el que se tocó.
               *
               * Esto es también el "reintentar" del punto 14 de la lista de
               * lanzamiento: un mensaje que terminó en error es una burbuja de EOS
               * como cualquier otra (`estado: "error"`), así que el mismo botón
               * sirve para las dos cosas sin duplicar nada.
               */
              const esUltimaDeEOS = m.rol === "eos" && i === historial.length - 1;

              return (
                <div className="msg-col" key={m.id ?? i}>
                  <MessageBubble
                    rol={m.rol}
                    texto={m.texto}
                    nombre={nombre}
                    mensajeId={m.id ?? String(i)}
                    onRegenerar={esUltimaDeEOS ? onRegenerar : undefined}
                    regenerando={esUltimaDeEOS && cargando}
                    onPreguntarSobre={onCitaChange}
                    imagenes={m.imagenes}
                  />
                  {esUltimaDeEOS && m.estado === "completado" && m.accion ? (
                    <PrimerAja accion={m.accion} />
                  ) : null}
                </div>
              );
            })}
            {cargando && (
              <div className="msg-row assistant">
                <div className="assistant-content">
                  <div className="assistant-name">
                    <span className="think-dot" />
                    EOS
                  </div>
                  {vivo?.activo ? (
                    <RespuestaEnVivo vivo={vivo} />
                  ) : (
                    <div className="typing">
                      <span />
                      <span />
                      <span />
                    </div>
                  )}
                  {fase === "buscando_web" && (
                    <p className="estado-busqueda" role="status" aria-live="polite">
                      Estoy buscando información actual…
                    </p>
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="composer-wrap docked">
            <Composer
              mensaje={mensaje}
              cargando={cargando}
              archivosAdjuntos={archivosAdjuntos}
              focused={focused}
              setFocused={setFocused}
              onMensajeChange={onMensajeChange}
              onKeyDown={manejarTecla}
              onEnviar={() => enviar()}
              onArchivoClick={() => fileInputRef.current?.click()}
              onQuitarArchivo={onQuitarArchivo}
              obtenerEtiquetaArchivo={obtenerEtiquetaArchivo}
              formatearTamanio={formatearTamanio}
              dictado={dictado}
              cita={cita}
              onQuitarCita={() => onCitaChange(null)}
            />
          </div>
        </div>
      )}

      {/* `multiple`: es lo que hace que el selector deje marcar más de una foto. */}
      <input ref={fileInputRef} type="file" multiple hidden onChange={manejarArchivoInput} />
    </div>
  );
}

type ComposerProps = {
  mensaje: string;
  cargando: boolean;
  archivosAdjuntos: ArchivoAdjunto[];
  focused: boolean;
  setFocused: (v: boolean) => void;
  onMensajeChange: (v: string) => void;
  onKeyDown: (e: React.KeyboardEvent<HTMLTextAreaElement>) => void;
  onEnviar: () => void;
  onArchivoClick: () => void;
  onQuitarArchivo: (indice: number) => void;
  obtenerEtiquetaArchivo: (archivo: ArchivoAdjunto) => string;
  formatearTamanio: (bytes?: number) => string;
  dictado: Dictado;
  cita: Cita | null;
  onQuitarCita: () => void;
};

function Composer({
  mensaje,
  cargando,
  archivosAdjuntos,
  focused,
  setFocused,
  onMensajeChange,
  onKeyDown,
  onEnviar,
  onArchivoClick,
  onQuitarArchivo,
  obtenerEtiquetaArchivo,
  formatearTamanio,
  dictado,
  cita,
  onQuitarCita,
}: ComposerProps) {
  const listo = mensaje.trim().length > 0 || archivosAdjuntos.length > 0;

  // Con el índice original: "Quitar" borra por posición en la lista completa.
  const conIndice = archivosAdjuntos.map((archivo, indice) => ({ archivo, indice }));
  const fotosAdjuntas = conIndice.filter(
    ({ archivo }) =>
      (archivo.tipo.startsWith("image/") || Boolean(archivo.video)) && Boolean(archivo.base64),
  );
  const otrosAdjuntos = conIndice.filter((a) => !fotosAdjuntas.includes(a));
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    if (!textarea) return;
    textarea.style.height = "auto";
    textarea.style.height = `${Math.min(textarea.scrollHeight, 132)}px`;
  }, [mensaje]);

  return (
    <>
      {/*
        Una tarjeta por adjunto, apiladas.

        Con diez archivos una lista de diez tarjetas grandes taparía el chat
        entero, así que arriba de tres se compactan (`file-preview-lista
        apretada`, en el CSS): la misma información en una línea cada una.

        Cada una tiene su propio "Quitar", con el nombre del archivo en el
        `aria-label`. Diez botones que dicen todos "Quitar" no le sirven a
        nadie que navegue con lector de pantalla.
      */}
      {/*
        El pedazo sobre el que se está preguntando, arriba del campo.

        Va ACÁ y no adentro del textarea a propósito: adentro, la persona lo
        podría editar sin querer y estaría preguntando sobre una frase que EOS
        nunca dijo. Afuera es una cita, con su "quitar", igual que un adjunto.
      */}
      {cita?.texto && (
        <div className="cita-preview">
          <span className="cita-preview-texto">{cita.texto}</span>
          <button type="button" onClick={onQuitarCita} aria-label="Quitar la cita">
            ×
          </button>
        </div>
      )}

      {/*
        Las fotos, en fila y solo la foto: se reconocen al verlas, y el nombre
        de archivo de un teléfono ("IMG_4957.jpg") no le dice nada a nadie.
        Cada una tiene su × con el nombre en el `aria-label`.
      */}
      {fotosAdjuntas.length > 0 && (
        <div className="adjuntos-fotos">
          {fotosAdjuntas.map(({ archivo, indice }) => (
            <div className="adjunto-foto" key={`${archivo.nombre}-${indice}`}>
              {/* eslint-disable-next-line @next/next/no-img-element -- base64 local, next/image no aplica. */}
              <img
                src={`data:${archivo.video ? "image/jpeg" : archivo.tipo};base64,${archivo.base64}`}
                alt={archivo.nombre}
              />
              {archivo.video ? (
                <span className="adjunto-video-marca" aria-hidden="true">
                  <Play size={9} fill="currentColor" strokeWidth={0} />
                  {formatoDuracion(archivo.video.duracion)}
                </span>
              ) : null}
              <button
                type="button"
                onClick={() => onQuitarArchivo(indice)}
                aria-label={`Quitar ${archivo.nombre}`}
              >
                <X size={12} strokeWidth={3} />
              </button>
            </div>
          ))}
        </div>
      )}

      {otrosAdjuntos.length > 0 && (
        <div className={`file-preview-lista ${otrosAdjuntos.length > 3 ? "apretada" : ""}`}>
          {otrosAdjuntos.map(({ archivo, indice }) => (
            <div className="file-preview" key={`${archivo.nombre}-${indice}`}>
              <div className="file-preview-info">
                <span className="file-preview-ic">{obtenerEtiquetaArchivo(archivo)}</span>
                <span className="file-preview-text">
                  <small>
                    {obtenerEtiquetaArchivo(archivo)} ADJUNTO
                    {archivo.tamanio ? ` · ${formatearTamanio(archivo.tamanio)}` : ""}
                  </small>
                  <strong>{archivo.nombre}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => onQuitarArchivo(indice)}
                aria-label={`Quitar ${archivo.nombre}`}
              >
                Quitar
              </button>
            </div>
          ))}
        </div>
      )}

      <div className={`composer ${focused ? "focused" : ""}`}>
        <textarea
          ref={textareaRef}
          rows={1}
          aria-label="Escribile a EOS"
          placeholder="Escribile a EOS..."
          value={mensaje}
          onChange={(e) => onMensajeChange(e.target.value)}
          onKeyDown={onKeyDown}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
        />
        <div className="composer-row2">
          <div className="composer-row2-left">
            <button type="button" className="icon-btn" onClick={onArchivoClick} aria-label="Adjuntar archivo">
              <Plus size={20} />
            </button>
          </div>
          <div className="composer-row2-right">
            {/*
              El micrófono solo aparece donde el navegador puede dictar. Un botón
              gris con "próximamente" ocupa el mismo lugar y no hace nada; peor,
              invita a apretarlo. Firefox no tiene reconocimiento de voz y no lo
              va a tener pronto, así que ahí simplemente no hay micrófono.
            */}
            {dictado.soportado && (
              <button
                type="button"
                /*
                  Rojo latiendo SOLO con el micrófono abierto de verdad. Mientras
                  se está pidiendo el permiso va en otro estado: el botón rojo
                  sobre un permiso denegado es exactamente lo que hacía creer que
                  EOS estaba grabando cuando no estaba pasando nada.
                */
                className={`icon-btn ${dictado.escuchando ? "escuchando" : ""} ${
                  dictado.estado === "pidiendo_permiso" ? "pidiendo" : ""
                }`}
                onClick={dictado.alternar}
                aria-label={
                  dictado.estado === "inactivo" ? "Dictar el mensaje" : "Dejar de dictar"
                }
                aria-pressed={dictado.estado !== "inactivo"}
                title={dictado.estado === "inactivo" ? "Dictar el mensaje" : "Dejar de dictar"}
              >
                <Mic size={20} />
              </button>
            )}
            <button
              type="button"
              className={`send-btn ${listo ? "ready" : ""}`}
              onClick={onEnviar}
              disabled={!listo || cargando}
              aria-label="Enviar"
            >
              <ArrowUp size={20} strokeWidth={2.2} />
            </button>
          </div>
        </div>
      </div>
      {/*
        Lo que se está escuchando ahora mismo, en gris y fuera del campo.
        Escribirlo dentro del textarea sería mentir sobre lo que se va a
        mandar: el navegador todavía puede corregirlo entero.

        `aria-live` para que un lector de pantalla lo diga sin robar el foco:
        quien no ve la pantalla necesita saber que lo están escuchando, y
        necesita saberlo mientras habla.
      */}
      <div className="composer-dictado" aria-live="polite">
        {dictado.estado === "pidiendo_permiso" && (
          <span className="dictado-estado">Pidiendo permiso al navegador…</span>
        )}
        {dictado.escuchando && (
          <span className="dictado-estado">
            {dictado.provisorio ? dictado.provisorio : "Escuchando…"}
          </span>
        )}
        {dictado.error && (
          <span className="dictado-error" role="alert">
            {/*
              El error dice además que se puede seguir escribiendo. No es
              relleno: lo que reportaron desde el teléfono no fue "no anda el
              micrófono", fue "se me trabó el chat". Con el botón en rojo, la
              persona no volvía a tocar el campo.
            */}
            {dictado.error} Podés seguir escribiendo normalmente.
          </span>
        )}
      </div>

    </>
  );
}
