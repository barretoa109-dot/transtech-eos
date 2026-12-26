/**
 * Las advertencias de `conciliarComprobante` llegan escritas en español. Acá
 * está cuál es cada una, para mostrarlas en otro idioma. Una que no figure se
 * muestra como vino: una advertencia nunca se esconde. Puro.
 */
const ADVERTENCIAS = {
  "El comprobante dice que la operación fue rechazada.": "rechazada",
  "La operación figura pendiente: fijate que haya entrado antes de registrarla.": "pendiente",
  "La imagen parece editada. Confirmá en tu banco antes de registrarla.": "editada",
  "No se ve el número de operación: no podemos saber si ya lo cargaste.": "sin_numero",
  "La fecha del comprobante es futura.": "futura",
  "No se ve el monto.": "sin_monto",
} as const;

export type ClaveDeAdvertencia = (typeof ADVERTENCIAS)[keyof typeof ADVERTENCIAS];

export function claveDeAdvertencia(texto: string): ClaveDeAdvertencia | null {
  return Object.hasOwn(ADVERTENCIAS, texto) ? ADVERTENCIAS[texto as keyof typeof ADVERTENCIAS] : null;
}
