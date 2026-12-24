import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";

/**
 * Que un mismo comprobante no se cobre dos veces (v284).
 *
 * El número se reserva ANTES de registrar el cobro: con dos toques seguidos,
 * la clave única deja pasar uno solo.
 */

/** "Op. N° 00123-A" y "00123A" son el mismo comprobante. Null si no sirve para identificar. */
export function normalizarNumero(crudo: unknown): string | null {
  if (typeof crudo !== "string") return null;
  const limpio = crudo
    .replace(/^\s*(op(eraci[oó]n)?|nro|n[°º]|comprobante|transacci[oó]n|ref(erencia)?)[\s.:°º#-]*/i, "")
    .replace(/^\s*(nro|n[°º])[\s.:°º#-]*/i, "")
    .replace(/[^a-z0-9]/gi, "")
    .toUpperCase();
  return limpio.length >= 4 && limpio.length <= 60 ? limpio : null;
}

const TABLA = "eos_erp_comprobantes_v284";
/** Una reserva sin cobro más vieja que esto quedó de un pedido que se cortó. */
const RESERVA_VENCIDA_MS = 10 * 60_000;

type Clave = { empresaId: string; usuarioId: string; numero: string; ventaId: string };

/** En qué ventas ya se usó. */
export async function ventasDelComprobante(admin: ClienteSinTipos, empresaId: string, numero: string): Promise<string[]> {
  const { data, error } = await admin
    .from(TABLA)
    .select("venta_id")
    .eq("empresa_id", empresaId)
    .eq("numero", numero)
    .not("cobranza_id", "is", null);
  if (error) throw error;
  return ((data ?? []) as { venta_id: string }[]).map((f) => f.venta_id);
}

/** El id de la reserva, o `null` si ese comprobante ya se cobró contra esa venta. */
export async function reservarComprobante(admin: ClienteSinTipos, c: Clave, ahora = Date.now()): Promise<string | null> {
  const { error: limpiezaError } = await admin
    .from(TABLA)
    .delete()
    .eq("empresa_id", c.empresaId)
    .eq("numero", c.numero)
    .eq("venta_id", c.ventaId)
    .is("cobranza_id", null)
    .lt("creado_en", new Date(ahora - RESERVA_VENCIDA_MS).toISOString());
  if (limpiezaError) throw limpiezaError;

  const { data, error } = await admin
    .from(TABLA)
    .insert({ empresa_id: c.empresaId, usuario_id: c.usuarioId, numero: c.numero, venta_id: c.ventaId })
    .select("id")
    .single();
  if (error?.code === "23505") return null;
  if (error) throw error;
  return data.id as string;
}

export async function soltarComprobante(admin: ClienteSinTipos, reserva: string): Promise<void> {
  const { error } = await admin.from(TABLA).delete().eq("id", reserva).is("cobranza_id", null);
  if (error) console.error("Cobros: no se pudo soltar el comprobante:", error);
}

export async function atarComprobante(admin: ClienteSinTipos, reserva: string, cobranzaId: string): Promise<void> {
  const { error } = await admin.from(TABLA).update({ cobranza_id: cobranzaId }).eq("id", reserva);
  if (error) console.error("Cobros: el cobro quedó sin su comprobante atado:", error);
}
