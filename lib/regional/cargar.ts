import type { Archivo, Idioma } from "./idiomas";
import { conRespaldo, type Textos } from "./textos";

async function archivo<A extends Archivo>(idioma: Idioma, nombre: A): Promise<Textos[A]> {
  return (await import(`../../mensajes/${idioma}/${nombre}.json`)).default;
}

/** Los archivos pedidos en ese idioma, con lo que falte en español. */
export async function cargarTextos<A extends Archivo>(idioma: Idioma, archivos: readonly A[]): Promise<Pick<Textos, A>> {
  const cargados = await Promise.all(
    archivos.map(async (nombre) => {
      const espanol = await archivo("es", nombre);
      if (idioma === "es") return [nombre, espanol] as const;
      const traduccion = await archivo(idioma, nombre).catch(() => null);
      return [nombre, conRespaldo(espanol, traduccion)] as const;
    }),
  );
  return Object.fromEntries(cargados) as Pick<Textos, A>;
}
