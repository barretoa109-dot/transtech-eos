/** Lo que PostgREST devuelve como máximo en una consulta. */
const POR_PAGINA = 1000;

/**
 * Todas las filas de una consulta, de a páginas.
 *
 * Los avisos diarios leían `.limit(50)` sin orden: con más de 50 cuentas, las
 * que quedaban afuera eran siempre las mismas y nadie se enteraba.
 *
 * Quien llama tiene que ordenar por algo único; sin eso, una fila puede
 * repetirse o saltearse entre páginas. Si una página falla devuelve lo leído
 * hasta ahí junto con el error: avisar a una parte es mejor que a nadie.
 */
export async function leerPorPaginas<T>(
  pagina: (desde: number, hasta: number) => PromiseLike<{ data: unknown; error: unknown }>,
  porPagina = POR_PAGINA,
): Promise<{ filas: T[]; error: unknown }> {
  const filas: T[] = [];
  for (let desde = 0; ; desde += porPagina) {
    const { data, error } = await pagina(desde, desde + porPagina - 1);
    if (error) return { filas, error };
    const nuevas = (data ?? []) as T[];
    filas.push(...nuevas);
    if (nuevas.length < porPagina) return { filas, error: null };
  }
}

/**
 * La misma lectura completa, con la forma `{ data, error }` de una consulta
 * común, para usarla en lugar de ella.
 *
 * PostgREST corta en 1.000 filas sin dar error. Leyendo por fecha ascendente
 * las que faltaban eran las más nuevas: el saldo quedaba congelado en el
 * pasado. Acá, si una página falla no se devuelve nada leído: un saldo armado
 * con la mitad de los movimientos es un número equivocado, no uno incompleto.
 */
export async function leerTodas<T, E>(
  pagina: (desde: number, hasta: number) => PromiseLike<{ data: T[] | null; error: E | null }>,
): Promise<{ data: T[] | null; error: E | null }> {
  let fallo: E | null = null;
  const { filas } = await leerPorPaginas<T>(async (desde, hasta) => {
    const respuesta = await pagina(desde, hasta);
    fallo = respuesta.error;
    return respuesta;
  });
  return fallo ? { data: null, error: fallo } : { data: filas, error: null };
}
