import { adminSinTipos } from "@/lib/supabase/sin-tipos";

/** Lo que devuelve `eos_comisiones_vendedores_v294`. Las reglas viven en la base. */
export type Comision = {
  vendedor_id: string;
  porcentaje: number;
  meta: number;
  clientes_al_dia: number;
  /** Los últimos 12 con movimiento, el más nuevo primero. */
  meses: { mes: string; comision: Record<string, number>; pagos: number; sin_neto: number }[];
};

/**
 * Null si no se pudo leer: el código llega a producción antes que la migración,
 * y sin la comisión la pantalla tiene que andar igual.
 */
export async function leerComisiones(vendedorId?: string): Promise<Comision[] | null> {
  const { data, error } = await adminSinTipos().rpc("eos_comisiones_vendedores_v294", { p_vendedor_id: vendedorId ?? null });
  if (error) {
    console.error("Vendedores: no se pudo leer la comisión:", error);
    return null;
  }
  return (data ?? []) as Comision[];
}
