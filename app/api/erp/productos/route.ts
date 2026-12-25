import { NextResponse } from "next/server";

import { createClient } from "@/lib/supabase/server";
import { exigirModulo, exigirModuloParaEscribir } from "@/lib/modulos/acceso";
import { filtroDeEmpresa, miEmpresa } from "@/lib/empresa/acceso";
import { ivaIncluido, tasaValida } from "@/lib/erp/impuestos";
import { monedaConocida } from "@/lib/finanzas/monedas";
import { numeroProducto, numeroProductoOpcional } from "@/lib/erp/entrada-producto";
import { BUCKET_FOTOS_PRODUCTO, SEGUNDOS_ENLACE_FOTO_PRODUCTO, categoriaLimpia } from "@/lib/erp/fotos-producto";
import { limpiarVariantes, nombresDeVariantes } from "@/lib/erp/variantes";
import { createAdminClient } from "@/lib/supabase-admin";

export const dynamic = "force-dynamic";

/**
 * Los productos y servicios que vende el usuario.
 *
 * `precio_venta` es SIEMPRE el precio final, con IVA adentro, porque es como se
 * dicen los precios en Paraguay. La respuesta incluye el impuesto ya calculado
 * para que ninguna pantalla lo derive por su cuenta: dos derivaciones del mismo
 * número terminan siempre en dos números.
 */

const COLUMNAS =
  "id,codigo,nombre,descripcion,unidad,precio_venta,precio_mayorista,costo,moneda,iva," +
  "controla_stock,stock_actual,stock_minimo,activo,creado_en,categoria,marca,foto_ruta";

const MAX_FILAS = 500;

export async function GET(request: Request) {
  const puerta = await exigirModulo("erp");
  if (puerta.respuesta) return puerta.respuesta;

  const supabase = await createClient();
  const busqueda = (new URL(request.url).searchParams.get("busca") ?? "").trim().slice(0, 80);

  // Las dos fronteras mientras dure la transición de la v109/v110: solo
  // empresa haría desaparecer sin aviso una fila con la columna en null.
  const empresaId = await miEmpresa(supabase);

  let consulta = supabase
    .from("eos_erp_productos")
    .select(COLUMNAS)
    .or(filtroDeEmpresa(puerta.usuarioId, empresaId))
    .eq("activo", true)
    .order("nombre", { ascending: true })
    .limit(MAX_FILAS);

  if (busqueda) consulta = consulta.ilike("nombre", `%${busqueda}%`);

  const { data, error } = await consulta;

  if (error) {
    console.error("ERP: no se pudieron leer los productos:", error);
    return NextResponse.json({ error: "No disponible." }, { status: 503, headers: noStore() });
  }

  const productos = ((data ?? []) as unknown as Record<string, unknown>[]).map((p) => {
    const precio = Number(p.precio_venta ?? 0);
    const iva = tasaValida(p.iva);

    return {
      ...p,
      precio_venta: precio,
      iva,
      /** El impuesto contenido en el precio, para no derivarlo en pantalla. */
      iva_monto: ivaIncluido(precio, iva, String(p.moneda ?? "PYG")),
      stock_actual: Number(p.stock_actual ?? 0),
      stock_minimo: Number(p.stock_minimo ?? 0),
      /** Que la lista pueda gritar antes de que se acabe. */
      bajo_minimo:
        p.controla_stock === true && Number(p.stock_actual ?? 0) <= Number(p.stock_minimo ?? 0),
    };
  });

  return NextResponse.json({ productos: await conFotos(productos) }, { headers: noStore() });
}

