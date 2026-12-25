import { cookies, headers } from "next/headers";

import type { ClienteSinTipos } from "@/lib/supabase/sin-tipos";
import { cargarTextos } from "./cargar";
import { ARCHIVOS_BASE, idiomaEfectivo, type Idioma } from "./idiomas";
import { leerFila, leerGuardadas, type PreferenciasGuardadas } from "./preferencias";
import type { Textos } from "./textos";

export const COOKIE_IDIOMA = "eos-idioma";

export type RegionalInicial = PreferenciasGuardadas & {
  idioma: Idioma;
  textos: Pick<Textos, (typeof ARCHIVOS_BASE)[number]>;
};

/** El idioma elegido en este dispositivo, para una página del servidor que se abre sin sesión. */
export async function idiomaDeLaVisita(): Promise<Idioma> {
  const [galletas, cabeceras] = await Promise.all([cookies(), headers()]);
  const { preferencias } = leerFila({ idioma: galletas.get(COOKIE_IDIOMA)?.value });
  return idiomaEfectivo(preferencias.idioma, cabeceras.get("accept-language"));
}

/**
 * Lo que hay que saber antes de mandar el HTML, para que la pantalla no salga
 * en español y después cambie.
 *
 * Manda lo guardado en la cuenta, porque vale en todos los dispositivos. La
 * cookie es solo el respaldo: sin sesión, o si la base no contesta. Nunca tira:
 * por una preferencia de idioma no se cae la app.
 */
export async function regionalInicial(cliente: ClienteSinTipos, usuarioId: string | null): Promise<RegionalInicial> {
  const [galletas, cabeceras] = await Promise.all([cookies(), headers()]);
  const deLaCookie = () => leerFila({ idioma: galletas.get(COOKIE_IDIOMA)?.value });

  const guardadas = usuarioId
    ? await leerGuardadas(cliente, usuarioId).catch((error) => {
        console.error("Preferencias regionales: se sigue con las de este dispositivo:", error);
        return deLaCookie();
      })
    : deLaCookie();

  const idioma = idiomaEfectivo(guardadas.preferencias.idioma, cabeceras.get("accept-language"));
  return { ...guardadas, idioma, textos: await cargarTextos(idioma, ARCHIVOS_BASE) };
}
