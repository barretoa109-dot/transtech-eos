/** Un monto entero, como lo escribe la app: 1.445.000. Fijo en el código para que el servidor y el teléfono digan lo mismo. */
export function conPuntos(n: number): string {
  return String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
}

export function sinMovimiento(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}
