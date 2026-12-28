/**
 * Los avisos del libro del contador llegan escritos en español. Acá se separan
 * en datos para mostrarlos en otro idioma, y se sacan los que el cierre ya
 * muestra como pendientes. Puro.
 */
export type AvisoDeCierre =
  | { tipo: "anuladas"; de: "ventas" | "compras"; cantidad: number }
  | { tipo: "otra_moneda"; de: "ventas" | "compras"; cantidad: number; monedas: string }
  | { tipo: "vacio" }
  /** Uno que no conocemos: se muestra como vino. */
  | { tipo: "otro"; texto: string };

const YA_ES_PENDIENTE = /^\d+ (compra\(s\) sin número de comprobante|gasto\(s\) del negocio sin compra cargada)/;

export function leerAvisosDeCierre(avisos: string[]): AvisoDeCierre[] {
  return avisos
    .filter((texto) => !YA_ES_PENDIENTE.test(texto))
    .map((texto): AvisoDeCierre => {
      if (texto.startsWith("No hay ventas ni compras cargadas")) return { tipo: "vacio" };
      const [, n, de, resto] = /^(\d+) (venta|compra)\(s\) (.+)$/.exec(texto) ?? [];
      const cual = de === "venta" ? "ventas" : "compras";
      if (resto?.startsWith("anulada(s)")) return { tipo: "anuladas", de: cual, cantidad: Number(n) };
      const monedas = /^en otra moneda \(([^)]+)\)/.exec(resto ?? "")?.[1];
      if (monedas) return { tipo: "otra_moneda", de: cual, cantidad: Number(n), monedas };
      return { tipo: "otro", texto };
    });
}
