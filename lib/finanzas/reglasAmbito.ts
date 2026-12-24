import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";
import { hoyEnParaguay, horaEnParaguay } from "../fecha.ts";
import { aprendizajes, etiquetar, type Ambito, type Etiqueta, type ReglaAmbito } from "./ambito.ts";

/**
 * Leer y escribir las reglas de Personal o Negocio (v283).
 *
 * Etiquetar es una ayuda: si las reglas no se pueden leer o la migración
 * todavía no corrió, se sigue sin etiquetas en vez de frenar la carga.
 */

const COLUMNAS = "id,clase,patron,ambito,origen,veces,dias,desde,hasta";

/** Con `null` si no se pudieron leer. */
export async function leerReglasAmbito(cliente: ClienteSinTipos, usuarioId: string): Promise<ReglaAmbito[] | null> {
  const { data, error } = await cliente
    .from("eos_reglas_ambito_v283")
    .select(COLUMNAS)
    .eq("usuario_id", usuarioId)
    .order("actualizada_en", { ascending: false })
    .limit(1000);

  if (error) {
    console.error("Finanzas: no se pudieron leer las reglas de Personal o Negocio:", error);
    return null;
  }
  // Postgres devuelve las horas con segundos.
  return ((data ?? []) as ReglaAmbito[]).map((r) => ({
    ...r,
    desde: r.desde?.slice(0, 5) ?? null,
    hasta: r.hasta?.slice(0, 5) ?? null,
  }));
}

/** `false` si no había de qué aprender o no se pudo: lo que la persona guardó vale igual. */
export async function aprenderAmbito(
  supabase: ClienteSinTipos,
  movimientos: { descripcion: string; ambito: Ambito }[],
): Promise<boolean> {
  const items = aprendizajes(movimientos);
  if (items.length === 0) return false;
  const { error } = await supabase.rpc("eos_aprender_ambito_v283", { p_items: items });
  if (error) console.error("Finanzas: no se pudo aprender Personal o Negocio:", error);
  return !error;
}

/**
 * De qué lado va cada movimiento que llegó en un aviso del banco. Nadie lo está
 * mirando cuando entra, así que solo cuentan las reglas que se aplican solas.
 *
 * El negocio exige el ERP (v263): sin él, la base rechazaría el aviso entero.
 */
export async function etiquetarAviso(
  admin: ClienteSinTipos,
  usuarioId: string,
  aviso: { texto: string; recibidoEn: string },
  movimientos: { fecha: string }[],
): Promise<(Etiqueta | null)[]> {
  const nada = movimientos.map(() => null);
  try {
    const reglas = await leerReglasAmbito(admin, usuarioId);
    if (!reglas?.length) return nada;

    const recibido = new Date(aviso.recibidoEn);
    const etiquetas = movimientos.map((m) => {
      // La hora del correo es la de la compra solo si llegó el mismo día.
      const hora = hoyEnParaguay(recibido) === m.fecha ? horaEnParaguay(recibido) : null;
      const e = etiquetar({ descripcion: aviso.texto, fecha: m.fecha, hora, aviso: true }, reglas);
      return e?.automatica ? e : null;
    });
    if (!etiquetas.some((e) => e?.ambito === "negocio")) return etiquetas;

    const { data } = await admin.rpc("eos_tiene_modulo", { p_usuario_id: usuarioId, p_modulo: "erp" });
    return data === true ? etiquetas : etiquetas.map((e) => (e?.ambito === "negocio" ? null : e));
  } catch (error) {
    // Un aviso con una fecha rara o la base caída entra como siempre, en Personal.
    console.error("Finanzas: no se pudo etiquetar el aviso:", error);
    return nada;
  }
}