export async function POST(request: Request) {
  const puerta = await exigirModuloParaEscribir("erp");
  if (puerta.respuesta) return puerta.respuesta;

  let cuerpo: Record<string, unknown>;
  try {
    cuerpo = (await request.json()) as Record<string, unknown>;
  } catch {
    return NextResponse.json({ error: "Cuerpo inválido." }, { status: 400, headers: noStore() });
  }

  const nombre = String(cuerpo.nombre ?? "").trim().slice(0, 200);
  if (!nombre) {
    return NextResponse.json(
      { error: "El producto necesita un nombre." },
      { status: 400, headers: noStore() },
    );
  }

  const precioResultado = numeroProducto(cuerpo.precio_venta ?? 0);
  if (!precioResultado.ok) {
    return NextResponse.json(
      { error: "El precio tiene que ser un número mayor o igual a cero.", campo: "precio_venta" },
      { status: 400, headers: noStore() },
    );
  }

  const costoResultado = numeroProductoOpcional(cuerpo.costo);
  if (!costoResultado.ok) {
    return NextResponse.json(
      { error: "El costo tiene que ser un número mayor o igual a cero.", campo: "costo" },
      { status: 400, headers: noStore() },
    );
  }

  const mayoristaResultado = numeroProductoOpcional(cuerpo.precio_mayorista);
  if (!mayoristaResultado.ok) {
    return NextResponse.json(
      { error: "El precio mayorista tiene que ser un número mayor o igual a cero.", campo: "precio_mayorista" },
      { status: 400, headers: noStore() },
    );
  }

  const controlaStock = cuerpo.controla_stock === true;
  const stockResultado = controlaStock ? numeroProducto(cuerpo.stock_actual ?? 0) : { ok: true as const, valor: 0 };
  const minimoResultado = controlaStock ? numeroProducto(cuerpo.stock_minimo ?? 0) : { ok: true as const, valor: 0 };
  if (!stockResultado.ok || !minimoResultado.ok) {
    return NextResponse.json(
      {
        error: "El stock y el mínimo tienen que ser números mayores o iguales a cero.",
        campo: !stockResultado.ok ? "stock_actual" : "stock_minimo",
      },
      { status: 400, headers: noStore() },
    );
  }

  // Una fila por variante, ya nombrada como el resolver del chat las espera.
  // Ver lib/erp/variantes.ts.
  const variantes = limpiarVariantes(cuerpo.variantes);

  const filaBase = {
    usuario_id: puerta.usuarioId,
    descripcion: String(cuerpo.descripcion ?? "").trim().slice(0, 2000) || null,
    categoria: categoriaLimpia(cuerpo.categoria),
    marca: categoriaLimpia(cuerpo.marca),
    unidad: String(cuerpo.unidad ?? "unidad").trim().slice(0, 20) || "unidad",
    precio_venta: precioResultado.valor,
    precio_mayorista: mayoristaResultado.valor,
    costo: costoResultado.valor,
    moneda: monedaConocida(cuerpo.moneda),
    iva: tasaValida(cuerpo.iva),
    controla_stock: controlaStock,
    // Sin control de stock, el saldo no significa nada: se guarda en cero para
    // que no quede un número viejo confundiendo si algún día se activa.
    stock_actual: stockResultado.valor,
    stock_minimo: minimoResultado.valor,
  };

  // El código es único por usuario: con más de una fila no se puede repetir
  // en todas, así que con variantes no se manda -- cada una se codifica
  // aparte, editándola, si hace falta.
  const filas =
    variantes.length > 0
      ? nombresDeVariantes(nombre, cuerpo.variantes).map((n) => ({ ...filaBase, codigo: null, nombre: n }))
      : [{ ...filaBase, codigo: String(cuerpo.codigo ?? "").trim().slice(0, 60) || null, nombre }];

  const supabase = await createClient();

  const { data, error } = await supabase.from("eos_erp_productos").insert(filas).select(COLUMNAS);

  if (error) {
    // El código de producto es único por usuario: repetirlo es un error del
    // usuario, no del sistema, y merece decirlo en castellano.
    if (String(error.code) === "23505") {
      return NextResponse.json(
        { error: "Ya tenés un producto con ese código.", campo: "codigo" },
        { status: 409, headers: noStore() },
      );
    }

    console.error("ERP: no se pudo guardar el producto:", error);
    return NextResponse.json(
      { error: "No pudimos guardar el producto." },
      { status: 503, headers: noStore() },
    );
  }

  return NextResponse.json(
    variantes.length > 0 ? { productos: data } : { producto: data?.[0] ?? null },
    { status: 201, headers: noStore() },
  );
}

/**
 * Un enlace firmado por foto, en una sola llamada para todo el catálogo.
 *
 * Si Storage no contesta, el catálogo se muestra igual, sin fotos: una foto
 * que no carga no puede dejar a la tienda sin su lista de precios.
 */
async function conFotos<T extends Record<string, unknown>>(productos: T[]): Promise<(T & { foto_url: string | null })[]> {
  const rutas = productos.map((p) => p.foto_ruta).filter((r): r is string => typeof r === "string" && r.length > 0);
  const firmadas = new Map<string, string>();

  if (rutas.length > 0) {
    const { data, error } = await createAdminClient()
      .storage.from(BUCKET_FOTOS_PRODUCTO)
      .createSignedUrls(rutas, SEGUNDOS_ENLACE_FOTO_PRODUCTO);

    if (error) console.error("ERP: no se pudieron firmar las fotos del catálogo:", error);
    for (const fila of data ?? []) {
      if (fila.path && fila.signedUrl) firmadas.set(fila.path, fila.signedUrl);
    }
  }

  return productos.map((p) => ({
    ...p,
    foto_url: typeof p.foto_ruta === "string" ? firmadas.get(p.foto_ruta) ?? null : null,
  }));
}

function noStore() {
  return { "Cache-Control": "private, no-store, max-age=0", Vary: "Cookie" };
}
