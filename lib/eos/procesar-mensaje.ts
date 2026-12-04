/**
 * El motor del chat de EOS, sin nada de HTTP.
 *
 * ============================================================
 * POR QUÉ ESTO NO VIVE EN `app/api/eos/route.ts`
 * ============================================================
 *
 * Hasta el 10 de septiembre de 2026 esta lógica vivía entera adentro de la
 * ruta web. Cuando se agregó WhatsApp como segundo canal, la alternativa
 * obvia —copiarla ahí también— era exactamente el error que ya costó caro
 * una vez: la memoria del proyecto sobre el workflow de n8n dice que una
 * acción nueva se da de alta en CUATRO lugares distintos, y "la cuarta es la
 * que se olvida, y no da error visible". Un canal nuevo con su propia copia
 * de esta función hubiera sido un quinto lugar, con el mismo problema.
 *
 * Por eso esto se extrajo tal cual —no se reescribió— y ambos canales
 * (`app/api/eos/route.ts` para la web, `app/api/whatsapp/webhook/route.ts`
 * para WhatsApp) llaman a la misma función. Cualquier cambio acá afecta a
 * los dos por igual, que es la propiedad que se quería.
 *
 * ============================================================
 * QUÉ NO HACE
 * ============================================================
 *
 * No sabe nada de sesiones ni de cookies: recibe `usuarioId` ya resuelto por
 * quien llama (la sesión de Supabase en la web, el número de WhatsApp
 * vinculado en el otro canal) y usa el cliente admin para todo, con el
 * `usuario_id` explícito en cada consulta — el mismo patrón que ya usaba la
 * mayoría de este código antes de moverse.
 *
 * No arma la respuesta HTTP: devuelve `{ status, body }` y quien llama decide
 * los headers (la web manda `Cache-Control`/`Vary`; WhatsApp no).
 */

import { after } from "next/server";

import { createAdminClient } from "@/lib/supabase-admin";
import { bloqueDeDocumento } from "@/lib/eos/adjuntos";
import { dentroDeRafaga } from "@/lib/seguridad/rafaga";
import { guardarTiempos, tiemposDelTurno } from "@/lib/eos/tiempos";
import { secretoDelEntorno } from "@/lib/seguridad/limite";
import type { Documento } from "@/lib/documentos/especificacion";
import { respuestaSinDocumentos } from "@/lib/documentos/sin-modulo";
import {
  extraerDocumento,
  formatoPedido,
  guardarDocumento,
  FORMATOS as FORMATOS_DOCUMENTO,
} from "@/lib/documentos/guardar";
import { textoContexto, type ContextoNegocio } from "@/lib/eos/contexto-negocio";
import { encabezadoDeEspacio, filtroDeMemorias, type EspacioDelChat } from "@/lib/eos/espacio";
import { textoMemoria, type ObjetivoAbierto } from "@/lib/eos/memoria-contexto";
import { contextoDeSeguimientos } from "@/lib/crm/contexto-chat";
import { hoyEnParaguay } from "@/lib/fecha";
import {
  corregirAfirmacionSinAccion,
  respuestaTrasVerificar,
} from "@/lib/eos/acciones-chat";
import { leerEvidencia, verificarAcciones } from "@/lib/eos/verificacion";
import { limpiarSeleccion } from "@/lib/eos/cita";
import { HISTORIAL_MAXIMO, MAX_TEXTO_HISTORIAL, historialDeLaSesion, marcaDeAntiguedad } from "@/lib/eos/historial";
import { transcribirAudio } from "@/lib/eos/transcribir-audio";
import { POST as ingestDocument } from "@/app/api/documents/ingest/route";
import { POST as analyzeDocument } from "@/app/api/documents/[id]/analyze/route";
import { adminSinTipos } from "@/lib/supabase/sin-tipos";
import { TIMEOUT_DOCUMENTO_MS, atiendeTypeScript, conversar } from "@/lib/gateway/conversar";
import type { EventoVivo } from "@/lib/eos/stream-eventos";
import { gatewayNucleoPorModulo, promptSistemaDeCuenta } from "@/lib/gateway/prompt-modulos";
import { resumenDeRespuesta } from "@/lib/seguridad/registro";
import { costoDelMensaje, normalizarTokens, tarifasDelModelo } from "@/lib/eos/costo-mensaje";
import { MOTIVOS_CON_TIMEOUT_LARGO, clasificarTurno, elegirModelo, modeloDelTurno, pareceAccion, registroDeEnrutamiento } from "@/lib/eos/enrutamiento-modelo";
import { avisarUsoAlto, baseUrlDeLaApp } from "@/lib/monitoreo/uso-alto";
import { sumarCostoIA } from "@/lib/eos/costo-ia";
import { crearBuscador } from "@/lib/busqueda/servicio";
import { limpiarRespuestaVisible } from "@/lib/eos/respuesta-visible";
import { avisosDeLaVenta } from "@/lib/erp/guardia-margen";
import { respuestaDirectaPara } from "@/lib/eos/respuestas-directas";
import { mensajeDeCupo, planDelCupo } from "@/lib/eos/mensaje-cupo";
import { TEXTO_EN_ESPERA, ponerEnEspera, puedeEsperar } from "@/lib/eos/en-espera";
import { textoComprasRecientes } from "@/lib/eos/compras-recientes";
import { NOTA_DE_INFORME, pideInforme } from "@/lib/eos/pedido-de-informe";
import type { RespuestaGateway } from "@/lib/gateway/respuesta";
import {
  bloqueDeContexto,
  guardarLecturas,
  leerImagen,
  lecturasRecientes,
} from "@/lib/eos/imagenes-leidas";

const SYNC_EXTRACTABLE_TYPES = new Set([
  "text/plain",
  "text/csv",
  "application/json",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  // PDF con capa de texto: extraído con unpdf en /api/documents/ingest.
  // Los escaneados quedan marcados como pendientes de OCR y no rompen nada.
  "application/pdf",
]);

const N8N_EOS_URL =
  process.env.N8N_EOS_WEBHOOK_URL ||
  "https://n8n-production-6cdb.up.railway.app/webhook/eos-chat";

export const MAX_MESSAGE_LENGTH = 12_000;
/** La sesión de trabajo, no solo cinco turnos: ver `lib/eos/historial.ts`. */
const MAX_HISTORY_ITEMS = HISTORIAL_MAXIMO;
export const MAX_FILE_SIZE_BYTES = 15 * 1024 * 1024;
export const MAX_FILE_BASE64_LENGTH = 21 * 1024 * 1024;
const N8N_TIMEOUT_MS = 90_000;

const ALLOWED_FILE_TYPES = new Set([
  "application/pdf",
  "application/msword",
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
  "application/vnd.ms-excel",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
  "text/csv",
  "text/plain",
]);

type HistorialItem = {
  rol?: unknown;
  texto?: unknown;
};

type UsuarioEOS = {
  nombre: string | null;
  plan: string | null;
  estado_suscripcion: string | null;
  plan_vencimiento: string | null;
};

export type ArchivoEOS = {
  nombre: string;
  tipo: string;
  tamanio?: number;
  base64: string;
  extension?: string;
};

type RespuestaN8N = {
  respuesta: string;
  archivo_url: string;
  archivo_tipo: string;
  archivo_nombre: string;
  tipo: string;
  accion: string;
  metadata: Record<string, unknown>;
  acciones: Array<{ tipo?: unknown; datos?: unknown }>;
  /*
   * Lo que el Worker informó de este mensaje.
   *
   * n8n lo manda desde siempre (nodo `08 GW Agregar Resultados Worker`) y
   * hasta el 9 de septiembre de 2026 se descartaba acá. Sin esto la ruta no
   * tiene forma de saber si la venta entró, y terminaba deduciéndolo de si
   * había una aprobación pendiente — que dejó de existir cuando estas
   * acciones pasaron a ejecutarse solas. Ver `lib/eos/verificacion.ts`.
   */
  worker: unknown;
  /* Lo que consumió el mensaje en OpenAI. Cero si el gateway no lo mandó. */
  tokens_entrada: number;
  /* Parte de la entrada servida desde el caché de OpenAI. Ver `lib/eos/costo-mensaje.ts`. */
  tokens_entrada_cacheados: number;
  tokens_salida: number;
};

/** Lo que devuelve el motor: un código de estado HTTP y el cuerpo, sin headers. */
export type ResultadoProcesamiento = {
  status: number;
  body: Record<string, unknown>;
};

export type EntradaProcesamiento = {
  mensaje: string;
  archivos: ArchivoEOS[];
  /** Ya recortado por quien llama; puede ser cadena vacía. */
  conversacionId: string;
  historial: unknown;
  origen: string;
  nuevoChat: boolean;
  cita: unknown;
  requestId: unknown;
  /**
   * Nombre a usar si `usuarios.nombre` está vacío. La web arma esta cadena a
   * partir de su sesión (`user.user_metadata`, el email); este módulo no
   * sabe nada de sesiones, así que la recibe ya resuelta.
   */
  nombreFallback?: string;
  /** Origen absoluto usado para armar enlaces en la respuesta (ej. `/eos/autonomy`). */
  requestOrigin: string;
  /**
   * El mensaje llega desde la app nativa de iOS o Android. Ahí las respuestas
   * no invitan a comprar por fuera de la tienda (ver `lib/app-nativa/plataforma.ts`).
   * WhatsApp y la web lo dejan sin definir.
   */
  appNativa?: boolean;
  /**
   * Es el reintento de un mensaje que quedó en espera (id de su fila en
   * eos_mensajes_en_espera_v214). Si la IA sigue sin responder, no se vuelve
   * a guardar: lo maneja `reintentarEnEspera`.
   */
  reintentoDe?: string;
  /**
   * Se llama cuando EOS empieza a buscar en la web (WhatsApp manda "Estoy
   * buscando información actual…"). La web lo ve por la fase del pedido.
   */
  alBuscar?: () => void;
  /**
   * Streaming (`lib/eos/stream-eventos.ts`): avisa los pasos del trabajo y el
   * texto de la respuesta a medida que sale. Es solo una vista previa: lo que
   * devuelve esta función sigue siendo el resultado de verdad. Sin esto, no
   * pasa nada distinto a lo de siempre.
   */
  alEvento?: (evento: EventoVivo) => void;
  /**
   * Desde qué espacio escribe la persona: "personal" o "negocio" (v259).
   *
   * Decide QUÉ datos entran al prompt de este mensaje. En "Mi negocio" no
   * viajan sus cuentas, sus tarjetas, sus deudas ni sus objetivos personales;
   * en "Personal" no viajan el catálogo, las ventas ni la cartera del
   * negocio. Sin esto —WhatsApp, que no tiene espacios, o un cliente viejo—
   * sigue viajando todo junto, como hasta la v258.
   *
   * Ver `lib/eos/espacio.ts`.
   */
  espacio?: EspacioDelChat | null;
};

