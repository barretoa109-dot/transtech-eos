import type { ArchivoAdjunto, Mensaje } from "../types/chat";
import type { Cita } from "@/lib/eos/cita";
import type { EspacioDelChat } from "@/lib/eos/espacio";
import { enviarHastaQueLlegue, type ConsultaBuzon } from "@/lib/eos/envio-confiable";
import { HISTORIAL_MAXIMO } from "@/lib/eos/historial";
import { ErrorConAviso } from "@/lib/regional/aviso";
import { crearLectorDeEventos, type EventoVivo } from "@/lib/eos/stream-eventos";

type EnviarEOSParams = {
  usuarioId: string;
  conversacionId: string;
  nombre: string;
  plan: string;
  mensaje: string;
  historial: Mensaje[];
  nuevoChat: boolean;
  archivos?: ArchivoAdjunto[];
  cita?: Cita | null;
  /**
   * Desde qué espacio se escribe: Personal o el negocio.
   *
   * El servidor no tiene otra forma de saberlo —la sesión no lo dice y la
   * conversación recién lo guarda desde la v256—, y sin eso el contexto de
   * cada mensaje lleva las dos cosas juntas. Ver `lib/eos/espacio.ts`.
   */
  espacio?: EspacioDelChat;
  /** La etapa en que está el pedido en el servidor ("buscando_web"), mientras se espera. */
  alCambiarFase?: (fase: string | null) => void;
  /**
   * Pide la respuesta en streaming y avisa de los pasos y del texto a medida
   * que salen. Solo es una vista previa: lo que devuelve `enviarMensajeAEOS`
   * es la respuesta de siempre. Si el servidor no tiene el streaming prendido,
   * esto nunca se llama y todo anda como antes.
   */
  alEventoVivo?: (evento: EventoVivo) => void;
};

/** El servidor contestó que no: su explicación, en español, y el código que la identifica. */
export class ErrorDeEOS extends Error {
  constructor(
    mensaje: string,
    readonly estado: number,
    readonly codigo: string,
  ) {
    super(mensaje);
    this.name = "ErrorDeEOS";
  }
}

export type RespuestaEOS = {
  /** El código de un rechazo del servidor (`EOS_MESSAGE_LIMIT_REACHED`). */
  codigo?: string;
  respuesta?: string;
  archivo_url?: string;
  archivo_tipo?: string;
  archivo_nombre?: string;
  tipo?: string;
  accion?: string;
  metadata?: Record<string, unknown>;
};

