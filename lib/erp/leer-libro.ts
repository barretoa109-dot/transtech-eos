import { leerPorPaginas } from "../avisos-paginas.ts";
import { empresaDe, filtroDeEmpresa } from "../empresa/acceso.ts";
import { esFechaISOValida } from "../fecha.ts";
import type { ClienteSinTipos } from "../supabase/sin-tipos.ts";
import { armarLibro, type DocumentoLeido, type Libro, type MovimientoLeido, type OtroLeido } from "./libro-contador.ts";

/** El libro del contador leído de la base. Lo usan el Excel y el cierre: los dos dicen lo mismo. */

const MAX_DIAS = 370;

export type Periodo = { desde: string; hasta: string };

function mesPasado(hoy: string): Periodo {
  const [a, m] = hoy.split("-").map(Number);
  const inicio = new Date(Date.UTC(a, m - 2, 1));
  const fin = new Date(Date.UTC(a, m - 1, 0));
  return { desde: inicio.toISOString().slice(0, 10), hasta: fin.toISOString().slice(0, 10) };
}

/** `?desde=&hasta=`; sin fechas, el mes pasado. `null` si el período no sirve. */
export function leerPeriodo(params: URLSearchParams, hoy: string): Periodo | null {
  const defecto = mesPasado(hoy);
  const [d, h] = [params.get("desde"), params.get("hasta")];
  const desde = esFechaISOValida(d) ? d : defecto.desde;
  const hasta = esFechaISOValida(h) ? h : defecto.hasta;
  const dias = (Date.parse(hasta) - Date.parse(desde)) / 86_400_000;
  return dias < 0 || dias > MAX_DIAS ? null : { desde, hasta };
}

/**
 * Lee con la sesión de la persona (RLS). `admin` solo resuelve cuál es su empresa.
 *
 * Por páginas: la base corta en 1000 filas aunque se le pidan 5000, y un libro
 * con el IVA de una parte de las ventas no se nota hasta que se declara.
 * Lanza si algo no se pudo leer: un libro a medias es peor que ninguno.
 */
export async function leerLibro(
  sesion: ClienteSinTipos,
  admin: ClienteSinTipos,
  usuarioId: string,
  { desde, hasta }: Periodo,
): Promise<Libro> {
  const filtro = filtroDeEmpresa(usuarioId, await empresaDe(admin, usuarioId));

  async function todo<T>(armar: () => ClienteSinTipos): Promise<T[]> {
    const { filas, error } = await leerPorPaginas<T>((d, h) =>
      armar().gte("fecha", desde).lte("fecha", hasta).order("id").range(d, h),
    );
    if (error) throw error;
    return filas;
  }

  const [ventas, compras, movimientos, otros] = await Promise.all([
    todo<DocumentoLeido>(() =>
      sesion
        .from("eos_erp_ventas")
        .select("id,fecha,moneda,condicion,estado,total,contacto:eos_crm_contactos(nombre,ruc,ruc_dv),items:eos_erp_venta_items(iva,total)")
        .or(filtro),
    ),
    todo<DocumentoLeido>(() =>
      sesion
        .from("eos_erp_compras")
        .select(
          "id,fecha,moneda,condicion,estado,total,numero_comprobante,contacto:eos_crm_contactos(nombre,ruc,ruc_dv),items:eos_erp_compra_items(iva,total)",
        )
        .or(filtro),
    ),
    /*
     * Los cobros y pagos de ventas y compras a crédito: pueden ser de un
     * documento de ANTES del período, así que se traen todos los del período
     * y el nombre del contacto sale del documento cuando está en el libro.
     */
    todo<MovimientoLeido>(() =>
      sesion.from("eos_erp_cuenta_movimientos_v107").select("fecha,monto,moneda,venta_id,compra_id,nota").or(filtro),
    ),
    // Los gastos del negocio que se cargaron sueltos (un ticket, un aviso del banco).
    todo<OtroLeido>(() =>
      sesion
        .from("eos_movimientos_financieros")
        .select("id,fecha,tipo,monto,moneda,descripcion,categoria")
        .eq("usuario_id", usuarioId)
        .eq("ambito", "negocio")
        .neq("origen", "erp"),
    ),
  ]);

  return armarLibro({ desde, hasta, ventas, compras, movimientos, otros });
}
