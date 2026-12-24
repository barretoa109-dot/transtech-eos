/**
 * Pedidos de informe y análisis: que EOS los entregue en el mismo mensaje.
 *
 * ============================================================
 * EL CASO
 * ============================================================
 *
 * El 04/12/2026 el dueño tocó «Analizá el flujo de caja del mes» y EOS
 * contestó solo esto: "Voy a revisar los cobros y pagos del negocio de este
 * mes para ver cuánto efectivo entró, cuánto salió y qué compromisos quedan
 * pendientes." Y ahí terminó. No hay un "después": EOS no tiene una segunda
 * vuelta para revisar nada. Todo lo que puede saber del negocio ya le llegó
 * en el contexto del turno, así que una promesa así es una respuesta vacía.
 * El 26/09/2026 un cliente nuevo tocó el mismo botón, recibió algo parecido y
 * no volvió a escribir.
 *
 * Dos piezas, porque una sola no alcanza:
 *
 * - `NOTA_DE_INFORME`: cuando el mensaje pide un informe o un análisis, se le
 *   agrega al contexto del turno cómo tiene que ser la respuesta. Va en el
 *   contexto y no en el prompt de sistema porque el prompt vive en dos lados
 *   (TypeScript y n8n) y esto es una indicación del turno: llega por los dos
 *   caminos sin tocar ninguno.
 * - `esPromesaSinContenido`: si igual contesta una promesa, el gateway le
 *   vuelve a preguntar una vez con `PEDIDO_DE_TERMINAR` antes de mandarla.
 */

/** Lo que se le pide al modelo cuando el mensaje es un pedido de informe. */
export const NOTA_DE_INFORME = `PEDIDO DE INFORME O ANÁLISIS
La persona pidió un informe o un análisis. Entregalo COMPLETO en "respuesta", en este mismo mensaje: no hay una segunda vuelta para revisar nada, y todo lo que hay de sus datos está en este contexto.
- Nunca contestes que vas a revisar, analizar o preparar algo: eso deja a la persona sin respuesta.
- Usá las cifras reales del contexto: lo que entró, lo que salió, el resultado, lo que falta cobrar, lo que falta pagar, los saldos de las cuentas y las ventas del mes, según lo que pidió.
- Ordenalo con títulos cortos, las cifras primero y después la lectura: qué está bien, qué preocupa y dos o tres pasos concretos.
- Si falta un dato para alguna parte, decí cuál falta y dónde se carga, y seguí con lo que sí está. No inventes números.`;

/**
 * Palabras que piden un informe o un análisis.
 *
 * "Resumen" solo no alcanza: en Paraguay "el resumen" es también el de la
 * tarjeta, y "pagué el resumen" es un pago, no un pedido de informe.
 */
const PIDE_INFORME =
  /\b(?:analiz\w*|an[aá]lisis|informe|reporte|diagn[oó]stico|balance|flujo de (?:caja|efectivo|fondos)|resumen (?:de mi|del|de este|de la) (?:negocio|mes|semana|empresa|a[nñ]o)|c[oó]mo (?:va|viene|anda|est[aá]) (?:mi|el) (?:negocio|empresa|mes))\b/i;

export function pideInforme(mensaje: string): boolean {
  return PIDE_INFORME.test(mensaje);
}

/**
 * Una respuesta que solo anuncia que va a hacer algo y no lo hace.
 *
 * El patrón es angosto a propósito: empieza con "voy a revisar / dejame
 * analizar / ahora reviso..." (con un "dale," o "perfecto," adelante como
 * mucho), es corta y no trae ninguna cifra. "Voy a buscar" no entra: esa es
 * la búsqueda web, que sí tiene segunda vuelta.
 */
const PROMESA =
  /^(?:(?:ok|okey|dale|perfecto|bien|listo|claro|bueno|genial)[,.!]?\s+)?(?:(?:ya\s+|ahora\s+|enseguida\s+)?voy a|d[eé]jame|ahora|enseguida|ya)\s+(?:revis|analiz|mir|chequ|arm|prepar|calcul|consult|junt|evalu|repas|ver\b|hacer)/i;

/**
 * Una cifra de verdad: si ya hay números, la respuesta tiene contenido.
 *
 * Un dígito suelto no alcanza: "voy a revisar los últimos 30 días" y "voy a
 * analizar diciembre de 2026" siguen siendo promesas.
 */
const CIFRA = /(?:₲|\bgs\.?|\$)\s*\d|\d{1,3}(?:\.\d{3})+|\d{5,}|\d\s*(?:%|mil\b|mill[oó]n|guaran)/i;

/** Más largo que esto ya no es un anuncio: es una respuesta que arranca así. */
const MAX_PROMESA = 500;

export function esPromesaSinContenido(respuesta: string): boolean {
  const texto = respuesta.trim();
  if (texto === "" || texto.length > MAX_PROMESA) return false;
  return PROMESA.test(texto) && !CIFRA.test(texto);
}

/** Lo que lee la persona si ni con el segundo intento salió la respuesta: la verdad, no una promesa. */
export const NO_SALIO_EL_INFORME =
  "No llegué a armarte la respuesta completa. Pedímela de nuevo y, si podés, decime qué te interesa más: lo que entró, lo que salió o lo que falta cobrar y pagar.";

/** Lo que se agrega al pedido cuando el modelo contestó una promesa. */
export const PEDIDO_DE_TERMINAR = `IMPORTANTE: tu respuesta anterior solo anunciaba que ibas a revisar o preparar algo, y no hay una segunda vuelta: lo que contestes ahora es lo que la persona va a leer. Todo lo que hay de sus datos ya está en el contexto de este mensaje. Escribí AHORA la respuesta completa en "respuesta", con las cifras reales del contexto; si falta un dato, decí cuál y seguí con el resto. No digas que vas a revisar nada.`;
