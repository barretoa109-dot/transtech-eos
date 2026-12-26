import { cookies } from "next/headers";

import { adminSinTipos } from "@/lib/supabase/sin-tipos";
import { codigoDeEnlace, COOKIE_CODIGO } from "./codigo";

/** Guarda en la cuenta el código que dejó el enlace de un vendedor. Nunca frena el ingreso. */
export async function aplicarCodigoRecordado(usuarioId: string): Promise<void> {
  try {
    const galletas = await cookies();
    const codigo = codigoDeEnlace(galletas.get(COOKIE_CODIGO)?.value);
    if (!codigo) return;
    const { error } = await adminSinTipos().rpc("eos_vincular_referido_v292", { p_cliente_id: usuarioId, p_codigo: codigo });
    if (error) throw error;
    galletas.delete(COOKIE_CODIGO);
  } catch (error) {
    console.error("Referidos: no se pudo guardar el código del enlace:", error);
  }
}
