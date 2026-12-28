import { diasDeAtraso, estaPendiente, saldoDe, type DocumentoCartera } from "./cartera.ts";
import { numeroParaWhatsApp } from "./cobro-whatsapp.ts";
import { nombreParaSaludar } from "./saludo.ts";

/**
 * A quién conviene recordarle una deuda, con el mensaje ya escrito.
 *
 * Uno por cliente y moneda, no uno por venta: a quien debe tres cosas se le
 * escribe una vez. EOS no manda nada; la persona lo abre en su WhatsApp, lo
 * edita si quiere y lo manda. Puro, sin I/O.
 */

/** Con cuántos días de anticipación se avisa lo que está por vencer. */
export const DIAS_ANTES = 3;
/** No insistir antes de esto. */
export const DIAS_ENTRE_RECORDATORIOS = 7;
const MAX_RENGLONES = 5;

export type Recordatorio = {
  contacto_id: string;
  nombre: string;
  moneda: string;
  total: number;
  situacion: "vencido" | "vence_hoy" | "por_vencer";
  /** Días de atraso del más viejo; negativo si todavía no venció. */
  dias: number;
  documentos: { id: string; fecha: string; vence_el: string; saldo: number }[];
  mensaje: string;
  /** Abre WhatsApp con el mensaje escrito. Null sin un celular paraguayo usable. */
  enlace: string | null;
  ultimo_recordatorio: string | null;
  /** Ya se le escribió hace poco: mejor esperar. */
  esperar: boolean;
};

const diaYMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

function redactar(
  nombre: string,
  documentos: Recordatorio["documentos"],
  total: number,
  dias: number,
  formatear: (monto: number) => string,
): string {
  const hola = nombre ? `Hola ${nombre}, ¿cómo estás?` : "Hola, ¿cómo estás?";
  if (documentos.length === 1) {
    const { vence_el } = documentos[0];
    const cuando = dias > 0 ? `venció el ${diaYMes(vence_el)}` : dias === 0 ? "vence hoy" : `vence el ${diaYMes(vence_el)}`;
    return `${hola} Te recuerdo que tenés un saldo de ${formatear(total)} que ${cuando}. Cualquier cosa me avisás. ¡Gracias!`;
  }
  const renglones = documentos.slice(0, MAX_RENGLONES).map((d) => `• ${formatear(d.saldo)}, vencimiento ${diaYMes(d.vence_el)}`);
  if (documentos.length > MAX_RENGLONES) renglones.push(`• y ${documentos.length - MAX_RENGLONES} más`);
  return `${hola} Te paso lo que tenés pendiente:\n${renglones.join("\n")}\nTotal: ${formatear(total)}. Cualquier cosa me avisás. ¡Gracias!`;
}

export function armarRecordatorios(datos: {
  hoy: string;
  documentos: DocumentoCartera[];
  /** Por contacto, el último día ("AAAA-MM-DD") que se le escribió. */
  ultimos: Map<string, string>;
  formatear: (monto: number, moneda: string) => string;
}): Recordatorio[] {
  const { hoy, documentos, ultimos, formatear } = datos;
  const grupos = new Map<string, DocumentoCartera[]>();

  for (const d of documentos) {
    const atraso = diasDeAtraso(d, hoy);
    // Sin fecha pactada no hay nada que reclamar, y sin cliente no hay a quién.
    if (!d.contacto_id || atraso === null || atraso < -DIAS_ANTES || !estaPendiente(d)) continue;
    const clave = `${d.contacto_id} ${d.moneda}`;
    grupos.set(clave, [...(grupos.get(clave) ?? []), d]);
  }

  return [...grupos.values()]
    .map((grupo): Recordatorio => {
      const orden = [...grupo].sort((a, b) => (a.vence_el as string).localeCompare(b.vence_el as string));
      const [viejo] = orden;
      const contactoId = viejo.contacto_id as string;
      const nombre = viejo.contacto_nombre?.trim() || "Cliente sin nombre";
      const dias = diasDeAtraso(viejo, hoy) as number;
      const lista = orden.map((d) => ({ id: d.id, fecha: d.fecha, vence_el: d.vence_el as string, saldo: saldoDe(d) }));
      const total = lista.reduce((t, d) => t + d.saldo, 0);
      const mensaje = redactar(nombreParaSaludar(viejo.contacto_nombre, viejo.contacto_tipo), lista, total, dias, (m) => formatear(m, viejo.moneda));
      const numero = numeroParaWhatsApp(viejo.contacto_telefono);
      const ultimo = ultimos.get(contactoId) ?? null;
      return {
        contacto_id: contactoId,
        nombre,
        moneda: viejo.moneda,
        total,
        situacion: dias > 0 ? "vencido" : dias === 0 ? "vence_hoy" : "por_vencer",
        dias,
        documentos: lista,
        mensaje,
        enlace: numero ? `https://wa.me/${numero}?text=${encodeURIComponent(mensaje)}` : null,
        ultimo_recordatorio: ultimo,
        esperar: ultimo !== null && (Date.parse(hoy) - Date.parse(ultimo)) / 86_400_000 < DIAS_ENTRE_RECORDATORIOS,
      };
    })
    .sort((a, b) => b.dias - a.dias || b.total - a.total);
}
