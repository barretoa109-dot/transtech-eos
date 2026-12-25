"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";

import { formatearMonto } from "@/lib/finanzas/formato";
import { tasaValida } from "@/lib/erp/impuestos";
import { pendientes, vigentes } from "@/lib/erp/pendientes";
import { calcularMargen } from "@/lib/erp/margen";
import { proyectarAgotamiento } from "@/lib/erp/agotamiento";
import { diaMes, hoyIso } from "./fecha";
import type { Contacto, Producto } from "./tipos";

/**
 * Los datos del negocio, leídos una sola vez y de una sola manera.
 *
 * Los usan el Inicio del negocio (cuánto vendió, qué pide atención) y las
 * secciones de ventas, compras, catálogo y números. Con dos lecturas
 * distintas, el Inicio y la sección podrían decir números distintos.
 */

export type VentaItem = {
  id: string;
  producto_id: string | null;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  iva: number;
  total: number;
  orden: number;
  /** El costo congelado al venderse. Null cuando no se sabía. */
  costo_unitario: number | null;
};

export type Venta = {
  id: string;
  fecha: string;
  moneda: string;
  total: number;
  iva_total: number;
  condicion: string;
  estado: string;
  movimiento_id: string | null;
  /** Solo tiene sentido a crédito (v168). Null: sin plazo pactado. */
  vence_el: string | null;
  contacto: { id: string; nombre: string } | null;
  items: VentaItem[];
};

/** Un renglón de "EOS te avisa": qué pasa y a qué parte lleva. */
export type AvisoNegocio = { clave: string; tono: "mal" | "atencion"; texto: ReactNode; accion: string; ir: "cobrar" | "pagar" | "productos" };

/** Un pago a proveedor vencido, como lo devuelve Cartera. */
type PagoVencido = { id: string; saldo: number; moneda: string; vence_el: string | null; contacto_nombre: string | null };

