"use client";

import { useEffect, useRef, useState } from "react";
import Image from "next/image";
import { ArrowUp, Camera, CalendarClock, Mic, Plus, Play, Receipt, Tag, Users, Wallet, X, type LucideIcon } from "lucide-react";
import { useTranslations } from "use-intl";

import { ZONA_PARAGUAY } from "@/lib/fecha";
import { formatoDuracion } from "@/lib/eos/videos";
import MessageBubble from "./MessageBubble";
import PrimerAja from "./negocio/PrimerAja";
import type { ArchivoAdjunto, Mensaje } from "../types/chat";
import { debeEnviarConEnter } from "@/lib/eos/composer";
import { fusionarDictado } from "@/lib/eos/dictado";
import type { Cita } from "@/lib/eos/cita";
import type { Espacio } from "./espacios";
import { useDictado, type Dictado } from "./useDictado";
import RespuestaEnVivo from "./RespuestaEnVivo";
import type { EstadoEnVivo } from "../hooks/useChat";
import { compartirRecibidoNativo, estaEnAppNativa } from "@/lib/app-nativa/cliente";
import { archivoDesdeCompartido } from "@/lib/app-nativa/compartido";
import { activarPushNativo, escucharToquesDePush } from "@/lib/push/cliente";
import { comienzo, rubroDe } from "@/lib/eos/rubros";

type Tarjeta = {
  clave: string;
  Icono: LucideIcon;
  titulo: string;
  detalle: string;
  /** Se escribe en la caja y se deja para que la persona lo complete. */
  relleno: string;
  /** Además de escribir el relleno, abre el selector de fotos. */
  adjuntar?: boolean;
};

/** Preguntas que se mandan tal cual al tocarlas. Solo preguntas: ninguna anota nada. */
const IDEAS = {
  personal: ["alcanza", "en_que_se_fue", "pendiente", "objetivos", "documentos"],
  negocio: ["flujo", "quien_me_debe", "pendiente", "objetivos", "documentos"],
} as const satisfies Record<Espacio, readonly string[]>;

/*
 * Las tarjetas de una cuenta que nunca escribió.
 *
 * Las preguntas de arriba piden análisis, y en una cuenta vacía no hay nada que
 * analizar: el 26 de septiembre de 2026 un cliente nuevo tocó "Analizá el
 * flujo de caja del mes", EOS le dijo que no había métricas, y no volvió a
 * escribir. Estas invitan a cargar el primer dato. No mandan nada: dejan el
 * comienzo de la frase en la caja para que la persona la termine con lo suyo.
 *
 * La foto del cuaderno (`foto_lista`, punto 2 del plan de aceptación,
 * 21/11/2026): cargar el catálogo a mano es lo que más frena a una cuenta
 * nueva, y EOS ya carga una lista de 20 productos desde una foto con su precio
 * (20/20 en `evals/bateria/foto-catalogo.mts`). Lo que faltaba era decirlo.
 */
const TARJETAS = {
  negocio: [
    { clave: "venta", Icono: Tag },
    { clave: "gasto_negocio", Icono: Receipt },
    { clave: "cliente", Icono: Users },
    { clave: "foto_lista", Icono: Camera, adjuntar: true },
  ],
  personal: [
    { clave: "gasto", Icono: Receipt },
    { clave: "ingreso", Icono: Wallet },
    { clave: "fijo", Icono: CalendarClock },
    { clave: "extracto", Icono: Camera, adjuntar: true },
  ],
} as const satisfies Record<Espacio, readonly { clave: string; Icono: LucideIcon; adjuntar?: boolean }[]>;

/*
 * Las tarjetas del negocio van con ejemplos del rubro que la persona eligió al
 * empezar (`lib/eos/rubros.ts`). "Vendí 3 lechones a 450 mil" le dice a un
 * criador de cerdos que esto es para él; "Vendí 2 remeras", no. Tampoco mandan
 * nada: el ejemplo se muestra y en la caja queda el comienzo.
 */
