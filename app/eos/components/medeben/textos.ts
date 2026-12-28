import { diaConAnio, diaYMes } from "@/lib/eos/fecha-corta";
import type { Idioma } from "@/lib/regional/idiomas";

/** "5 de enero"; con el año si no es de este: un préstamo puede venir de hace mucho. */
export function dia(iso: string, hoy: string, idioma: Idioma): string {
  return iso.slice(0, 4) === hoy.slice(0, 4) ? diaYMes(iso, idioma) : diaConAnio(iso, idioma);
}