export function useNegocio() {
  const [contactos, setContactos] = useState<Contacto[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [ventas, setVentas] = useState<Venta[]>([]);
  const [pagosVencidos, setPagosVencidos] = useState<PagoVencido[]>([]);
  const [sinModulo, setSinModulo] = useState(false);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(true);

  const resumen = useMemo(() => {
    const porCobrar = pendientes(ventas);
    const bajoMinimo = productos.filter((producto) => producto.bajo_minimo);
    const hoy = hoyIso();
    const vencidas = porCobrar
      .filter((v) => v.vence_el && v.vence_el < hoy)
      .sort((a, b) => String(a.vence_el).localeCompare(String(b.vence_el)));
    const sobrepedidos = productos.filter((p) => p.controla_stock && p.stock_actual < 0);

    /*
     * El margen del catálogo: el promedio de los productos que tienen costo.
     * Los que no lo tienen no entran —no se inventa su margen— y si ninguno
     * lo tiene, la tarjeta lo dice en vez de mostrar un cero.
     */
    const margenes = productos
      .map((p) => calcularMargen({ costo: p.costo, precio_venta: p.precio_venta, iva: tasaValida(p.iva), moneda: p.moneda }))
      .filter((m): m is Extract<typeof m, { conocido: true }> => m.conocido);
    const margenCatalogo =
      margenes.length === 0 ? null : margenes.reduce((suma, m) => suma + m.margen, 0) / margenes.length;

    return {
      ventas: vigentes(ventas).length,
      porCobrar: porCobrar.length,
      productos: productos.length,
      bajoMinimo,
      contactos: contactos.length,
      vencidas,
      sobrepedidos,
      margenCatalogo,
      /** Productos que piden atención, sin contar dos veces al que está en las dos listas. */
      catalogoAtencion: productos.filter((p) => p.bajo_minimo || (p.controla_stock && p.stock_actual < 0)).length,
    };
  }, [contactos, productos, ventas]);

  /*
   * El pulso en plata (01/12/2026): lo primero que ve un comerciante al abrir.
   *
   * El Resumen abría con conteos ("Ventas: 3"), que no dicen si el día fue
   * bueno. Esto dice cuánto vendió hoy y este mes, y cuánto le deben. Solo
   * suma guaraníes: sumar monedas distintas daría una cifra falsa, y una cifra
   * falsa en la primera pantalla es peor que no tener cifra.
   */
  const pulso = useMemo(() => {
    const hoy = hoyIso();
    const mes = hoy.slice(0, 7);
    const enPyg = vigentes(ventas).filter((v) => (v.moneda || "PYG").toUpperCase() === "PYG");
    const suma = (lista: typeof enPyg) => lista.reduce((a, v) => a + (Number(v.total) || 0), 0);
    const deHoy = enPyg.filter((v) => v.fecha.slice(0, 10) === hoy);
    return {
      hoy: suma(deHoy),
      ventasHoy: deHoy.length,
      mes: suma(enPyg.filter((v) => v.fecha.slice(0, 7) === mes)),
      teDeben: suma(pendientes(enPyg)),
      sinVentas: vigentes(ventas).length === 0,
    };
  }, [ventas]);

  /*
   * Cuántos días alcanza el stock al ritmo de venta del último mes.
   *
   * Es la misma cuenta que usa el aviso de stock del servidor
   * (`lib/erp/agotamiento`), hecha con las ventas que esta pantalla ya trajo.
   * Solo devuelve los que se acaban pronto: del resto no se dice un número.
   */
  const diasRestantes = useMemo(() => {
    const proyeccion = proyectarAgotamiento({
      hoy: hoyIso(),
      productos: productos.map((p) => ({
        id: p.id,
        nombre: p.nombre,
        stock_actual: p.stock_actual,
        stock_minimo: p.stock_minimo,
        controla_stock: p.controla_stock,
        activo: true,
      })),
      salidas: vigentes(ventas).flatMap((v) =>
        (v.items ?? [])
          .filter((i) => i.producto_id)
          .map((i) => ({ producto_id: i.producto_id as string, fecha: v.fecha, cantidad: Number(i.cantidad) })),
      ),
    });
    return new Map(proyeccion.map((p) => [p.id, p.dias_restantes]));
  }, [productos, ventas]);

  /*
   * "EOS te avisa": lo que pide atención, con nombre, monto y fecha, y el
   * botón que lleva a resolverlo.
   *
   * Todo sale de datos que esta pantalla ya tenía —las ventas, el catálogo— más
   * los vencidos de Cartera. Nada se calcula distinto de como lo calcula la
   * pantalla a la que lleva el botón. Cuando no hay nada, el bloque no
   * aparece: un "todo en orden" fijo termina siendo ruido que nadie lee.
   */
  const avisos = useMemo<AvisoNegocio[]>(() => {
    const lista: AvisoNegocio[] = [];
    const { vencidas } = resumen;

    if (vencidas.length > 0) {
      const v = vencidas[0];
      const nombre = v.contacto?.nombre ?? "Un consumidor final";
      lista.push({
        clave: "cobrar",
        tono: "mal",
        texto:
          vencidas.length === 1 ? (
            <>
              <strong>{nombre}</strong> te debe {formatearMonto(v.total, v.moneda)} desde el {diaMes(v.vence_el as string)}
            </>
          ) : (
            <>
              <strong>{nombre}</strong> y {vencidas.length - 1} más tienen ventas vencidas sin cobrar
            </>
          ),
        accion: "Cobrar",
        ir: "cobrar",
      });
    }

    if (pagosVencidos.length > 0) {
      const p = pagosVencidos[0];
      const proveedor = p.contacto_nombre ?? "un proveedor";
      lista.push({
        clave: "pagar",
        tono: "mal",
        texto:
          pagosVencidos.length === 1 ? (
            <>
              Pago a <strong>{proveedor}</strong> de {formatearMonto(p.saldo, p.moneda)}
              {p.vence_el ? ` venció el ${diaMes(p.vence_el)}` : " vencido"}
            </>
          ) : (
            <>
              {pagosVencidos.length} pagos a proveedores vencidos, el más viejo a <strong>{proveedor}</strong>
            </>
          ),
        accion: "Ver",
        ir: "pagar",
      });
    }

    const seAcaba = productos
      .filter((p) => diasRestantes.has(p.id))
      .sort((a, b) => (diasRestantes.get(a.id) ?? 0) - (diasRestantes.get(b.id) ?? 0))[0];
    if (seAcaba) {
      const dias = diasRestantes.get(seAcaba.id) ?? 0;
      lista.push({
        clave: "agota",
        tono: "atencion",
        texto: (
          <>
            <strong>{seAcaba.nombre}</strong> se acaba en {dias} {dias === 1 ? "día" : "días"} al ritmo de ventas del
            último mes
          </>
        ),
        accion: "Ver",
        ir: "productos",
      });
    }

    if (resumen.sobrepedidos.length > 0) {
      const p = resumen.sobrepedidos[0];
      lista.push({
        clave: "sobrepedidos",
        tono: "atencion",
        texto: (
          <>
            Vendiste {Math.abs(p.stock_actual)} <strong>{p.nombre}</strong> más de lo que tenías en stock
            {resumen.sobrepedidos.length > 1 ? ` (y ${resumen.sobrepedidos.length - 1} productos más)` : ""}
          </>
        ),
        accion: "Ver",
        ir: "productos",
      });
    }

    const bajos = resumen.bajoMinimo.filter((p) => !(p.controla_stock && p.stock_actual < 0));
    if (bajos.length > 0) {
      lista.push({
        clave: "stock",
        tono: "atencion",
        texto: (
          <>
            <strong>{bajos[0].nombre}</strong> quedó por debajo de su stock mínimo
            {bajos.length > 1 ? ` (y ${bajos.length - 1} más)` : ""}
          </>
        ),
        accion: "Ver",
        ir: "productos",
      });
    }

    return lista.slice(0, 3);
  }, [resumen, pagosVencidos, productos, diasRestantes]);


  /*
   * No prende el cartel de "cargando" al empezar.
   *
   * El estado ya nace en true para la primera carga; en las siguientes —cuando
   * se agrega un producto o se cobra una venta— la lista se actualiza sin
   * parpadear en blanco. Y de paso evita un setState síncrono dentro del
   * efecto, que dispara un render en cascada.
   */
  /*
   * Cadena de promesas y no `async`, igual que el resto de los paneles.
   *
   * La regla de React que prohíbe llamar setState de forma síncrona dentro de
   * un efecto mira la función que se invoca, no si adentro hay awaits. Con la
   * cadena, los setState quedan dentro de callbacks y el efecto solo dispara
   * la carga — que es exactamente lo que hace, y lo que la regla quiere.
   */
  const cargar = useCallback(() => {
    // Los pagos vencidos a proveedores solo alimentan el aviso de arriba. Van
    // por su lado y en silencio: si fallan, falta un aviso, no la pantalla.
    fetch("/api/erp/cartera?tipo=pagar", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { vencidos?: PagoVencido[] } | null) => setPagosVencidos(d?.vencidos ?? []))
      .catch(() => setPagosVencidos([]));

    return Promise.all([
      fetch("/api/erp/contactos", { cache: "no-store" }),
      fetch("/api/erp/productos", { cache: "no-store" }),
      fetch("/api/erp/ventas", { cache: "no-store" }),
    ])
      .then(async (respuestas) => {
        if (respuestas.some((r) => r.status === 401)) {
          throw new Error("SESSION_EXPIRED");
        }

        // 403 es "no contrataste el módulo", y eso no es un error: es una
        // invitación. Mostrar "algo salió mal" ahí sería mentirle al usuario
        // sobre por qué no ve nada.
        //
        // Esta pantalla ya es ERP puro (ver el comentario de cabecera): sin
        // productos o sin ventas es directamente "sin ERP", sin un estado
        // intermedio para cuando solo tiene CRM — ese caso ahora vive en
        // `CRMView.tsx`, que tiene su propia puerta.
        const sinErp = respuestas[1].status === 403 || respuestas[2].status === 403;
        if (sinErp) {
          setSinModulo(true);
          return;
        }

        if (respuestas.some((r) => !r.ok)) {
          throw new Error("BUSINESS_UNAVAILABLE");
        }

        const [contactosData, productosData, ventasData] = await Promise.all(
          respuestas.map((r) => r.json().catch(() => null)),
        );

        setSinModulo(false);
        setError("");
        setContactos(contactosData?.contactos ?? []);
        setProductos(productosData?.productos ?? []);
        setVentas(ventasData?.ventas ?? []);
      })
      .catch((err) => {
        console.error("No se pudo cargar el negocio:", err);
        setError(
          err instanceof Error && err.message === "SESSION_EXPIRED"
            ? "Tu sesión venció. Volvé a iniciar sesión para cargar los datos reales de tu negocio."
            : "No pudimos cargar los datos de tu negocio. No los mostramos como vacíos porque podrían existir: reintentá la carga.",
        );
      })
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const reintentar = useCallback(() => {
    setError("");
    setCargando(true);
    void cargar();
  }, [cargar]);

  return {
    contactos,
    productos,
    ventas,
    sinModulo,
    error,
    cargando,
    pulso,
    avisos,
    diasRestantes,
    vencidas: resumen.vencidas.length,
    cargar,
    reintentar,
  };
}