function useTarjetasDeCuentaNueva(espacio: Espacio, rubro: string | null | undefined): Tarjeta[] {
  const t = useTranslations("chat");
  const tarjetas: Tarjeta[] = TARJETAS[espacio].map((tarjeta) => ({
    ...tarjeta,
    titulo: t(`tarjetas.${tarjeta.clave}.titulo`),
    detalle: t(`tarjetas.${tarjeta.clave}.detalle`),
    // El espacio del final es parte del comienzo de la frase.
    relleno: t(`tarjetas.${tarjeta.clave}.relleno`),
  }));

  const r = espacio === "negocio" ? rubroDe(rubro)?.clave : undefined;
  if (!r) return tarjetas;

  const ejemplo = (texto: string) => t("tarjetas.ejemplo", { ejemplo: texto });
  const venta = t(`rubros.${r}.venta`);
  const compra = t(`rubros.${r}.compra`);

  return [
    { ...tarjetas[0], detalle: ejemplo(venta), relleno: comienzo(venta) },
    { ...tarjetas[1], titulo: t("tarjetas.compras"), detalle: ejemplo(compra), relleno: comienzo(compra) },
    {
      ...tarjetas[2],
      titulo: t(`rubros.${r}.tercero`),
      detalle: ejemplo(t(`rubros.${r}.tercero_ejemplo`)),
      relleno: t(`rubros.${r}.tercero_relleno`),
    },
    tarjetas[3],
  ];
}

/**
 * El saludo según la hora del día (franjas usuales en Paraguay), como abre
 * cualquier asistente: "Hola, Marta" no dice nada que la persona no sepa ya.
 */
function momentoDelDia(): "manana" | "tarde" | "noche" {
  // La hora de Paraguay, no la del aparato: el servidor y el teléfono tienen que decir lo mismo.
  const hora = Number(new Intl.DateTimeFormat("en-US", { hour: "numeric", hourCycle: "h23", timeZone: ZONA_PARAGUAY }).format(new Date()));
  if (hora < 6) return "noche";
  if (hora < 12) return "manana";
  if (hora < 19) return "tarde";
  return "noche";
}

/*
 * La pregunta de abajo rota entre estas al abrir un chat nuevo, en vez de
 * repetir siempre "¿En qué te ayudo hoy?": así se siente una conversación
 * con alguien, no una pantalla fija.
 */
const PREGUNTAS_INICIO = ["resolvemos", "hacemos", "arrancamos", "andamos", "anotamos"] as const;

type ChatViewProps = {
  espacio: Espacio;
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
  /** Llegó algo compartido desde otra app: hay que mostrar el chat. */
  onCompartido?: () => void;
};