function buscarTexto(valor: unknown): string {
  if (!valor) return "";

  if (typeof valor === "string") return valor;

  if (Array.isArray(valor)) {
    for (const item of valor) {
      const encontrado = buscarTexto(item);
      if (encontrado) return encontrado;
    }
    return "";
  }

  if (typeof valor === "object") {
    const objeto = valor as Record<string, unknown>;

    const camposPrioritarios = [
      "respuesta",
      "text",
      "message",
      "output",
      "content",
      "data",
      "body",
      "json",
    ];

    for (const campo of camposPrioritarios) {
      const encontrado = buscarTexto(objeto[campo]);
      if (encontrado) return encontrado;
    }

    for (const valorInterno of Object.values(objeto)) {
      const encontrado = buscarTexto(valorInterno);
      if (encontrado) return encontrado;
    }
  }

  return "";
}

function limpiarRespuesta(texto: string): string {
  return texto
    .replace(/^```json/i, "")
    .replace(/^```/, "")
    .replace(/```$/, "")
    .replace(/\\n/g, "\n")
    .replace(/\\"/g, '"')
    .trim();
}

export function esUuid(valor: unknown): valor is string {
  return (
    typeof valor === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      valor,
    )
  );
}

export function textoSeguro(valor: unknown, max = 500) {
  return typeof valor === "string"
    ? valor.replace(/\s+/g, " ").trim().slice(0, max)
    : "";
}

const AVISOS_DE_FALLA = [
  "Ahora mismo no pude conectarme correctamente",
  "No pude conectarme con EOS en este momento",
  "EOS tardó más de lo esperado en responder",
  "EOS recibió tu mensaje, pero tuvo un problema procesándolo",
  "no pudo generar una respuesta clara en este momento",
  // El aviso de `lib/eos/en-espera.ts`: el mensaje se reintenta aparte.
  "ahora mismo no lo puedo procesar",
];

function esAvisoDeFalla(texto: string): boolean {
  return AVISOS_DE_FALLA.some((aviso) => texto.startsWith(aviso) || texto.includes(aviso));
}

function normalizarHistorial(valor: unknown) {
  if (!Array.isArray(valor)) {
    return [];
  }

  /*
   * La web manda sus mensajes con `creado_en`: con eso, lo de otro día no se
   * arrastra y una tarde de trabajo entra entera (`lib/eos/historial.ts`).
   * WhatsApp ya lo manda recortado; sin fechas entran los últimos 24.
   */
  const conFecha = valor.slice(-MAX_HISTORY_ITEMS).map((item) => {
    const r = (item && typeof item === "object" ? item : {}) as HistorialItem & {
      creado_en?: unknown;
      created_at?: unknown;
    };
    const fecha = typeof r.creado_en === "string" ? r.creado_en : typeof r.created_at === "string" ? r.created_at : null;
    return { item, rol: String(r.rol ?? ""), texto: typeof r.texto === "string" ? r.texto : "", created_at: fecha };
  });

  return historialDeLaSesion(conFecha)
    .map((fila): { rol: "usuario" | "eos"; texto: string } | null => {
      const { item } = fila;
      if (!item || typeof item !== "object") {
        return null;
      }

      const registro = item as HistorialItem;

      const rol =
        registro.rol === "usuario" || registro.rol === "eos"
          ? registro.rol
          : null;

      const texto =
        typeof registro.texto === "string"
          ? registro.texto.trim().slice(0, MAX_TEXTO_HISTORIAL)
          : "";

      if (!rol || !texto) {
        return null;
      }

      // Los avisos de falla que la app llegó a guardar como si fueran de EOS
      // (hasta el 24/09/2026) no son conversación: el modelo terminaba
      // hablando de la falla en vez de seguir con el tema.
      if (rol === "eos" && esAvisoDeFalla(texto)) {
        return null;
      }

      // Lo técnico que alguna vez se coló en una respuesta tampoco vuelve a
      // entrar como contexto.
      const limpio = rol === "eos" ? limpiarRespuestaVisible(texto, "").texto || texto : texto;

      // Lo que no es de esta sesión llega marcado: una pregunta de hace días
      // no es la que está pendiente (`marcaDeAntiguedad`).
      const marca = marcaDeAntiguedad(fila.created_at);
      return { rol, texto: marca ? `${marca} ${limpio}` : limpio };
    })
    .filter(
      (item): item is { rol: "usuario" | "eos"; texto: string } =>
        item !== null,
    );
}

function planEfectivo(usuario: UsuarioEOS | null): string {
  if (!usuario) return "free";

  const plan = usuario.plan?.trim().toLowerCase() || "free";

  const estado = usuario.estado_suscripcion?.trim().toLowerCase() || "active";

  if (estado !== "active" && estado !== "activo" && plan !== "free") {
    return "free";
  }

  if (
    usuario.plan_vencimiento &&
    new Date(usuario.plan_vencimiento).getTime() <= Date.now()
  ) {
    return "free";
  }

  return plan;
}

function tipoArchivoPermitido(tipo: string): boolean {
  return tipo.startsWith("image/") || tipo.startsWith("audio/") || ALLOWED_FILE_TYPES.has(tipo);
}

function obtenerExtension(nombre: string): string {
  const partes = nombre.split(".");
  return partes.length > 1 ? partes.pop()!.toLowerCase() : "";
}

export function normalizarArchivo(valor: unknown): ArchivoEOS | null {
  if (!valor || typeof valor !== "object") {
    return null;
  }

  const registro = valor as Record<string, unknown>;

  const nombre =
    typeof registro.nombre === "string"
      ? registro.nombre.trim().slice(0, 255)
      : "";

  const tipo =
    typeof registro.tipo === "string"
      ? registro.tipo.trim().toLowerCase()
      : "";

  const base64 =
    typeof registro.base64 === "string" ? registro.base64.trim() : "";

  const tamanio =
    typeof registro.tamanio === "number" && Number.isFinite(registro.tamanio)
      ? Math.max(0, Math.trunc(registro.tamanio))
      : undefined;

  if (!nombre || !tipo || !base64) {
    throw new Error("El archivo adjunto está incompleto.");
  }

  if (!tipoArchivoPermitido(tipo)) {
    throw new Error("El formato del archivo no está permitido.");
  }

  if (tamanio !== undefined && tamanio > MAX_FILE_SIZE_BYTES) {
    throw new Error(
      "El archivo supera el tamaño máximo permitido de 15 MB.",
    );
  }

  if (base64.length > MAX_FILE_BASE64_LENGTH) {
    throw new Error("El archivo supera el tamaño máximo permitido.");
  }

  return {
    nombre,
    tipo,
    tamanio,
    base64,
    extension:
      typeof registro.extension === "string"
        ? registro.extension.trim().toLowerCase().slice(0, 15)
        : obtenerExtension(nombre),
  };
}

function combinarObjetoRespuesta(valor: unknown): Record<string, unknown> {
  if (!valor || typeof valor !== "object") {
    return {};
  }

  if (Array.isArray(valor)) {
    for (const item of valor) {
      const encontrado = combinarObjetoRespuesta(item);
      if (Object.keys(encontrado).length > 0) {
        return encontrado;
      }
    }
    return {};
  }

  let data = valor as Record<string, unknown>;

  if (data.body && typeof data.body === "object" && !Array.isArray(data.body)) {
    data = { ...data, ...(data.body as Record<string, unknown>) };
  }

  if (
    data.response &&
    typeof data.response === "object" &&
    !Array.isArray(data.response)
  ) {
    const response = data.response as Record<string, unknown>;

    if (
      response.body &&
      typeof response.body === "object" &&
      !Array.isArray(response.body)
    ) {
      data = { ...data, ...(response.body as Record<string, unknown>) };
    }
  }

  if (data.data && typeof data.data === "object" && !Array.isArray(data.data)) {
    data = { ...data, ...(data.data as Record<string, unknown>) };
  }

  return data;
}

/**
 * Igual que `normalizarRespuestaN8N`, pero además saca del texto la
 * descripción del documento que EOS haya querido armar.
 *
 * Va separado de la normalización porque guardar el documento necesita el
 * usuario y la conversación, y la normalización es pura. Ver
 * `lib/documentos/guardar.ts` para las dos formas en que puede llegar.
 */
function normalizarRespuestaConDocumento(rawText: string): RespuestaN8N & {
  documento: Documento | null;
  recortes: string[];
} {
  const base = normalizarRespuestaN8N(rawText);

  let datos: Record<string, unknown> = {};
  try {
    datos = combinarObjetoRespuesta(JSON.parse(rawText));
  } catch {
    datos = {};
  }

  const extraido = extraerDocumento(base.respuesta, datos);

  if (extraido.motivo) {
    console.error("Documentos: EOS mandó un documento que no se pudo leer:", extraido.motivo);
  }

  return {
    ...base,
    // El texto sin el bloque cercado: el JSON crudo no puede quedar en la
    // burbuja del chat.
    respuesta: extraido.texto || base.respuesta,
    documento: extraido.documento,
    recortes: extraido.recortes,
  };
}

function normalizarRespuestaN8N(rawText: string): RespuestaN8N {
  let parsed: unknown = rawText;

  try {
    parsed = JSON.parse(rawText);
  } catch {
    parsed = rawText;
  }

  const data = combinarObjetoRespuesta(parsed);

  const textoOriginal =
    data.respuesta ?? data.output ?? data.text ?? data.message ?? buscarTexto(parsed);

  const texto =
    typeof textoOriginal === "string" ? textoOriginal : String(textoOriginal || "");

  const urlEncontrada = texto.match(/https?:\/\/[^\s]+/)?.[0] || "";

  const archivoUrl = String(
    data.archivo_url ?? data.archivoUrl ?? data.download_url ?? data.url ?? urlEncontrada,
  ).trim();

  const respuesta = limpiarRespuesta(
    texto.replace(/Descargar archivo:\s*https?:\/\/[^\s]+/i, "").trim() ||
      (archivoUrl ? "Tu archivo ya está listo para descargar." : "Listo."),
  );

  return {
    respuesta:
      respuesta && respuesta !== "[object Object]"
        ? respuesta
        : "Recibí tu mensaje, pero EOS no pudo generar una respuesta clara en este momento. Probá nuevamente.",
    archivo_url: archivoUrl,
    archivo_tipo: archivoUrl ? String(data.archivo_tipo ?? data.archivoTipo ?? "archivo") : "",
    archivo_nombre: String(data.archivo_nombre ?? data.archivoNombre ?? ""),
    tipo: archivoUrl ? "archivo" : String(data.tipo ?? "texto"),
    accion: archivoUrl
      ? String(data.accion ?? "GENERAR_ARCHIVO")
      : String(data.accion ?? "RESPONDER"),
    metadata:
      data.metadata && typeof data.metadata === "object" && !Array.isArray(data.metadata)
        ? (data.metadata as Record<string, unknown>)
        : {},
    acciones: Array.isArray(data.acciones)
      ? data.acciones.filter(
          (accion): accion is { tipo?: unknown; datos?: unknown } =>
            Boolean(accion) && typeof accion === "object" && !Array.isArray(accion),
        )
      : [],

    // Se pasa crudo: `leerEvidencia` es la única que sabe leerlo, y validarlo
    // en dos lugares distintos es cómo terminan diciendo cosas distintas.
    worker: data.worker,

    /* Si el gateway todavía no los manda, quedan en cero y no rompen nada. */
    tokens_entrada: Number(data.tokens_entrada ?? 0) || 0,
    tokens_entrada_cacheados: Number(data.tokens_entrada_cacheados ?? 0) || 0,
    tokens_salida: Number(data.tokens_salida ?? 0) || 0,
  };
}

async function analizarArchivoSincrono(
  archivo: ArchivoEOS,
  conversacionId: string,
): Promise<string | null> {
  try {
    const bytes = Buffer.from(archivo.base64, "base64");
    const file = new File([bytes], archivo.nombre, { type: archivo.tipo });

    const formData = new FormData();
    formData.append("archivo", file);
    if (conversacionId) formData.append("conversacion_id", conversacionId);

    const ingestRequest = new Request("http://eos.internal/api/documents/ingest", {
      method: "POST",
      body: formData,
    });

    const ingestResponse = await ingestDocument(ingestRequest);
    if (!ingestResponse.ok) return null;

    const ingestData = (await ingestResponse.json()) as {
      document?: { id?: string; extraction_status?: string };
      extraction?: { status?: string };
    };

    const documentId = ingestData.document?.id;
    const extractionStatus =
      ingestData.extraction?.status || ingestData.document?.extraction_status || "";
    if (!documentId || !["ready", "partial"].includes(extractionStatus)) {
      return null;
    }

    const analyzeRequest = new Request(
      `http://eos.internal/api/documents/${documentId}/analyze`,
      { method: "POST" },
    );

    const analyzeResponse = await analyzeDocument(analyzeRequest, {
      params: Promise.resolve({ id: documentId }),
    });
    if (!analyzeResponse.ok) return null;

    const analysis = (await analyzeResponse.json()) as {
      summary?: string;
      top_findings?: Array<{ title?: string; value_text?: string | null }>;
    };

    // Citado como datos: lo escribió un tercero. Ver `bloqueDeDocumento`.
    return bloqueDeDocumento(archivo.nombre, analysis.summary, analysis.top_findings || []);
  } catch (error) {
    console.error("No se pudo analizar el documento adjunto de forma sincrónica:", error);
    return null;
  }
}