function limpiarTexto(valor: unknown): string {
  if (typeof valor !== "string") return "";
  return valor.replace(/^=/,"")
    .replace(/^```json/i,"")
    .replace(/^```/,"")
    .replace(/```$/,"")
    .replace(/\\n/g,"\n")
    .replace(/\\"/g,'"')
    .trim();
}

function normalizarRespuesta(valor: unknown): RespuestaEOS {
  let data:any = valor;
  if(typeof data==="string"){
    try{ data=JSON.parse(data.trim()); }
    catch{
      return {respuesta:limpiarTexto(data),tipo:"texto",accion:"RESPONDER",archivo_url:"",archivo_tipo:"",archivo_nombre:"",metadata:{}};
    }
  }
  if(data?.body && typeof data.body==="object") data=data.body;
  if(data?.response?.body && typeof data.response.body==="object") data=data.response.body;
  if(data?.data && typeof data.data==="object") data={...data,...data.data};

  const original=String(data?.respuesta||data?.output||data?.text||data?.message||"");
  const url=String(
    data?.archivo_url||
    data?.archivoUrl||
    data?.download_url||
    data?.url||
    (original.match(/https?:\/\/[^\s]+/)?.[0]||"")
  ).trim();

  return {
    // Vacía si no vino texto: lo que se dice en ese caso lo escribe `useChat`.
    respuesta: limpiarTexto(original.replace(/Descargar archivo:\s*https?:\/\/[^\s]+/i,"")),
    codigo: typeof data?.code==="string" ? data.code : "",
    tipo: url ? "archivo" : String(data?.tipo||"texto"),
    accion: url ? String(data?.accion||"GENERAR_ARCHIVO") : String(data?.accion||"RESPONDER"),
    archivo_url: url,
    archivo_tipo: url ? String(data?.archivo_tipo||data?.archivoTipo||"archivo") : "",
    archivo_nombre: String(data?.archivo_nombre||data?.archivoNombre||""),
    metadata: data?.metadata && typeof data.metadata==="object" ? data.metadata : {}
  };
}

/*
 * ============================================================
 * QUE UN CORTE DE CONEXIÓN NO PIERDA LA RESPUESTA (24/09/2026)
 * ============================================================
 *
 * En el celular, el sistema operativo corta el `fetch` si la respuesta tarda
 * o si la app pasa a segundo plano, y el chat mostraba "Ahora mismo no pude
 * conectarme" en medio de la conversación. Pero el servidor sigue trabajando
 * aunque el teléfono haya cortado: la respuesta se generaba igual y se
 * perdía, y si la persona reenviaba el mensaje arriesgaba cargar dos veces
 * una venta.
 *
 * Ahora cada envío lleva su `request_id`, el servidor deja la respuesta en un
 * buzón (v196), y si la conexión se cae se la pide a `/api/eos/resultado`
 * hasta que aparece.
 *
 * Y si el mensaje nunca llegó al servidor —el corte fue mientras subía, caso
 * del 27/09/2026— se reenvía solo, con el mismo `request_id`. El servidor no
 * procesa dos veces un `request_id`, así que reenviar no duplica nada. Toda la
 * lógica está en `lib/eos/envio-confiable.ts`, con sus pruebas.
 */

function nuevoRequestId(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  // Respaldo para navegadores viejos: UUID v4 con Math.random.
  return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === "x" ? r : (r & 0x3) | 0x8).toString(16);
  });
}

const dormir = (ms: number) => new Promise<void>((resolver) => setTimeout(resolver, ms));

/**
 * En el celular, una pestaña en segundo plano no tiene red: mandar en ese
 * momento es fallar seguro. Se espera a que la persona vuelva (con tope, por
 * si el evento no llega).
 */
function esperarVisible(): Promise<void> {
  if (typeof document === "undefined" || document.visibilityState !== "hidden") {
    return Promise.resolve();
  }
  return new Promise((resolver) => {
    const listo = () => {
      document.removeEventListener("visibilitychange", alCambiar);
      clearTimeout(tope);
      resolver();
    };
    const alCambiar = () => {
      if (document.visibilityState !== "hidden") listo();
    };
    const tope = setTimeout(listo, 60_000);
    document.addEventListener("visibilitychange", alCambiar);
  });
}

async function consultarBuzon(requestId: string): Promise<ConsultaBuzon | null> {
  const r = await fetch(`/api/eos/resultado?request_id=${encodeURIComponent(requestId)}`, {
    cache: "no-store",
  });
  if (r.status === 401) return null;
  const data = (await r.json().catch(() => null)) as Partial<ConsultaBuzon> | null;
  return {
    listo: data?.listo === true,
    recibido: data?.recibido === true,
    estado_http: data?.estado_http,
    cuerpo: data?.cuerpo,
  };
}

/**
 * Mientras se espera, la fase del pedido (01/10/2026): si el servidor está
 * buscando en la web, se dice. Empieza a los 3 s (un mensaje común ya llegó) y
 * se corta al terminar. Una consulta liviana; si falla, no pasa nada.
 */
function vigilarFase(requestId: string, alCambiar?: (fase: string | null) => void): () => void {
  if (!alCambiar) return () => {};
  let activo = true;
  let ultima: string | null = null;
  const consultar = async () => {
    if (!activo) return;
    try {
      const r = await fetch(`/api/eos/resultado?request_id=${encodeURIComponent(requestId)}`, { cache: "no-store" });
      const data = (await r.json().catch(() => null)) as { fase?: unknown } | null;
      const fase = typeof data?.fase === "string" ? data.fase : null;
      if (activo && fase !== ultima) {
        ultima = fase;
        alCambiar(fase);
      }
    } catch {
      // Sin red no hay fase: el envío tiene su propia recuperación.
    }
  };
  const inicio = setTimeout(() => {
    void consultar();
    intervalo = setInterval(() => void consultar(), 2_500);
  }, 3_000);
  let intervalo: ReturnType<typeof setInterval> | null = null;
  return () => {
    activo = false;
    clearTimeout(inicio);
    if (intervalo) clearInterval(intervalo);
    alCambiar(null);
  };
}

export async function enviarMensajeAEOS(params: EnviarEOSParams): Promise<RespuestaEOS>{
  const requestId = nuevoRequestId();
  const dejarDeVigilar = vigilarFase(requestId, params.alCambiarFase);
  try {
    return await enviarYLeer(params, requestId);
  } finally {
    dejarDeVigilar();
  }
}

async function enviarYLeer(params: EnviarEOSParams, requestId: string): Promise<RespuestaEOS>{

  const llegada = await enviarHastaQueLlegue({
    enviar: async () => {
      // Cada intento (hay reenvíos) empieza de cero: lo que se mostró de uno
      // que se cortó no tiene que quedar pegado al siguiente.
      params.alEventoVivo?.({ tipo: "reiniciar" });
      const response = await enviarAlServidor(params, requestId);
      if (params.alEventoVivo && response.body && (response.headers.get("content-type") ?? "").includes("text/event-stream")) {
        return await leerEnStreaming(response.body, params.alEventoVivo);
      }
      // El cuerpo se lee acá adentro: un corte a mitad de la lectura también es
      // un corte de red, y tiene que pasar por la recuperación.
      return { estado: response.status, texto: await response.text() };
    },
    consultar: () => consultarBuzon(requestId),
    dormir,
    ahora: () => Date.now(),
    esperarVisible,
  });

  if (!llegada) {
    throw new ErrorConAviso("envio_no_llego");
  }

  if (llegada.origen === "directo") return leerRespuesta(llegada.estado, llegada.texto);

  const resultado = normalizarRespuesta(llegada.cuerpo);
  if (llegada.estado < 200 || llegada.estado >= 300) throw rechazoDe(llegada.estado, resultado);
  return resultado;
}

/**
 * Lee la respuesta en streaming hasta el evento `final`, que trae lo mismo que
 * habría traído el JSON de siempre. Si la conexión se corta antes del final
 * lanza: para `enviarHastaQueLlegue` es un corte de red como cualquier otro, y
 * la respuesta se recupera del buzón.
 */
async function leerEnStreaming(
  cuerpo: ReadableStream<Uint8Array>,
  alEvento: (evento: EventoVivo) => void,
): Promise<{ estado: number; texto: string }> {
  const lector = cuerpo.getReader();
  const decodificador = new TextDecoder();
  const leer = crearLectorDeEventos();
  let final: { estado: number; texto: string } | null = null;

  try {
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      for (const evento of leer(decodificador.decode(value, { stream: true }))) {
        if (evento.tipo === "final") final = { estado: evento.status, texto: JSON.stringify(evento.body ?? {}) };
        else alEvento(evento);
      }
    }
  } finally {
    lector.releaseLock();
  }

  if (!final) throw new Error("Se cortó la conexión antes de terminar la respuesta.");
  return final;
}

function enviarAlServidor(params: EnviarEOSParams, requestId: string): Promise<Response>{
  return fetch("/api/eos",{
    method:"POST",
    headers:{"Content-Type":"application/json"},
    body:JSON.stringify({
      request_id:requestId,
      usuario_id:params.usuarioId,
      conversacion_id:params.conversacionId,
      nombre:params.nombre,
      plan:params.plan,
      mensaje:params.mensaje,
      // Los avisos de error no son algo que EOS dijo: no van como contexto.
      historial:params.historial.filter(m=>m.estado!=="error"&&!m.texto.includes("Este es un nuevo chat")).slice(-HISTORIAL_MAXIMO),
      nuevo_chat:params.nuevoChat,
      /*
       * Los dos campos, y no uno.
       *
       * `archivos` es el nuevo y es el que el servidor lee. `archivo` con el
       * primero se sigue mandando porque el workflow de n8n arma su payload
       * campo por campo y descarta lo que no nombra: mientras esa parte no se
       * despliegue, sacar `archivo` dejaría a EOS sin ver ninguna imagen.
       *
       * Se saca cuando el nodo 01 del gateway lea `archivos`.
       */
      archivo:(params.archivos??[])[0]??null,
      archivos:params.archivos??[],
      /*
       * La cita, aparte del texto.
       *
       * El fragmento también va adentro de `mensaje` —con "> " adelante— para
       * que quede guardado en la conversación. Este campo es el que le dice al
       * modelo que ese pedazo es SUYO: pegado nada más, lo lee como algo que
       * escribió la persona y vuelve a calcularlo en vez de explicarlo.
       */
      cita:params.cita?.texto ? {texto:params.cita.texto, mensaje_id:params.cita.mensajeId||""} : null,
      // El espacio desde el que se escribe (v259). Un cliente viejo no lo
      // manda y el servidor lo trata como "este canal no tiene espacios".
      ambito:params.espacio ?? null,
      // Sin esto el servidor contesta JSON de siempre, con o sin la bandera.
      ...(params.alEventoVivo ? { stream:true } : {}),
      origen:"eos-web"
    })
  });
}

function rechazoDe(estado: number, r: RespuestaEOS): Error {
  return r.respuesta ? new ErrorDeEOS(r.respuesta, estado, r.codigo ?? "") : new ErrorConAviso("envio_fallo");
}

function leerRespuesta(estado: number, raw: string): RespuestaEOS{
  const response={ ok: estado>=200 && estado<300 };
  if(!raw.trim()) throw new ErrorConAviso("envio_fallo");

  let parsed:unknown=raw;
  let esJson=false;
  try{ parsed=JSON.parse(raw); esJson=true; }catch{}

  /*
   * Un error que NO es JSON no lo escribió EOS: es la página de error de la
   * plataforma (un corte por tiempo, un 502 del proxy). Mostrarla era mostrar
   * HTML o un código interno en medio del chat.
   */
  if(!response.ok && !esJson){
    throw new ErrorConAviso("envio_tardo");
  }

  const resultado=normalizarRespuesta(parsed);

  if(!response.ok){
    throw rechazoDe(estado, resultado);
  }

  return resultado;
}