export default function ChatView({
  espacio,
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
  onCompartido,
}: ChatViewProps) {
  const t = useTranslations("chat");
  const tc = useTranslations("common");
  const tarjetas = useTarjetasDeCuentaNueva(espacio, rubro);
  const started = historial.length > 0;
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
        onCompartido?.();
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
  }, [onMensajeChange, onArchivosSeleccionados, onCompartido]);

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
  // Rota con el minuto en vez de Math.random: React no deja llamar algo impuro en el render.
  const [preguntaInicio] = useState(() => PREGUNTAS_INICIO[new Date().getMinutes() % PREGUNTAS_INICIO.length]);

  function enviar(texto?: string) {
    onEnviar(texto);
  }

  function tocarTarjeta(tarjeta: Tarjeta) {
    onMensajeChange(tarjeta.relleno);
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
    <div className="eo-chat" id="view-chat">
      <div className="messages" ref={chatRef}>
        {!started && !usuarioCargado && (
          /*
           * Todavía no se sabe quién es. Antes acá se dibujaba el saludo con un
           * nombre de relleno ("Buenas tardes, Usuario") y al llegar el real
           * cambiaba a la vista. Mejor esperar: el bloque entra una sola vez.
           */
          <div className="neg-loading" role="status">
            <span /> {tc("estados.cargando")}
          </div>
        )}

        {!started && usuarioCargado && (
          <div className="eo-saludo">
            <span className="eo-logo">
              <Image src="/transtech-logo.png" alt="" width={62} height={62} unoptimized />
            </span>
            <h1 suppressHydrationWarning>
              {t("saludo", { momento: momentoDelDia(), nombre: primerNombre })}
            </h1>
            <p suppressHydrationWarning>{t(`inicio.${preguntaInicio}`)}</p>

            {cuentaNueva ? (
              <div className="eo-tarjeta">
                {tarjetas.map((tarjeta) => (
                  <button key={tarjeta.clave} type="button" className="eo-fila" onClick={() => tocarTarjeta(tarjeta)}>
                    <span className="eo-icono">
                      <tarjeta.Icono size={22} />
                    </span>
                    <span className="eo-fila-texto">
                      <b>{tarjeta.titulo}</b>
                      <small>{tarjeta.detalle}</small>
                    </span>
                  </button>
                ))}
              </div>
            ) : (
              <div className="eo-ideas">
                {IDEAS[espacio].map((idea) => (
                  <button key={idea} type="button" onClick={() => enviar(t(`ideas.${idea}`))}>
                    {t(`ideas.${idea}`)}
                  </button>
                ))}
              </div>
            )}
          </div>
        )}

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
                  {t("buscando_web")}
                </p>
              )}
            </div>
          </div>
        )}

        <p className="eo-ia">{t("ia")}</p>
      </div>

      <div className="eo-chat-caja">
        <Composer
          mensaje={mensaje}
          cargando={cargando}
          archivosAdjuntos={archivosAdjuntos}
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

      {/* `multiple`: es lo que hace que el selector deje marcar más de una foto. */}
      <input ref={fileInputRef} type="file" multiple hidden onChange={manejarArchivoInput} />
    </div>
  );
}

type ComposerProps = {
  mensaje: string;
  cargando: boolean;
  archivosAdjuntos: ArchivoAdjunto[];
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
  const t = useTranslations("chat");
  const tc = useTranslations("common");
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
          <button type="button" onClick={onQuitarCita} aria-label={t("caja.quitar_cita")}>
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
                aria-label={t("caja.quitar", { nombre: archivo.nombre })}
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
                    {t("caja.adjunto", { tipo: obtenerEtiquetaArchivo(archivo) })}
                    {archivo.tamanio ? ` · ${formatearTamanio(archivo.tamanio)}` : ""}
                  </small>
                  <strong>{archivo.nombre}</strong>
                </span>
              </div>
              <button
                type="button"
                onClick={() => onQuitarArchivo(indice)}
                aria-label={t("caja.quitar", { nombre: archivo.nombre })}
              >
                {tc("acciones.quitar")}
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="composer">
        <textarea
          ref={textareaRef}
          rows={1}
          aria-label={t("caja.escribile")}
          placeholder={t("caja.mensaje")}
          value={mensaje}
          onChange={(e) => onMensajeChange(e.target.value)}
          onKeyDown={onKeyDown}
        />
        <div className="composer-row2">
          <div className="composer-row2-left">
            <button type="button" className="icon-btn" onClick={onArchivoClick} aria-label={t("caja.adjuntar")}>
              <Plus size={22} />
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
                aria-label={t(dictado.estado === "inactivo" ? "voz.dictar" : "voz.dejar")}
                aria-pressed={dictado.estado !== "inactivo"}
                title={t(dictado.estado === "inactivo" ? "voz.dictar" : "voz.dejar")}
              >
                <Mic size={20} />
              </button>
            )}
            <button
              type="button"
              className={`send-btn ${listo ? "ready" : ""}`}
              onClick={onEnviar}
              disabled={!listo || cargando}
              aria-label={tc("acciones.enviar")}
            >
              <ArrowUp size={20} />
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
          <span className="dictado-estado">{t("voz.permiso")}</span>
        )}
        {dictado.escuchando && (
          <span className="dictado-estado">
            {dictado.provisorio ? dictado.provisorio : t("voz.escuchando")}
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
            {t("voz.segui", { motivo: dictado.error })}
          </span>
        )}
      </div>

    </>
  );
}