export async function procesarMensajeEOS(
  usuarioId: string,
  entrada: EntradaProcesamiento,
): Promise<ResultadoProcesamiento> {
  const comienzo = Date.now();
  /*
   * Milisegundos desde `comienzo` al terminar cada etapa. La meta del tablero
   * (encargado-02) es una mediana de menos de 8 s, y sin partirla no se sabe a
   * qué parte apuntar: el modelo solo, medido con la batería, tarda ~3 s.
   * Se guardan en `turno` de eos_message_usage_v40 (ver `guardarTiempos`).
   */
  const tiempos: Record<string, number> = {};
  const marcar = (etapa: string) => {
    tiempos[etapa] = Date.now() - comienzo;
  };
  const controller = new AbortController();
  const timeoutHandle = setTimeout(() => controller.abort(), N8N_TIMEOUT_MS);

  let releaseReservedQuota: ((reason: string) => Promise<void>) | null = null;

  try {
    const { mensaje, archivos, cita: citaEntrada } = entrada;
    const archivo = archivos[0] ?? null;
    const conversacionId = entrada.conversacionId;
    // El espacio desde el que se escribe, o null si el canal no tiene
    // espacios. Se lee una vez: lo usan el contexto, la memoria y el
    // encabezado que le dice al modelo dónde está parado.
    const espacio = entrada.espacio ?? null;

    // El perfil no depende de la verificación de la conversación ni del
    // análisis del adjunto, así que se dispara ya y se espera recién cuando
    // hace falta: era un viaje a Supabase esperando en fila sin motivo.
    // Nunca rechaza, para que un `return` temprano no deje una promesa suelta.
    const usuarioPromise: Promise<{ data: UsuarioEOS | null; error: unknown }> = Promise.resolve(
      adminSinTipos()
        .from("usuarios")
        .select("nombre, plan, estado_suscripcion, plan_vencimiento")
        .eq("id", usuarioId)
        .maybeSingle(),
    ).then(({ data, error }: { data: UsuarioEOS | null; error: unknown }) => ({ data, error }))
      .catch((error: unknown) => ({ data: null, error }));

    /*
     * Cómo va el negocio, pedido en paralelo con el perfil.
     *
     * Va en el prompt de CADA mensaje: sin esto el asistente no sabe una sola
     * cifra del negocio de quien le escribe, y "¿cómo venimos este mes?" sólo
     * se puede contestar con generalidades.
     *
     * Es una función sola —29 ms medidos contra producción— y no ocho consultas
     * sueltas, porque esto está en el camino crítico de una conversación. Si
     * falla, se sigue sin contexto: quedarse sin contestar por no poder contar
     * las ventas sería peor que contestar sin las ventas.
     */
    const contextoPromise: Promise<ContextoNegocio | null> = (async () => {
      type Respuesta = { data: ContextoNegocio | null; error: unknown };

      /*
       * Con espacio, la función que lo entiende; sin espacio, la de siempre.
       *
       * WhatsApp no tiene espacios y sigue por la firma vieja, que devuelve
       * los dos lados juntos: sus conversaciones quedaron en 'personal' por
       * el default de la v256, que es el lado seguro de una columna nueva y
       * no una clasificación que se pueda usar para esconderle el negocio.
       */
      const pedir = (): Promise<Respuesta> =>
        espacio
          ? Promise.resolve(
              adminSinTipos().rpc("eos_contexto_del_espacio", {
                p_usuario_id: usuarioId,
                p_ambito: espacio,
              }),
            )
          : Promise.resolve(
              adminSinTipos().rpc("eos_contexto_negocio", { p_usuario_id: usuarioId }),
            );

      try {
        const { data, error } = await pedir();
        if (!error) return data;

        /*
         * La migración v259 se aplica DESPUÉS del merge (ver CLAUDE.md), así
         * que existe una ventana en la que este código ya está desplegado y
         * `eos_contexto_del_espacio` todavía no existe. En esa ventana se
         * vuelve a pedir el contexto de siempre: sale mezclado, como hasta la
         * v258, pero sale. Un chat sin una sola cifra sería mucho peor que un
         * chat que todavía no separa los espacios.
         */
        console.error("EOS: no se pudo armar el contexto del negocio:", error);

        if (!espacio) return null;

        const respaldo = await Promise.resolve(
          adminSinTipos().rpc("eos_contexto_negocio", { p_usuario_id: usuarioId }),
        );

        if (respaldo.error) {
          console.error("EOS: el contexto de respaldo tampoco salió:", respaldo.error);
          return null;
        }

        return respaldo.data as ContextoNegocio | null;
      } catch (error: unknown) {
        console.error("EOS: error inesperado armando el contexto:", error);
        return null;
      }
    })();

    /*
     * Lo que EOS ya sabía de esta persona, y nunca leía.
     *
     * `GUARDAR_MEMORIA` es la acción más ejecutada del sistema y la cabecera
     * del chat dice "Memoria contextual", pero el prompt jamás incluyó una
     * sola de esas filas: se guardaban y ahí terminaba todo. Cada conversación
     * arrancaba de cero sobre una base llena de contexto, que es exactamente
     * lo que se siente como que el asistente se olvida de todo.
     *
     * Las tres lecturas van juntas y en paralelo con el resto. Si alguna
     * falla, se sigue sin ese pedazo: no poder leer un objetivo no es motivo
     * para no contestar. `lib/eos/memoria-contexto.ts` filtra, deduplica y
     * corta —lo guardado tiene repetidos— y devuelve cadena vacía cuando no
     * hay nada que valga la pena.
     */
    const memoriaPromise: Promise<string> = (async () => {
      try {
        const admin = adminSinTipos();

        /*
         * Las memorias del espacio en el que se está parado (v259).
         *
         * `eos_memory` es texto libre —"quiero saldar los 3 millones de la
         * Amex"— y viaja entero en cada mensaje: era la otra mitad de por qué
         * una pregunta del negocio se contestaba con la tarjeta de la persona.
         * Desde la v259 cada memoria nace con el ámbito de la conversación
         * donde se guardó.
         *
         * `ambito is null` entra siempre: son las guardadas antes de la v259,
         * que no se pueden clasificar sin inventar (ver la cabecera de la
         * migración). Se siguen viendo en los dos lados, como hasta hoy.
         */
        const memoriasDeTodos = () =>
          admin
            .from("eos_memory")
            .select("titulo, contenido, importancia, estado")
            .eq("usuario_id", usuarioId)
            .eq("estado", "activo")
            .order("importancia", { ascending: false })
            .order("updated_at", { ascending: false })
            .limit(30);

        const memoriasDelEspacio = async () => {
          const filtro = filtroDeMemorias(espacio);
          if (!filtro) return memoriasDeTodos();

          const conAmbito = await memoriasDeTodos().or(filtro);
          if (!conAmbito.error) return conAmbito;

          /*
           * La columna llega con la migración v259, que se aplica DESPUÉS del
           * merge: en esa ventana la consulta falla por columna inexistente.
           * Se piden todas, como hasta la v258 — con las memorias mezcladas
           * EOS responde de más, sin ellas parece que se olvidó de todo.
           */
          console.error("EOS: memoria sin ámbito todavía:", conAmbito.error);
          return memoriasDeTodos();
        };

        /*
         * Los objetivos, en dos consultas y no en una.
         *
         * "Llegar a 30 millones" significa cosas distintas si es la
         * facturación del negocio o el ahorro de la persona. Leerlos juntos
         * los deja indistinguibles para el modelo, que después contesta
         * sobre una mezcla; `textoMemoria` los rotula cuando hay de los dos.
         *
         * Desde la v259, parado en un espacio se lee SOLO el de ese espacio:
         * rotular no alcanzaba, porque a "dame un resumen de mis objetivos"
         * el modelo contesta con todo lo que tiene adelante.
         */
        const objetivosDe = (ambito: EspacioDelChat) =>
          admin
            .from("eos_goals")
            .select("titulo, progreso, fecha_limite, proximo_paso, estado, ambito")
            .eq("usuario_id", usuarioId)
            .eq("ambito", ambito)
            .eq("estado", "activo")
            .order("prioridad", { ascending: false })
            .limit(20);

        const sinObjetivos = Promise.resolve({ data: [] as ObjetivoAbierto[] });

        const [memorias, objetivosPersonales, objetivosNegocio, tareas, aprendizajes] = await Promise.all([
          memoriasDelEspacio(),
          espacio === "negocio" ? sinObjetivos : objetivosDe("personal"),
          espacio === "personal" ? sinObjetivos : objetivosDe("negocio"),
          // Lo que tiene pendiente. "¿Qué tengo pendiente hoy?" es una de las
          // cuatro tarjetas de la pantalla de inicio, y el modelo nunca recibía
          // una sola tarea.
          admin
            .from("eos_tasks")
            .select("titulo, estado, prioridad, fecha_limite")
            .eq("usuario_id", usuarioId)
            .neq("estado", "completada")
            .order("prioridad", { ascending: false })
            .limit(20),
          admin
            .from("eos_learnings")
            .select("recomendacion, confianza, evidence_count, estado, categoria")
            .eq("usuario_id", usuarioId)
            .eq("estado", "activo")
            .order("confianza", { ascending: false })
            .limit(10),
        ]);

        return textoMemoria({
          memorias: memorias.data ?? [],
          objetivos: [...(objetivosPersonales.data ?? []), ...(objetivosNegocio.data ?? [])],
          tareas: tareas.data ?? [],
          aprendizajes: aprendizajes.data ?? [],
        });
      } catch (error) {
        console.error("EOS: no se pudo leer la memoria del usuario:", error);
        return "";
      }
    })();

    /*
     * A quién hay que retomar hoy, y con qué mensaje: es lo que hace que "sí, escribile" signifique
     * algo. Solo para quien tiene el CRM y con un plazo corto: si tarda, el chat sigue sin esto.
     * Nunca rechaza. Ver `lib/crm/contexto-chat.ts`.
     */
    const seguimientosPromise =
      espacio === "personal"
        ? // Parado en Personal, a quién retomar del CRM es del otro espacio
          // (v259): no se pide ni viaja.
          Promise.resolve("")
        : contextoDeSeguimientos(adminSinTipos(), usuarioId, { hoy: hoyEnParaguay() });

    if (conversacionId) {
      if (!esUuid(conversacionId)) {
        return {
          status: 400,
          body: { respuesta: "La conversación indicada no es válida." },
        };
      }

      const { data: conversacion, error: conversationError } = await adminSinTipos()
        .from("conversaciones")
        .select("id")
        .eq("id", conversacionId)
        .eq("usuario_id", usuarioId)
        .maybeSingle();

      if (conversationError) {
        console.error("No se pudo verificar la conversación EOS:", conversationError);
        return {
          status: 503,
          body: {
            respuesta:
              "No pudimos verificar esta conversación de forma segura. Probá nuevamente.",
          },
        };
      }

      if (!conversacion) {
        return {
          status: 403,
          body: { respuesta: "La conversación no pertenece a tu sesión actual." },
        };
      }
    }

    /*
     * Los documentos se leen TODOS, y en paralelo.
     *
     * Antes se leía el único que había. Con varios, hacerlo en serie sumaría
     * la espera de cada uno a la del mensaje: cinco planillas de dos segundos
     * son diez segundos antes de que el modelo empiece siquiera a leer.
     *
     * Las imágenes no pasan por acá: las mira el modelo directamente.
     */
    let mensajeConAnalisis = mensaje;

    /*
     * Las imágenes, leídas UNA vez y pasadas a texto (v197).
     *
     * El modelo igual ve la imagen en este mensaje. La lectura es para el
     * siguiente: se guarda atada a la conversación y vuelve como contexto, así
     * "estos" o "sumale el envío a cada prenda" tienen a qué referirse. Caso
     * real del 24/09/2026 por WhatsApp. Arranca ya, en paralelo, y se guarda en
     * `after()`: no le suma ni un segundo a la respuesta.
     */
    const imagenes = archivos.filter((a) => a.tipo.startsWith("image/"));

    // Lo que cuestan la lectura de imágenes y los audios: son llamadas al modelo
    // aparte del mensaje, y van al consumo del mes (v202). Ver `costoExtraRegistrado`.
    let costoExtraUsd = 0;
    const sumarCostoExtra = (usd: number) => {
      costoExtraUsd += usd;
    };

    const lecturasPromise = Promise.all(
      imagenes.map(async (a) => ({
        nombre: a.nombre,
        contenido: await leerImagen(a, { alCosto: sumarCostoExtra }),
      })),
    ).then((ls) =>
      ls.filter((l): l is { nombre: string; contenido: string } => Boolean(l.contenido)),
    );

    // Lo que se vio en imágenes anteriores de esta misma conversación.
    const recientesPromise = lecturasRecientes(adminSinTipos(), usuarioId, conversacionId || null);

    const extraibles = archivos.filter((a) => SYNC_EXTRACTABLE_TYPES.has(a.tipo));

    if (extraibles.length > 0) {
      const analisis = (
        await Promise.all(extraibles.map((a) => analizarArchivoSincrono(a, conversacionId)))
      ).filter((texto): texto is string => Boolean(texto));

      if (analisis.length > 0) {
        const bloque = analisis.join("\n\n");
        mensajeConAnalisis = mensaje ? `${mensaje}\n\n${bloque}` : bloque;
      }
    }

    /*
     * Los audios, transcriptos antes de que el mensaje llegue al modelo.
     *
     * El gateway no sabe leer bytes de audio —ni por WhatsApp ni por la
     * web—, así que sin esto un audio adjunto viajaba y no pasaba nada. Va
     * en paralelo con el resto por el mismo motivo que los documentos: es
     * una llamada de red, y sumarla en serie sería sumar su espera a la del
     * mensaje entero.
     */
    const audios = archivos.filter((a) => a.tipo.startsWith("audio/"));

    if (audios.length > 0) {
      const transcripciones = (
        await Promise.all(audios.map((a) => transcribirAudio(a, { alCosto: sumarCostoExtra })))
      ).filter(
        (texto): texto is string => Boolean(texto),
      );

      if (transcripciones.length > 0) {
        const bloque = transcripciones
          .map((texto, i) => (transcripciones.length > 1 ? `[Audio ${i + 1}]: ${texto}` : `[Audio]: ${texto}`))
          .join("\n\n");

        mensajeConAnalisis = mensajeConAnalisis ? `${mensajeConAnalisis}\n\n${bloque}` : bloque;
      }
    }

    /*
     * El costo de las imágenes y los audios, al consumo del mes, apenas terminan
     * de leerse (los audios ya terminaron: se esperan arriba). En `after()`, así
     * se registra aunque el mensaje falle después: la llamada al modelo ya se
     * hizo y ya se pagó.
     */
    const costoExtraRegistrado =
      imagenes.length > 0 || audios.length > 0
        ? lecturasPromise
            .catch(() => [])
            .then(() => sumarCostoIA(usuarioId, costoExtraUsd))
        : Promise.resolve();
    after(() => costoExtraRegistrado);

    const { data: usuario, error: usuarioError } = await usuarioPromise;

    if (usuarioError) {
      console.error("No se pudo cargar el perfil EOS:", usuarioError);
    }

    const nombreServidor =
      textoSeguro(usuario?.nombre, 120) ||
      textoSeguro(entrada.nombreFallback, 120) ||
      "Usuario";
    const planServidor = planEfectivo(usuario ?? null);

    /*
     * Las cifras primero y la memoria después, en un solo campo.
     *
     * El nodo 01 del workflow descarta todo campo del payload que no nombre
     * explícitamente, así que agregar `memoria` como campo propio exigiría
     * tocar n8n para que viaje. Va acá adentro, separado por su encabezado.
     * El día que el gateway corra entero en TypeScript esto se puede partir en
     * dos; hasta entonces, un campo que llega es mejor que dos que se pierden.
     */
    const contexto = await contextoPromise;
    // Solo si de verdad se leyó el negocio: un paso que no pasó sería mentirle a la persona.
    if (contexto !== null) {
      entrada.alEvento?.({
        tipo: "paso",
        texto: espacio === "personal" ? "Revisando tus datos personales" : "Revisando los datos de tu negocio",
      });
    }

    /*
     * El encabezado se escribe solo si las cifras son de verdad de un espacio.
     *
     * `eos_contexto_del_espacio` devuelve el ámbito con el que contestó. Si
     * el contexto volvió por la función vieja —la migración v259 todavía no
     * aplicada— viene mezclado, y decirle al modelo "todo lo que sigue es de
     * su negocio" sería ponerle la tarjeta personal de alguien adentro del
     * negocio con un rótulo que la vuelve creíble. En esa ventana el chat se
     * comporta como hasta la v258: mezclado, pero sin afirmarlo.
     *
     * Con el contexto en null no hay cifras que puedan mentir, y la memoria y
     * los objetivos sí salieron filtrados: el encabezado va igual.
     */
    const espacioDeclarable = contexto === null || contexto.ambito === espacio ? espacio : null;

    const contextoNegocio = [
      /*
       * Dónde está parada la persona, antes que cualquier cifra (v259).
       *
       * Va primero porque gobierna todo lo que sigue, y va acá —en el
       * contexto— y no en el prompt de sistema porque el prompt vive en dos
       * lados (TypeScript y el parche de n8n) y esto es un dato del turno, no
       * una regla del producto. Vacío cuando el canal no tiene espacios.
       */
      encabezadoDeEspacio(espacioDeclarable),
      textoContexto(contexto),
      await seguimientosPromise,
      await memoriaPromise,
      bloqueDeContexto(await recientesPromise),
      /*
       * Un pedido de informe o análisis se entrega en este mismo mensaje: sin
       * esto, EOS a veces contestaba "voy a revisar los cobros y pagos" y no
       * había nada más (caso real, 04/12/2026). Va al final, después de las
       * cifras. Ver `lib/eos/pedido-de-informe.ts`.
       */
      pideInforme(mensaje) ? NOTA_DE_INFORME : "",
    ]
      .filter((parte) => parte.trim() !== "")
      .join("\n\n");
    marcar("contexto");

    const origen = textoSeguro(entrada.origen, 50) || "eos-web";
    const nuevoChat = entrada.nuevoChat === true;
    const requestId = esUuid(entrada.requestId) ? entrada.requestId : crypto.randomUUID();

    // `after()` corre aunque el mensaje falle: la próxima vez la imagen igual
    // está leída.
    if (imagenes.length > 0) {
      after(async () => {
        await guardarLecturas(adminSinTipos(), {
          usuarioId,
          conversacionId: conversacionId || null,
          requestId,
          lecturas: await lecturasPromise,
        });
      });
    }

    /*
     * La cita, validada del lado del servidor.
     *
     * El `mensaje_id` se guarda como texto y no se comprueba contra la base: es
     * para poder rastrear a qué respuesta apuntaba, no una llave que abra nada.
     * Lo que sí se acota es el TEXTO, que es lo que entra en el prompt.
     */
    const citaCruda = (citaEntrada ?? null) as Record<string, unknown> | null;
    const citaTexto = limpiarSeleccion(
      citaCruda && typeof citaCruda === "object" && !Array.isArray(citaCruda)
        ? citaCruda.texto
        : "",
    );

    const cita = citaTexto
      ? {
          texto: citaTexto,
          mensaje_id: textoSeguro(
            (citaCruda as Record<string, unknown>).mensaje_id ??
              (citaCruda as Record<string, unknown>).mensajeId,
            120,
          ),
        }
      : null;

    const payload = {
      request_id: requestId,
      usuario_id: usuarioId,
      conversacion_id: conversacionId,
      nombre: nombreServidor,
      plan: planServidor,
      // Vacío cuando la persona todavía no cargó nada: mandar un bloque lleno
      // de ceros haría que el modelo hable de un negocio parado.
      contexto_negocio: contextoNegocio,
      mensaje: mensajeConAnalisis,
      historial: normalizarHistorial(entrada.historial),
      nuevo_chat: nuevoChat,
      /*
       * Los dos campos, y no uno.
       *
       * `archivos` es la lista completa y es lo que hay que leer. `archivo`
       * con el primero se sigue mandando porque el nodo 01 del workflow arma
       * su salida campo por campo y descarta lo que no nombra: hasta que ese
       * nodo lea `archivos`, sacar `archivo` dejaría a EOS sin ver ninguna
       * imagen. Ver `n8n/parches/2026-09-06-varias-imagenes.mjs`.
       */
      archivo,
      archivos,
      /*
       * El pedazo de una respuesta de EOS sobre el que se está preguntando.
       *
       * Viaja aparte del mensaje —que ya lo lleva adentro con "> " adelante—
       * porque las dos cosas dicen algo distinto: el texto le da el contenido
       * al modelo, y este campo le dice que ese contenido es SUYO. Sin la
       * distinción, el modelo lee la cita como algo que escribió la persona y
       * recalcula el número en vez de explicar de dónde salió.
       *
       * Se limpia acá y no se confía en el cliente: `limpiarSeleccion` acota
       * el largo, y sin ese tope el prompt lo pone cualquiera que edite el
       * pedido a mano.
       */
      cita,
      origen,
      fecha: new Date().toISOString(),
    };

    const quotaAdmin = adminSinTipos();

    // Antes del cupo del plan: un plan sin tope no frena un script. Ver `lib/seguridad/rafaga.ts`.
    const rafaga = await dentroDeRafaga(quotaAdmin, usuarioId, secretoDelEntorno());
    if (!rafaga.permitido) {
      return {
        status: 429,
        body: {
          respuesta: `Llegaron muchos mensajes seguidos. Esperá ${Math.max(1, Math.ceil(rafaga.faltanSegundos / 60))} minuto(s) y seguimos.`,
          code: "EOS_MESSAGE_BURST_LIMIT",
          reintentar_en: rafaga.faltanSegundos,
        },
      };
    }

    const { data: quotaRaw, error: quotaError } = await quotaAdmin.rpc(
      "eos_reserve_message_quota_server_v75",
      {
        p_usuario_id: usuarioId,
        p_request_id: payload.request_id,
      },
    );

    if (quotaError || !quotaRaw || typeof quotaRaw !== "object" || Array.isArray(quotaRaw)) {
      console.error("No se pudo reservar la cuota de mensajes EOS:", quotaError || quotaRaw);
      return {
        status: 503,
        body: {
          respuesta:
            "No pudimos verificar tu disponibilidad de mensajes. Probá nuevamente en unos segundos.",
          code: "EOS_MESSAGE_QUOTA_UNAVAILABLE",
        },
      };
    }

    const quota = quotaRaw as Record<string, unknown>;
    if (quota.allowed !== true) {
      const code = typeof quota.code === "string" ? quota.code : "EOS_MESSAGE_NOT_ALLOWED";
      const isLimit = code === "EOS_MESSAGE_LIMIT_REACHED";
      const isInProgress = code === "EOS_MESSAGE_REQUEST_IN_PROGRESS";
      const isConsumedReplay = code === "EOS_MESSAGE_REQUEST_ALREADY_CONSUMED";
      const isReplayConflict = isInProgress || isConsumedReplay;
      const isFree = quota.plan === "free";

      return {
        status: isReplayConflict ? 409 : isLimit ? 429 : 402,
        body: {
          respuesta: mensajeDeCupo(
            isLimit ? "limite" : isInProgress ? "en_proceso" : isConsumedReplay ? "ya_procesado" : "suscripcion",
            { planGratis: isFree, appNativa: entrada.appNativa === true },
          ),
          code,
          commercial: quota,
          ...((isLimit || !isReplayConflict) && entrada.appNativa !== true ? { upgrade_url: "/planes" } : {}),
        },
      };
    }

    // El plan con el que se atiende es el que usó el cupo: la base lo decide
    // (v228) y cuenta un tramo de conversaciones pago aunque `usuarios.plan`
    // diga free. Sin esto el prompt podía decir "free" a quien paga.
    payload.plan = planDelCupo(quota.plan, payload.plan);

    let quotaReleased = false;
    const releaseQuota = async (reason: string) => {
      if (quotaReleased) return;
      quotaReleased = true;

      const { error: releaseError } = await quotaAdmin.rpc(
        "eos_release_message_quota_server_v75",
        {
          p_usuario_id: usuarioId,
          p_request_id: payload.request_id,
          p_reason: reason.slice(0, 160),
        },
      );

      if (releaseError) {
        console.error("No se pudo liberar la reserva de mensaje EOS:", releaseError);
      }
    };

    releaseReservedQuota = releaseQuota;
    marcar("cupo");

    const n8nHeaders: Record<string, string> = { "Content-Type": "application/json" };
    if (process.env.N8N_EOS_INTERNAL_SECRET) {
      n8nHeaders["x-eos-internal-secret"] = process.env.N8N_EOS_INTERNAL_SECRET;
    }

    /*
     * Etapa 1 de `docs/salida-de-n8n.md`: la conversación pura en TypeScript.
     *
     * Toda la migración cabe acá adentro porque n8n entra por un solo `fetch`.
     * `conversar` devuelve `null` ante cualquier problema y `delegar` cuando
     * el modelo pidió acciones y la etapa 2 está apagada —el nodo que las arma
     * sigue en n8n— así que en los dos casos sigue de largo y el código de
     * abajo es exactamente el de siempre.
     *
     * La bandera es `EOS_GATEWAY_TS=1`. Sin ella, o sin `OPENAI_API_KEY`, este
     * bloque no hace nada.
     */
    let n8nResponse: Response | null = null;

    /*
     * Punto 10: qué modelo atiende este turno. Siempre va al log de abajo; con
     * el paso 4 apagado (lo normal) no cambia a quién se le pregunta. Prendido
     * (`EOS_ENRUTAR_MODELO=1` + `EOS_MODELO_SIMPLE`), un turno `simple` que
     * atiende el gateway en TypeScript va primero al modelo barato. Se
     * clasifica con el mensaje ORIGINAL de la persona, no con el que ya trae el
     * análisis de un adjunto pegado. Ver `lib/eos/enrutamiento-modelo.ts`.
     */
    const enrutamiento = clasificarTurno({
      mensaje,
      adjuntos: archivos.length,
      conCita: Boolean(payload.cita),
      historial: payload.historial,
    });

    /*
     * La etapa 1 del gateway en TypeScript es para la conversación PURA. Un
     * turno que probablemente termina en una acción o en una cuenta de plata
     * iba a terminar en n8n igual, después de una primera llamada a OpenAI
     * que se descartaba: el 24/09/2026 esa espera doble superó lo que el
     * celular deja abierta la conexión y el chat "se cayó" en medio de una
     * conversación. Con la etapa 1 sola, esos turnos van directo a n8n, como
     * antes de la bandera. Con la etapa 2 prendida entran: ya no hay doble
     * llamada. Ver `atiendeTypeScript`.
     */
    /*
     * GPT 6 Sol para la mayoría, GPT 5.5 para lo complejo (decisión del dueño,
     * 01/10/2026). Con el mensaje ORIGINAL, igual que `clasificarTurno`.
     */
    const eleccion = elegirModelo({
      mensaje,
      adjuntos: archivos.length,
      conCita: Boolean(payload.cita),
      historial: payload.historial,
    });

    const turnoDeAccion = pareceAccion({
      mensaje,
      adjuntos: archivos.length,
      conCita: Boolean(payload.cita),
      historial: payload.historial,
    });

    /*
     * Las preguntas que se contestan directo desde la base ("¿qué sabés de mi
     * negocio?", "¿quién me debe?"): números exactos y sin gastar IA. Entran
     * por el mismo lugar que la respuesta del gateway en TypeScript, así que
     * todo lo de abajo (cupo, historial, limpieza, WhatsApp) corre igual. Si
     * la lectura falla, sigue el camino de siempre. Ver
     * `lib/eos/respuestas-directas.ts`.
     */
    const directa = archivos.length === 0 && !payload.cita ? respuestaDirectaPara(mensaje) : null;
    if (directa) {
      try {
        const texto = await directa.responder(adminSinTipos(), usuarioId, hoyEnParaguay(), mensaje);
        const cuerpo: RespuestaGateway = {
          respuesta: texto,
          documento: null,
          acciones: [],
          requiere_worker: false,
          tipo: "texto",
          accion: "RESPONDER",
          archivo_url: "",
          archivo_tipo: "",
          archivo_nombre: "",
          tokens_entrada: 0,
          tokens_entrada_cacheados: 0,
          tokens_salida: 0,
          metadata: { gateway: "directa", respuesta_directa: directa.clave },
        };
        n8nResponse = Response.json(cuerpo);
      } catch (error) {
        console.error("EOS: no se pudo armar una respuesta directa; sigue al modelo:", {
          request_id: payload.request_id,
          respuesta_directa: directa.clave,
          error: error instanceof Error ? error.message : error,
        });
      }
    }

    if (n8nResponse === null && atiendeTypeScript(turnoDeAccion)) {
      let iaCaida: string | null = null;
      const claveOpenAI = process.env.OPENAI_API_KEY ?? "";

      /*
       * Solo para un documento: el detalle de compras no viaja en
       * `contexto_negocio` de cada turno a propósito (encarecería y
       * alargaría cada mensaje). Acá sí vale la consulta extra: sin esto,
       * EOS le preguntaba a la persona datos que ya estaban en Compras y
       * gastos (caso real, 31/10/2026). Si falla, sigue sin este contexto.
       */
      // Y solo fuera de Personal (v259): las compras son del negocio, y un
      // Excel pedido desde el espacio de la persona no se arma con ellas.
      if (eleccion.motivo === "documento" && espacio !== "personal") {
        const detalleCompras = await textoComprasRecientes(adminSinTipos(), usuarioId);
        if (detalleCompras) {
          payload.contexto_negocio = payload.contexto_negocio
            ? `${payload.contexto_negocio}\n\n${detalleCompras}`
            : detalleCompras;
        }
      }

      /*
       * Fase 3 del diseño multiagente (docs/arquitectura-multiagente-2026-11-06.md):
       * el prompt de sistema se recorta SOLO cuando se confirmó que la
       * cuenta no tiene el módulo `erp` — nunca por adivinar el mensaje.
       * Detrás de su propia bandera, apagada por defecto. Un error de
       * lectura manda `null`, que `promptSistemaDeCuenta` lee como "mandá
       * todo": mismo criterio que ya usa `puedeBajarDocumentos` más abajo.
       */
      let promptSistema: string | undefined;
      if (gatewayNucleoPorModulo()) {
        const { data: tieneErp, error: erpError } = await adminSinTipos().rpc("eos_tiene_modulo", {
          p_usuario_id: usuarioId,
          p_modulo: "erp",
        });
        promptSistema = promptSistemaDeCuenta(erpError ? null : (tieneErp as boolean | null));
      }

      const propio = await conversar(payload, {
        modelo: modeloDelTurno(enrutamiento),
        principal: eleccion.modelo,
        promptSistema,
        timeoutMs: MOTIVOS_CON_TIMEOUT_LARGO.has(eleccion.motivo) ? TIMEOUT_DOCUMENTO_MS : undefined,
        alFallarIA: (motivo) => {
          iaCaida = motivo;
        },
        // Búsqueda web (lib/busqueda): la consulta sale limpia de los nombres
        // privados de este contexto; límites, caché y métricas en la base.
        // `EOS_BUSQUEDA_WEB=0` la apaga sin tocar código: EOS dice que no puede buscar.
        buscar: claveOpenAI && process.env.EOS_BUSQUEDA_WEB !== "0"
          ? crearBuscador({
              admin: adminSinTipos(),
              usuarioId,
              contexto: contextoNegocio,
              nombre: nombreServidor,
              clave: claveOpenAI,
              hoy: hoyEnParaguay(),
              registrar: (tarea) => after(() => tarea.catch(() => {})),
            })
          : undefined,
        alTexto: entrada.alEvento ? (delta) => entrada.alEvento?.({ tipo: "texto", delta }) : undefined,
        alReiniciar: entrada.alEvento ? () => entrada.alEvento?.({ tipo: "reiniciar" }) : undefined,
        alEjecutarAcciones: () => entrada.alEvento?.({ tipo: "paso", texto: "Ejecutando lo que pediste" }),
        alBuscar: () => {
          entrada.alBuscar?.();
          entrada.alEvento?.({ tipo: "paso", texto: "Buscando información actual en la web" });
          // La web pregunta por la fase mientras espera (/api/eos/resultado).
          // Ya, no en after(): after() corre cuando la respuesta ya salió.
          void Promise.resolve(
            adminSinTipos()
              .from("eos_respuestas_chat_v196")
              .update({ cuerpo: { fase: "buscando_web" } })
              .eq("request_id", payload.request_id)
              .eq("usuario_id", usuarioId)
              .eq("estado_http", 102),
          ).catch(() => {});
        },
      });

      const costoBusqueda = Number(
        (propio && propio.estado !== "delegar" ? (propio.cuerpo.metadata?.busqueda as { costo_usd?: unknown } | undefined)?.costo_usd : 0) ?? 0,
      );
      if (Number.isFinite(costoBusqueda) && costoBusqueda > 0) {
        after(() => sumarCostoIA(usuarioId, costoBusqueda));
      }

      if (propio?.estado === "respondido" || propio?.estado === "completado") {
        n8nResponse = Response.json(propio.cuerpo);
      } else if (propio?.estado === "delegar") {
        console.info("Gateway TS: delega en n8n por", propio.motivo);
      }

      /*
       * OpenAI no responde (encargado-08). Va con 200 y no 202: para la web, 202 es "en proceso"
       * (lib/eos/envio-confiable.ts). n8n llama al mismo OpenAI y
       * esperarlo sumaba hasta 90 s para terminar en "probá nuevamente". El
       * mensaje queda en espera, se reintenta solo y la respuesta llega por
       * el mismo canal. Nada se ejecutó todavía: el modelo es lo primero que
       * se llama. Si no se puede guardar, sigue a n8n como siempre.
       */
      if (n8nResponse === null && iaCaida && puedeEsperar(entrada)) {
        const guardado = await ponerEnEspera(adminSinTipos(), {
          usuarioId,
          conversacionId,
          origen,
          mensaje,
          appNativa: entrada.appNativa === true,
          motivo: `ia_${iaCaida}`,
          // Para que el reintento arme el contexto del mismo espacio (v259).
          espacio,
        });
        if (guardado) {
          await releaseQuota(`ia_no_responde_${iaCaida}`);
          console.info("EOS: mensaje en espera porque la IA no responde:", {
            request_id: payload.request_id,
            motivo: iaCaida,
          });
          return {
            status: 200,
            body: { respuesta: TEXTO_EN_ESPERA, code: "EOS_EN_ESPERA" },
          };
        }
      }
    }

    if (n8nResponse === null) {
      try {
        n8nResponse = await fetch(N8N_EOS_URL, {
          method: "POST",
          headers: n8nHeaders,
          body: JSON.stringify(payload),
          signal: controller.signal,
          cache: "no-store",
        });
      } catch (n8nError) {
        await releaseQuota(
          n8nError instanceof Error && n8nError.name === "AbortError"
            ? "n8n_timeout"
            : "n8n_fetch_error",
        );
        throw n8nError;
      }
    }

    const rawText = await n8nResponse.text();
    marcar("respuesta");

    if (!n8nResponse.ok) {
      /*
       * El cuerpo NO se registra.
       *
       * Antes iban mil caracteres crudos al log de Vercel. Ese cuerpo puede
       * traer de vuelta el mensaje que escribió la persona —n8n suele
       * devolver la entrada adentro del error— y el log de Vercel queda
       * guardado, lo ve cualquiera con acceso al panel, y no se borra cuando
       * el usuario pide que lo borren.
       *
       * Lo que sirve para diagnosticar es el código y el tamaño. Si alguna vez
       * hace falta el cuerpo, se reproduce.
       */
      console.error("Error desde n8n:", resumenDeRespuesta(n8nResponse.status, rawText));
      await releaseQuota(`n8n_http_${n8nResponse.status}`);

      return {
        status: n8nResponse.status >= 400 && n8nResponse.status < 600 ? n8nResponse.status : 502,
        body: {
          respuesta:
            "EOS recibió tu mensaje, pero tuvo un problema procesándolo. Probá nuevamente en unos segundos.",
        },
      };
    }

    if (!rawText.trim()) {
      await releaseQuota("n8n_empty_response");
      return {
        status: 502,
        body: {
          respuesta:
            "Recibí tu mensaje, pero EOS no pudo generar una respuesta clara en este momento. Probá nuevamente.",
          code: "EOS_EMPTY_RESPONSE",
        },
      };
    }

    const resultado = normalizarRespuestaConDocumento(rawText);

    /*
     * Primero: que no diga que hizo algo que no hizo.
     *
     * Va ANTES del aviso de aprobación porque son dos casos distintos que se
     * excluyen. Si hubo acción, la operación existe y solo falta aprobarla —y
     * de eso avisa la línea de abajo—. Si NO hubo ninguna acción y la
     * respuesta igual afirma haber registrado algo que el usuario pidió
     * registrar, la afirmación es falsa con certeza, y eso se corrige antes de
     * que la persona siga con su día creyendo que quedó guardado.
     */
    resultado.respuesta = corregirAfirmacionSinAccion(
      resultado.respuesta,
      resultado.acciones,
      mensaje,
    );

    /*
     * ============================================================
     * QUÉ PASÓ DE VERDAD CON LO QUE PIDIÓ
     * ============================================================
     *
     * Lo que había acá antes deducía "no se guardó nada" de que no hubiera
     * una aprobación pendiente. Eso fue cierto hasta el 3 de septiembre de
     * 2026; desde entonces las acciones del negocio se ejecutan solas y una
     * venta que sale BIEN no deja ninguna aprobación. Resultado: durante seis
     * días, toda venta registrada con éxito venía con "⚠️ No llegué a dejarlo
     * listo… no se guardó nada. Cargalo desde la sección Negocio".
     *
     * Ahora se lee lo que el Worker informó —que n8n manda desde siempre y se
     * descartaba— y la base solo se consulta cuando de verdad hace falta:
     * cuando alguna acción quedó sin ninguna noticia. En el camino feliz eso
     * ahorra además un viaje a Supabase en el camino crítico.
     */
    const evidencia = leerEvidencia(resultado.worker);

    let verificaciones = verificarAcciones(resultado.acciones, evidencia, false);

    if (verificaciones.some((v) => v.estado === "sin_evidencia")) {
      // Solo cuenta lo reciente: una aprobación de la semana pasada, todavía
      // vigente, no es la de este mensaje.
      const desde = new Date(Date.now() - 3 * 60_000).toISOString();

      const { data: pendientes } = await adminSinTipos()
        .from("eos_action_approvals_v12")
        .select("id")
        .eq("usuario_id", usuarioId)
        .eq("status", "pending")
        .gt("expires_at", new Date().toISOString())
        .gte("created_at", desde)
        .limit(1);

      if ((pendientes?.length ?? 0) > 0) {
        verificaciones = verificarAcciones(resultado.acciones, evidencia, true);
      } else {
        console.error(
          "EOS: el modelo pidió una acción con efecto durable y nadie informó qué pasó con ella.",
          {
            acciones: verificaciones
              .filter((v) => v.estado === "sin_evidencia")
              .map((v) => v.accion),
            worker_informado: evidencia.informado,
          },
        );
      }
    }

    /*
     * Una vez que se sabe qué pasó con cada acción: si el texto habla en pasado
     * y la acción falló, quedó solo como nota o espera aprobación, se corrige
     * antes que nada; después va el aviso o el enlace que corresponda. Ver
     * `respuestaTrasVerificar`, que corren también los evals de `honestidad`.
     *
     * `soloMemoria`, para el piloto (docs/estrategia/piloto-comercial-plan.md,
     * "Qué instrumentar", punto 2): cada vez que un pedido operativo terminó
     * como una nota, queda marcado en el log.
     */
    const verificada = respuestaTrasVerificar({
      respuesta: resultado.respuesta,
      acciones: resultado.acciones,
      mensaje,
      verificaciones,
      origen: entrada.requestOrigin,
    });
    resultado.respuesta = verificada.respuesta;
    const soloMemoria = verificada.soloMemoria;

    /*
     * Lo último antes de que la vea la persona: nada de JSON de error, códigos
     * internos, rutas del código ni la confirmación automática de memoria en
     * cada respuesta. Ver `lib/eos/respuesta-visible.ts` (24/09/2026).
     */
    const limpieza = limpiarRespuestaVisible(resultado.respuesta);
    resultado.respuesta = limpieza.texto;
    if (limpieza.lineasTecnicas > 0) {
      console.error("EOS: la respuesta traía texto técnico y se limpió:", {
        request_id: payload.request_id,
        lineas: limpieza.lineasTecnicas,
      });
    }

    /*
     * La guardia de margen y el "se te acaba": si lo que se acaba de vender quedó
     * por debajo de lo que le cuesta, o dejó al producto sin stock o a días de
     * acabarse, se dice acá, en la misma respuesta. Solo se consulta la base
     * cuando hubo una venta, y un fallo de lectura nunca le quita a la persona
     * la confirmación de su venta. Ver `lib/erp/guardia-margen.ts` y
     * `lib/erp/stock-tras-venta.ts`.
     */
    const ventasPedidas = resultado.acciones.filter(
      (a) => String(a?.tipo ?? "").toUpperCase() === "REGISTRAR_VENTA",
    ).length;
    if (ventasPedidas > 0) {
      try {
        const aviso = await avisosDeLaVenta(adminSinTipos(), usuarioId, payload.request_id, {
          ventasEnElMensaje: ventasPedidas,
          hoy: hoyEnParaguay(),
        });
        if (aviso && !resultado.respuesta.includes(aviso)) {
          resultado.respuesta = `${resultado.respuesta}\n\n${aviso}`;
        }
      } catch (error) {
        console.error("EOS: no se pudo revisar el margen de la venta:", {
          request_id: payload.request_id,
          error: error instanceof Error ? error.message : error,
        });
      }
    }

    /*
     * ============================================================
     * CUÁNTO COSTÓ ESTE MENSAJE
     * ============================================================
     *
     * Los tokens vienen del gateway, que los saca de la respuesta de OpenAI.
     * Antes se descartaban y `uso_mensual` acumulaba ceros: EOS cobraba por mes
     * sin saber cuánto le costaba cada usuario.
     *
     * Importa más de lo que parece porque el consumo NO es proporcional a los
     * mensajes. Un "hola" ya cuesta unos 1.300 tokens de entrada —el prompt
     * lleva el contexto del negocio, el historial y las instrucciones— y un
     * mensaje con una foto adjunta cuesta un orden de magnitud más. Dos
     * clientes con el mismo plan y la misma cantidad de mensajes pueden
     * costarnos diez veces distinto.
     *
     * El precio en dólares sale de dos variables de entorno y NO de una
     * constante en el código: la tarifa cambia con cada modelo, y un número
     * clavado acá es un número que dentro de tres meses es falso y nadie
     * corrige. Si no están configuradas, el costo queda en cero y los tokens
     * igual se guardan — que es lo que después se puede convertir a plata en
     * cualquier momento.
     *
     * Desde el 23 de septiembre de 2026 los tokens que OpenAI sirvió desde su
     * caché se cobran a su tarifa real (`EOS_USD_POR_MTOK_ENTRADA_CACHEADA`).
     * Antes se cobraban a tarifa completa y el costo guardado sobreestimaba
     * ~2,3 veces. Ver `lib/eos/costo-mensaje.ts`.
     */
    const tokens = normalizarTokens(resultado);
    const tokensEntrada = tokens.entrada;
    const tokensSalida = tokens.salida;

    // Las tarifas del modelo que contestó: el barato, el principal o el de
    // siempre. Lo que atiende n8n no trae modelo y va a las de siempre.
    const costoEstimado = costoDelMensaje(tokens, tarifasDelModelo(resultado.metadata?.modelo));

    const { data: finalizeRaw, error: finalizeError } = await quotaAdmin.rpc(
      "eos_finalize_message_quota_server_v75",
      {
        p_usuario_id: usuarioId,
        p_request_id: payload.request_id,
        p_tokens_entrada: tokensEntrada,
        p_tokens_salida: tokensSalida,
        p_costo_estimado_usd: Number.isFinite(costoEstimado) ? costoEstimado : 0,
      },
    );

    const finalizeOk =
      !finalizeError &&
      finalizeRaw &&
      typeof finalizeRaw === "object" &&
      !Array.isArray(finalizeRaw) &&
      (finalizeRaw as Record<string, unknown>).ok === true;

    if (!finalizeOk) {
      console.error(
        "EOS respondió, pero no se pudo confirmar el consumo:",
        finalizeError || finalizeRaw,
      );
      await releaseQuota("quota_finalize_failed");
      return {
        status: 503,
        body: {
          respuesta:
            "EOS procesó tu mensaje, pero no pudimos confirmar tu cupo de forma segura. Probá nuevamente.",
          code: "EOS_MESSAGE_QUOTA_FINALIZE_FAILED",
        },
      };
    }

    quotaReleased = true;
    releaseReservedQuota = null;
    marcar("cierre");

    // Corre después de la respuesta: para entonces ya está marcado el "fin".
    const diagnostico = {
      soloMemoria,
      verificacion: verificaciones.map((v) => `${v.accion}:${v.estado}`),
      tokens: { entrada: tokensEntrada, cacheada: tokens.entradaCacheada, salida: tokensSalida },
    };
    after(() =>
      guardarTiempos(
        quotaAdmin,
        usuarioId,
        payload.request_id,
        tiemposDelTurno(tiempos, resultado.metadata, diagnostico),
      ),
    );

    /*
     * El aviso interno de consumo (Gs. 70.000 en el mes, ver
     * `lib/monitoreo/uso-alto.ts`), en el momento en que este mensaje hace
     * pasar a la cuenta el umbral: el cron diario llegaría con un día de
     * atraso, y entre el aviso y la pérdida hay pocos mensajes. Después de la
     * respuesta, y una sola vez por cuenta y por mes. Nunca le llega a la persona.
     */
    after(async () => {
      try {
        // Primero lo que costaron las imágenes y los audios de este mismo mensaje.
        await costoExtraRegistrado;
        await avisarUsoAlto(baseUrlDeLaApp(), usuarioId);
      } catch (avisoError) {
        console.error("Uso alto: no se pudo revisar o avisar:", avisoError);
      }
    });

    /*
     * El archivo que EOS quiso mandar.
     *
     * Se guarda DESPUÉS de confirmar el cupo y no antes: si el mensaje se cae a
     * mitad de camino, no queda un documento colgado que el usuario nunca pidió.
     * Y si el guardado falla, la respuesta sale igual sin el enlace — perder el
     * archivo es molesto, perder la respuesta entera por el archivo es peor.
     */
    let archivoDocumento: { url: string; nombre: string; tipo: string } | null = null;

    /*
     * ¿Puede bajar lo que EOS le arma?
     *
     * Bajar un documento es el módulo "Documentos a pedido": la ruta de
     * descarga lo exige. Sin él, mandar el enlace es mandar uno que falla al
     * tocarlo. Se pregunta solo si hay archivo en la respuesta, por el cliente
     * de servicio porque acá no hay sesión (también llega por WhatsApp). Ante
     * un error de lectura se deja pasar: la descarga vuelve a mirar, y perder
     * un archivo que sí estaba pago es peor que un enlace que avisa.
     */
    const hayArchivo = Boolean(resultado.documento || resultado.archivo_url);
    let puedeBajarDocumentos = true;

    if (hayArchivo) {
      const { data: tieneDocumentos, error: moduloError } = await adminSinTipos().rpc(
        "eos_tiene_modulo",
        { p_usuario_id: usuarioId, p_modulo: "documentos" },
      );

      puedeBajarDocumentos = Boolean(moduloError) || tieneDocumentos === true;
    }

    if (resultado.documento && puedeBajarDocumentos) {
      const formato = formatoPedido(payload.mensaje, resultado.metadata?.formato);

      const guardado = await guardarDocumento(createAdminClient(), {
        usuarioId,
        conversacionId: payload.conversacion_id,
        documento: resultado.documento,
        formato,
        recortes: resultado.recortes,
      });

      if (guardado) {
        archivoDocumento = {
          url: guardado.url,
          nombre: guardado.nombreArchivo,
          tipo: FORMATOS_DOCUMENTO[formato].etiqueta.toLowerCase(),
        };
      }
    }

    after(async () => {
      try {
        await fetch(
          process.env.N8N_DECISION_CAPTURE_URL ||
            "https://n8n-production-6cdb.up.railway.app/webhook/eos-decision-capture",
          {
            method: "POST",
            /*
             * El webhook es público y su URL está en este repositorio, que
             * también es público. Sin el secreto, cualquiera podía hacerle
             * gastar OpenAI y escribir decisiones en la cuenta de otro
             * (`n8n/parches/2026-09-28-decisiones-con-secreto.mjs`).
             */
            headers: {
              "Content-Type": "application/json",
              Authorization: `Bearer ${process.env.EOS_WORKER_GATE_SECRET ?? ""}`,
            },
            body: JSON.stringify({
              usuario_id: payload.usuario_id,
              request_id: payload.request_id,
              conversacion_id: payload.conversacion_id,
              mensaje: payload.mensaje,
              respuesta: resultado.respuesta,
            }),
            /*
             * Corre en `after()`, después de que la respuesta ya salió: no le
             * cuesta nada al usuario esperar más. El 2500 ms original venía de
             * cuando esto SÍ estaba en el camino crítico (ver eos-rc1-status);
             * contra un arranque frío de n8n (~3,3 s medidos en
             * docs/latencia-del-chat.md) ese margen fallaba seguido sin que
             * nadie lo notara, porque el error solo se loguea.
             */
            signal: AbortSignal.timeout(8000),
          },
        );
      } catch (captureError) {
        console.log("Registro de decisión no disponible:", captureError);
      }
    });

    /*
     * ============================================================
     * UNA LÍNEA POR MENSAJE, PARA PODER CONTESTAR "¿POR QUÉ NO LO HIZO?"
     * ============================================================
     *
     * Hasta acá, diagnosticar por qué EOS no registró algo pedía mirar el log
     * de Vercel, el de n8n y tres tablas de Supabase, y aun así el dato que
     * más falta —qué acción pidió el modelo y en qué terminó— no estaba
     * escrito en ningún lado. Reconstruir el caso de la venta del 9 de
     * septiembre llevó una auditoría entera del pipeline.
     *
     * Con esto, `request_id` alcanza para saber qué entendió, qué acciones
     * salieron y cómo terminó cada una.
     *
     * NO se registra: el mensaje, la respuesta, la cita, ni ningún nombre de
     * producto o de cliente. El log de Vercel queda guardado, lo ve cualquiera
     * con acceso al panel y no se borra cuando el usuario pide que se borren
     * sus datos. Lo que va son identificadores, tipos de acción y estados —que
     * es exactamente lo que sirve para diagnosticar y nada más.
     */
    marcar("fin");
    console.info(
      "EOS mensaje:",
      JSON.stringify({
        request_id: payload.request_id,
        usuario_id: payload.usuario_id,
        conversacion_id: payload.conversacion_id || null,
        origen: payload.origen,
        gateway:
          resultado.metadata?.gateway === "ts" || resultado.metadata?.gateway === "directa"
            ? resultado.metadata.gateway
            : "n8n",
        con_cita: Boolean(cita),
        adjuntos: archivos.length,
        acciones: resultado.acciones.map((a) => String(a?.tipo ?? "")),
        verificacion: verificaciones.map((v) => `${v.accion}:${v.estado}`),
        worker_informado: evidencia.informado,
        tokens: { entrada: tokensEntrada, entrada_cacheada: tokens.entradaCacheada, salida: tokensSalida },
        enrutamiento: registroDeEnrutamiento(enrutamiento, resultado.acciones.length),
        modelo: typeof resultado.metadata?.modelo === "string" ? resultado.metadata.modelo : null,
        // Por qué ese modelo: "principal", o el motivo por el que fue al completo.
        motivo_modelo: eleccion.motivo,
        enrutado: typeof resultado.metadata?.enrutado === "string" ? resultado.metadata.enrutado : null,
        camino_accion: turnoDeAccion,
        solo_memoria: soloMemoria,
        ms: Date.now() - comienzo,
        tiempos: tiemposDelTurno(tiempos, resultado.metadata),
      }),
    );

    // La descripción del documento no viaja al cliente: ya está guardada, y
    // puede pesar más que la respuesta entera. Por eso se nombran los campos
    // uno por uno en vez de esparcir `resultado`.
    const paraElCliente = puedeBajarDocumentos
      ? {
          respuesta: resultado.respuesta,
          archivo_url: resultado.archivo_url,
          archivo_tipo: resultado.archivo_tipo,
          archivo_nombre: resultado.archivo_nombre,
          tipo: resultado.tipo,
          accion: resultado.accion,
        }
      : {
          // Sin el módulo: la respuesta sin enlace, con lo que falta dicho.
          respuesta: respuestaSinDocumentos(resultado.respuesta),
          archivo_url: "",
          archivo_tipo: "",
          archivo_nombre: "",
          tipo: "texto",
          accion: resultado.accion,
        };

    return {
      status: 200,
      body: {
        ...paraElCliente,
        ...(archivoDocumento
          ? {
              archivo_url: archivoDocumento.url,
              archivo_nombre: archivoDocumento.nombre,
              archivo_tipo: archivoDocumento.tipo,
              tipo: "archivo",
              accion: "GENERAR_ARCHIVO",
            }
          : {}),
        metadata: {
          ...resultado.metadata,
          usuario_id: payload.usuario_id,
          request_id: payload.request_id,
          conversacion_id: payload.conversacion_id,
          origen: payload.origen,
          fecha: payload.fecha,
          archivo_recibido: Boolean(archivo),
        },
      },
    };
  } catch (error) {
    if (releaseReservedQuota) {
      try {
        await releaseReservedQuota("api_eos_exception");
      } catch (releaseError) {
        console.error("No se pudo liberar la reserva tras excepción:", releaseError);
      }
    }

    const timeout = error instanceof Error && error.name === "AbortError";

    console.error("Error proxy EOS:", error);

    return {
      status: timeout ? 504 : 500,
      body: {
        respuesta: timeout
          ? "EOS tardó más de lo esperado en responder. Probá nuevamente en unos segundos."
          : "No pude conectarme con EOS en este momento. Probá nuevamente.",
      },
    };
  } finally {
    clearTimeout(timeoutHandle);
  }
}
