import { entrarPorAmbito } from "./accesoPorAmbito";

export { fallo, HEADERS } from "./accesoPorAmbito";

/** Quién puede entrar a los préstamos, igual para todas sus rutas. */
export const entrarAPrestamos = (ambito: unknown, escribir: boolean) =>
  entrarPorAmbito("eos_prestamos_permiso_v287", ambito, escribir);
