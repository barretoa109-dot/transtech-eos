import en from "../../mensajes/en/common.json" with { type: "json" };
import es from "../../mensajes/es/common.json" with { type: "json" };
import pt from "../../mensajes/pt/common.json" with { type: "json" };
import type { Partida } from "./presupuestosMensuales.ts";

const IDIOMAS: Record<string, string>[] = [es.categorias, en.categorias, pt.categorias];

const igual = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

/**
 * La clave de `common.categorias` si el nombre de la partida es el que EOS le da
 * a su categoría, en cualquier idioma: una guardada en español se tiene que ver
 * en inglés, y al revés. `null` si lo escribió la persona.
 */
export function claveDeNombre({ clase, nombre, categoria }: Pick<Partida, "clase" | "nombre" | "categoria">): string | null {
  if (!categoria) return null;
  const clave = categoria === "otros" ? (clase === "gasto" ? "otros_gastos" : "otros_ingresos") : categoria;
  if (!Object.hasOwn(es.categorias, clave)) return null;

  // La clave también: la propuesta del negocio dice "Compras", como las anota el ERP.
  return [clave, ...IDIOMAS.map((c) => c[clave])].some((n) => igual(n, nombre)) ? clave : null;
}
