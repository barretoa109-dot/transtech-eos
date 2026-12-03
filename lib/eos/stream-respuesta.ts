/**
 * Streaming de la respuesta de EOS: las piezas puras.
 *
 * ============================================================
 * POR QUÉ HACE FALTA UN EXTRACTOR
 * ============================================================
 *
 * El modelo no contesta texto: contesta UN objeto JSON,
 * `{"respuesta": "...", "acciones": [...]}` (ver `PROMPT_SISTEMA`). Si se
 * mostrara tal cual llega, la persona vería llaves y comillas. Este extractor
 * recibe los pedazos del JSON a medida que el modelo los escribe y devuelve
 * SOLO lo nuevo del valor de `"respuesta"`, ya sin escapes.
 *
 * No intenta parsear el JSON entero (todavía está incompleto): es una máquina
 * de estados mínima que sabe encontrar `"respuesta": "` y leer una cadena JSON
 * carácter por carácter. Lo que muestra es una VISTA PREVIA: el cuerpo final
 * lo sigue armando `prepararRespuesta` y reemplaza a lo que se fue mostrando.
 * Por eso, ante cualquier cosa rara (el modelo contesta texto suelto, mete un
 * bloque de código, rompe el JSON) la salida correcta es no mostrar nada y
 * esperar el final, nunca inventar.
 */

const ESCAPES: Record<string, string> = {
  n: "\n",
  t: "\t",
  r: "\r",
  b: "\b",
  f: "\f",
  '"': '"',
  "\\": "\\",
  "/": "/",
};

/** Dónde empieza el valor de `respuesta`: la clave, los dos puntos y la comilla de apertura. */
const APERTURA = /"respuesta"\s*:\s*"/;

/** Cuánto texto se guarda mientras todavía no apareció la clave. Más que esto, no es el formato esperado. */
const MAX_ANTES_DE_LA_CLAVE = 2_000;

export type ExtractorDeRespuesta = {
  /** Recibe el siguiente pedazo del JSON; devuelve el texto NUEVO de `respuesta` (puede ser ""). */
  alimentar(pedazo: string): string;
  /** `true` cuando ya se leyó la comilla de cierre del valor. */
  readonly terminado: boolean;
};

export function crearExtractorDeRespuesta(): ExtractorDeRespuesta {
  let buscando = true;
  let antes = "";
  let terminado = false;
  /** Después de una barra invertida, esperando el carácter escapado. */
  let escapando = false;
  /** Dentro de un `\uXXXX`: los dígitos hexadecimales juntados hasta ahora. */
  let unicode: string | null = null;

  const leerCadena = (texto: string): string => {
    let salida = "";
    for (const c of texto) {
      if (terminado) break;

      if (unicode !== null) {
        unicode += c;
        if (unicode.length === 4) {
          const codigo = Number.parseInt(unicode, 16);
          // Un `\u` mal formado se descarta: es una vista previa, no un parser.
          if (Number.isFinite(codigo)) salida += String.fromCharCode(codigo);
          unicode = null;
        }
        continue;
      }

      if (escapando) {
        escapando = false;
        if (c === "u") {
          unicode = "";
        } else if (c in ESCAPES) {
          salida += ESCAPES[c];
        }
        // Un escape desconocido se ignora: JSON válido no los tiene.
        continue;
      }

      if (c === "\\") {
        escapando = true;
      } else if (c === '"') {
        terminado = true;
      } else {
        salida += c;
      }
    }
    return salida;
  };

  return {
    alimentar(pedazo: string): string {
      if (terminado || !pedazo) return "";

      if (!buscando) return leerCadena(pedazo);

      antes += pedazo;
      const hallado = APERTURA.exec(antes);

      if (!hallado) {
        // Sin la clave y ya demasiado largo: no es el formato esperado. Se
        // deja de acumular (y de mostrar nada); el final lo resuelve.
        if (antes.length > MAX_ANTES_DE_LA_CLAVE) {
          antes = "";
          terminado = true;
        }
        return "";
      }

      buscando = false;
      const resto = antes.slice(hallado.index + hallado[0].length);
      antes = "";
      return leerCadena(resto);
    },
    get terminado() {
      return terminado;
    },
  };
}

// ---------------------------------------------------------------------------
// El stream de OpenAI (Responses API, `stream: true`)
// ---------------------------------------------------------------------------

/**
 * Lee el cuerpo SSE de la Responses API y avisa del texto a medida que llega.
 *
 * Devuelve el objeto `response` completo (el mismo que devuelve la llamada sin
 * streaming, así `prepararRespuesta` no se entera de la diferencia) o `null`
 * si el stream terminó mal: un evento de error, `response.failed`, o el corte
 * antes de `response.completed`. Nunca lanza por contenido raro; un corte de
 * red de verdad sí propaga el error de `reader.read()` a quien llama.
 *
 * `alTexto` recibe solo lo NUEVO de `"respuesta"` (ver el extractor).
 */
export async function leerStreamDeOpenAI(
  cuerpo: ReadableStream<Uint8Array>,
  alTexto: (delta: string) => void,
): Promise<{ ok: true; ai: unknown } | { ok: false; status?: number }> {
  const lector = cuerpo.getReader();
  const decodificador = new TextDecoder();
  const extractor = crearExtractorDeRespuesta();
  let pendiente = "";
  let final: unknown = null;
  let fallo = false;

  const procesarLinea = (linea: string) => {
    if (!linea.startsWith("data:")) return;
    const dato = linea.slice(5).trim();
    if (!dato || dato === "[DONE]") return;

    let evento: { type?: unknown; delta?: unknown; response?: unknown };
    try {
      evento = JSON.parse(dato);
    } catch {
      return;
    }

    switch (evento.type) {
      case "response.output_text.delta":
        if (typeof evento.delta === "string") {
          const nuevo = extractor.alimentar(evento.delta);
          if (nuevo) alTexto(nuevo);
        }
        break;
      case "response.completed":
      case "response.incomplete":
        if (evento.response && typeof evento.response === "object") final = evento.response;
        break;
      case "response.failed":
      case "error":
        fallo = true;
        break;
    }
  };

  try {
    for (;;) {
      const { done, value } = await lector.read();
      if (done) break;
      pendiente += decodificador.decode(value, { stream: true });
      const lineas = pendiente.split("\n");
      pendiente = lineas.pop() ?? "";
      for (const linea of lineas) procesarLinea(linea.replace(/\r$/, ""));
    }
    pendiente += decodificador.decode();
    if (pendiente) procesarLinea(pendiente.replace(/\r$/, ""));
  } finally {
    lector.releaseLock();
  }

  if (fallo || final === null) return { ok: false };
  return { ok: true, ai: final };
}
