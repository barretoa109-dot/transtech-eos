"use client";

import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  BadgeDollarSign,
  Handshake,
  MoreHorizontal,
  Package,
  Pencil,
  Plus,
  Search,
  ShoppingCart,
} from "lucide-react";
import { formatearMonto } from "@/lib/finanzas/formato";
import { useEscape } from "./useEscape";
import { calcularVenta, tasaValida, type LineaVenta, type TasaIva } from "@/lib/erp/impuestos";
import { avisoMonedasMezcladas, monedaDelDocumento } from "@/lib/erp/moneda-documento";
import { pendientes, vigentes } from "@/lib/erp/pendientes";
import { calcularMargen, textoMargen } from "@/lib/erp/margen";
import { proyectarAgotamiento } from "@/lib/erp/agotamiento";
import Compras from "./negocio/Compras";
import Cartera from "./negocio/Cartera";
import { SubNav, seccionDe, type Seccion } from "./SeccionNav";
import { useEtiquetaEspacio } from "./EspacioContext";
import { diaMes, hoyIso } from "./negocio/fecha";
import Pronostico from "./negocio/Pronostico";
import Inventario from "./negocio/Inventario";
import ResultadoView from "./negocio/Resultado";
import Rentabilidad from "./negocio/Rentabilidad";
import Emisor from "./negocio/Emisor";
import Confirmar from "./negocio/Confirmar";
import Anular from "./negocio/Anular";
import FilaProducto from "./negocio/FilaProducto";
import CorregirCosto from "./negocio/CorregirCosto";
import ImportarProductos from "./negocio/ImportarProductos";
import type { Contacto, Producto } from "./negocio/tipos";
import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";

/**
 * El ERP de EOS.
 *
 * ============================================================
 * ACÁ YA NO VIVE EL CRM
 * ============================================================
 *
 * Hasta esta reorganización, esta misma pantalla se llamaba "Tu ERP y tu
 * CRM" y tenía Contactos y el embudo de oportunidades como dos pestañas más,
 * bajo un grupo "Relaciones". Eso mezclaba dos productos que la base y el
 * motor de indicadores ya trataban por separado (`eos_erp_*` vs `eos_crm_*`,
 * familias de KPI separadas, y hasta el módulo que se factura es distinto)
 * en una sola pantalla y un solo título confuso. El CRM ahora es su propia
 * sección (`CRMView.tsx`, accesible con `onOpenCRM`); acá quedan solo las
 * operaciones del negocio: vender, comprar, cobrar, pagar, el catálogo y el
 * stock.
 *
 * `contactos` se sigue trayendo acá porque Ventas y Compras necesitan elegir
 * un cliente o proveedor — es dato compartido, no CRM en esta pantalla.
 *
 * ============================================================
 * EL TOTAL SE CALCULA ACÁ Y TAMBIÉN EN LA BASE
 * ============================================================
 *
 * Acá, para que el número se mueva mientras se carga la venta. En la base, para
 * cobrar. Es la misma cuenta escrita dos veces a propósito, con la misma regla
 * —el IVA se saca de adentro del precio, no se suma— y la de la base es la que
 * manda si alguna vez no coinciden.
 */


type VentaItem = {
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

type Venta = {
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

/**
 * Qué se vendió, para el renglón de la lista.
 *
 * Antes el renglón encabezaba con el cliente, y en un comercio que vende al
 * mostrador eso son cuatro filas seguidas que dicen "Consumidor final" y no
 * distinguen una venta de otra. Lo pidió una clienta usando EOS de verdad, y
 * tiene razón: lo que identifica una venta es lo que salió del estante.
 *
 * El cliente no se pierde, baja a la segunda línea — donde importa cuando
 * existe y no estorba cuando no.
 */
function loVendido(items: VentaItem[] | undefined): string {
  if (!items || items.length === 0) return "Venta sin detalle";

  const [primero, ...resto] = [...items].sort((a, b) => a.orden - b.orden);
  const cantidad = Number(primero.cantidad);

  // Diez unidades se dicen "10", no "10,00": el ruido decimal en una lista
  // que se lee de un vistazo cuesta más de lo que aporta.
  const veces = Number.isInteger(cantidad)
    ? String(cantidad)
    : String(cantidad).replace(".", ",");

  const cabeza = cantidad === 1 ? primero.descripcion : `${veces} × ${primero.descripcion}`;

  return resto.length === 0 ? cabeza : `${cabeza} y ${resto.length} más`;
}

export type Pestania =
  | "indicadores"
  | "ventas"
  | "cobrar"
  | "compras"
  | "pagar"
  | "pronostico"
  | "resultado"
  | "rentabilidad"
  | "productos"
  | "inventario"
  | "emisor";

export type SeccionNegocio = "vender" | "comprar" | "catalogo" | "numeros" | "ajustes";

/** "resumen" no es una sección con pestañas: es la portada del negocio. */
export type VistaNegocio = "resumen" | SeccionNegocio;

const ENCABEZADOS: Record<VistaNegocio, { titulo: string; sub: string }> = {
  resumen: {
    titulo: "Resumen",
    sub: "Cómo viene el negocio. Acá cuentan solo sus números: tu plata personal está en su propio espacio.",
  },
  vender: { titulo: "Ventas y cobros", sub: "Lo que vendiste y lo que te falta cobrar." },
  comprar: {
    titulo: "Compras y gastos",
    sub: "Facturas de proveedores y gastos sueltos. Lo que se repite cada mes está en Fijos y recurrentes.",
  },
  catalogo: { titulo: "Catálogo", sub: "Lo que vende el negocio: precios, costos, margen y stock." },
  numeros: { titulo: "Números y reportes", sub: "Qué quedó, qué viene y cuánto deja cada cosa." },
  ajustes: { titulo: "Facturación", sub: "Los datos que van impresos en cada comprobante." },
};

/*
 * Cuatro pestañas con verbos y la facturación aparte, en el engranaje.
 *
 * El orden es el del día de trabajo, no el del organigrama: primero lo que
 * entra, después lo que sale, después el catálogo, y al final lo que se mira
 * de vez en cuando.
 *
 * Hasta esta reorganización eran nueve pestañas en cuatro bloques ("Operar",
 * "Catálogo", "Analizar", "Configurar") que ocupaban media pantalla antes de
 * la primera venta. Ninguna pantalla cambió: cada `clave` sigue renderizando
 * el mismo panel. Lo único que se movió es Cartera, que se partió en las dos
 * mitades que ya tenía por dentro —"Me deben" y "Debo"— para que cada una
 * quede donde se la busca: lo que te deben al lado de lo que vendiste, lo que
 * debés al lado de lo que compraste.
 *
 * Las tres primeras viven en este archivo porque comparten el estado de la
 * carga; las demás son pantallas propias en `./negocio`, que es lo que
 * mantiene este archivo legible.
 */
const SECCIONES: Seccion<SeccionNegocio, Pestania>[] = [
  {
    clave: "vender",
    etiqueta: "Vender",
    subs: [
      { clave: "ventas", etiqueta: "Ventas", detalle: "Lo que vendiste y cobraste" },
      { clave: "cobrar", etiqueta: "Por cobrar", detalle: "Lo que te deben, del atraso más viejo al más nuevo" },
    ],
  },
  {
    clave: "comprar",
    etiqueta: "Comprar",
    subs: [
      { clave: "compras", etiqueta: "Compras", detalle: "Facturas de proveedores y gastos" },
      { clave: "pagar", etiqueta: "Por pagar", detalle: "Lo que les debés a tus proveedores" },
    ],
  },
  {
    clave: "catalogo",
    etiqueta: "Catálogo",
    subs: [
      { clave: "productos", etiqueta: "Productos", detalle: "Precios, costos, margen y stock" },
      { clave: "inventario", etiqueta: "Inventario", detalle: "Valor, rotación y stock quieto" },
    ],
  },
  {
    clave: "numeros",
    etiqueta: "Números",
    subs: [
      { clave: "resultado", etiqueta: "Resultado", detalle: "Qué quedó y con qué contás" },
      { clave: "pronostico", etiqueta: "Pronóstico", detalle: "La caja de los próximos 90 días" },
      { clave: "rentabilidad", etiqueta: "Rentabilidad", detalle: "Márgenes y crecimiento" },
      { clave: "indicadores", etiqueta: "Indicadores", detalle: "Hallazgos, indicadores y el puntaje del negocio" },
    ],
  },
  {
    clave: "ajustes",
    etiqueta: "Facturación",
    ajuste: true,
    subs: [{ clave: "emisor", etiqueta: "Datos del emisor", detalle: "Lo que va impreso en cada comprobante" }],
  },
];


/** Un renglón de "EOS te avisa": qué pasa y a qué pantalla lleva. */
type Aviso = { clave: string; tono: "mal" | "atencion"; texto: ReactNode; accion: string; ir: Pestania };

/** Un pago a proveedor vencido, como lo devuelve Cartera. */
type PagoVencido = { id: string; saldo: number; moneda: string; vence_el: string | null; contacto_nombre: string | null };

type NegocioViewProps = {
  /** Abre el chat completo — ver la misma nota en GastosView. */
  onOpenChat?: () => void;
  /** Lleva a la sección de CRM — ver el comentario de cabecera del archivo. */
  onOpenCRM?: () => void;
  /**
   * Manda una frase al chat, que es quien sabe registrar ventas, compras y
   * cobros hablando. Esta pantalla no tiene un intérprete propio como el de
   * Personal (`/api/finanzas/rapido`): duplicar el del chat sería tener dos
   * formas de entender "vendí 3 cajas a Juan" que tarde o temprano difieren.
   */
  onDecirleAEOS?: (texto: string) => void;
  /** Qué abrió el menú del espacio (05/10/2026). */
  vista?: VistaNegocio;
  /** La pestaña que abrir primero, cuando se llega desde otra sección. */
  subInicial?: Pestania;
  /** Ir a una pestaña de OTRA sección: lo resuelve el menú. */
  onNavegar?: (seccion: SeccionNegocio, sub: Pestania) => void;
  /** Lo que antes era Dashboard, ahora una pestaña de Números. Lo arma la página. */
  indicadores?: ReactNode;
  /** Si el negocio apagó el catálogo, la tarjeta de productos del resumen no se muestra. */
  sinCatalogo?: boolean;
};

export default function NegocioView({
  onOpenChat,
  onOpenCRM,
  onDecirleAEOS,
  vista = "resumen",
  subInicial,
  onNavegar,
  indicadores,
  sinCatalogo = false,
}: NegocioViewProps) {
  const etiquetaEspacio = useEtiquetaEspacio();
  const confSeccion = vista === "resumen" ? null : SECCIONES.find((x) => x.clave === vista) ?? null;
  const [pestania, setPestania] = useState<Pestania>(
    confSeccion
      ? subInicial && seccionDe(SECCIONES, subInicial) === vista
        ? subInicial
        : confSeccion.subs[0].clave
      : "ventas",
  );
  /** La última subpestaña abierta de cada sección, para volver a donde estaba. */
  const [contactos, setContactos] = useState<Contacto[]>([]);
  const [productos, setProductos] = useState<Producto[]>([]);
  const [ventas, setVentas] = useState<Venta[]>([]);
  const [pagosVencidos, setPagosVencidos] = useState<PagoVencido[]>([]);
  const [sinModulo, setSinModulo] = useState(false);
  const [error, setError] = useState("");
  const [cargando, setCargando] = useState(true);
  const [frase, setFrase] = useState("");

  function irA(destino: Pestania) {
    const suya = seccionDe(SECCIONES, destino);
    if (suya !== vista && onNavegar) {
      onNavegar(suya, destino);
      return;
    }
    setPestania(destino);
  }

  function decirle() {
    const texto = frase.trim();
    if (!texto || !onDecirleAEOS) return;
    onDecirleAEOS(texto);
    setFrase("");
  }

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
      .map((p) => calcularMargen({ costo: p.costo, precio_venta: p.precio_venta, iva: tasaValida(p.iva) }))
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
  const avisos = useMemo<Aviso[]>(() => {
    const lista: Aviso[] = [];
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

  if (sinModulo) {
    return (
      <div className="view" id="view-negocio">
        <div className="page page-in">
          <div className="page-header">
            <div className="page-eyebrow">{etiquetaEspacio}</div>
            <div className="page-title">{ENCABEZADOS[vista].titulo}</div>
            <div className="page-sub">
              Ventas, compras, inventario y facturación conectados a tu panel financiero.
            </div>
          </div>

          <div className="card">
            <div className="card-title">Todavía no lo tenés activo</div>
            <p className="prose">
              El módulo de gestión se contrata aparte. Con él, cada venta que cargues aparece
              sola en tu disponible real: no hay que anotar la plata dos veces.
            </p>
            <SoloEnWeb>
              <a className="reco-btn" href="/planes" style={{ display: "inline-flex", marginTop: 12 }}>
                Ver cómo sumarlo
              </a>
            </SoloEnWeb>
          </div>

          {/*
            Los indicadores y el puntaje (lo que era Dashboard) no dependen del
            módulo de gestión: los tenía cualquiera y los sigue teniendo, en el
            Resumen y en Números.
          */}
          {(vista === "resumen" || vista === "numeros") && indicadores}
        </div>
      </div>
    );
  }

  return (
    <div className="view" id="view-negocio">
      <div className="page page-in">
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12 }}>
          <div className="page-header">
            <div className="page-eyebrow">{etiquetaEspacio}</div>
            <div className="page-title">{ENCABEZADOS[vista].titulo}</div>
            <div className="page-sub">{ENCABEZADOS[vista].sub}</div>
          </div>
          {onOpenChat && (
            <button type="button" className="ghost-btn" onClick={onOpenChat} style={{ flexShrink: 0 }}>
              Preguntale a EOS
            </button>
          )}
        </div>

        {vista === "resumen" && !cargando && !error && (
          <div className="neg-resumen is-negocio" aria-label="Tu negocio en plata">
            {pulso.sinVentas ? (
              <button type="button" className="neg-resumen-card is-primary" onClick={() => irA("ventas")}>
                <BadgeDollarSign size={17} />
                <span>Tu primera venta</span>
                <strong>Anotala en 10 segundos</strong>
                <small>Escribile a EOS «vendí 2 a 50 mil» y acá aparece lo que vendés, lo que cobrás y lo que te deben.</small>
              </button>
            ) : (
              <>
                <button type="button" className="neg-resumen-card is-primary" onClick={() => irA("ventas")}>
                  <BadgeDollarSign size={17} />
                  <span>Vendiste hoy</span>
                  <strong>{formatearMonto(pulso.hoy, "PYG")}</strong>
                  <small>
                    {pulso.ventasHoy === 0
                      ? "Todavía no anotaste ventas hoy"
                      : `${pulso.ventasHoy} ${pulso.ventasHoy === 1 ? "venta" : "ventas"}`}
                  </small>
                </button>
                <button type="button" className="neg-resumen-card" onClick={() => irA("ventas")}>
                  <ShoppingCart size={17} />
                  <span>Este mes</span>
                  <strong>{formatearMonto(pulso.mes, "PYG")}</strong>
                  <small>Ventas del mes en curso</small>
                </button>
                <button type="button" className="neg-resumen-card" onClick={() => irA("ventas")}>
                  <Handshake size={17} />
                  <span>Te deben</span>
                  <strong>{formatearMonto(pulso.teDeben, "PYG")}</strong>
                  <small className={resumen.vencidas.length ? "is-alert" : ""}>
                    {resumen.vencidas.length
                      ? `${resumen.vencidas.length} ya venció`
                      : pulso.teDeben > 0
                        ? "Nada vencido"
                        : "Cobros al día"}
                  </small>
                </button>
              </>
            )}
          </div>
        )}

        {vista === "resumen" && !cargando && !error && (
          <div className="neg-resumen is-negocio" aria-label="Resumen operativo del negocio">
            <button type="button" className="neg-resumen-card" onClick={() => irA("ventas")}>
              <ShoppingCart size={17} />
              <span>Ventas</span>
              <strong>{resumen.ventas}</strong>
              <small>{resumen.porCobrar ? `${resumen.porCobrar} por cobrar` : "Cobros al día"}</small>
            </button>
            {!sinCatalogo && (
            <button type="button" className="neg-resumen-card" onClick={() => irA("productos")}>
              <Package size={17} />
              <span>Productos</span>
              <strong>{resumen.productos}</strong>
              <small className={resumen.bajoMinimo.length ? "is-alert" : ""}>
                {resumen.bajoMinimo.length ? `${resumen.bajoMinimo.length} con stock bajo` : "Stock controlado"}
              </small>
            </button>
            )}
            {onOpenCRM && (
              <button type="button" className="neg-resumen-card is-primary" onClick={onOpenCRM}>
                <Handshake size={17} />
                <span>CRM</span>
                <strong>{resumen.contactos} contactos</strong>
                <small>Oportunidades y seguimiento</small>
              </button>
            )}
            <button type="button" className="neg-resumen-card" onClick={() => irA("rentabilidad")}>
              <BadgeDollarSign size={17} />
              <span>Rentabilidad</span>
              <strong>{resumen.margenCatalogo === null ? "Ver márgenes" : `${Math.round(resumen.margenCatalogo)}%`}</strong>
              <small>{resumen.margenCatalogo === null ? "Cargá los costos para verlo" : "Margen del catálogo"}</small>
            </button>
          </div>
        )}

        {vista === "resumen" && !cargando && !error && avisos.length > 0 && (
          <div className="sec-avisos" role="region" aria-label="EOS te avisa">
            <div className="sec-avisos-titulo">EOS te avisa</div>
            {avisos.map((a) => (
              <div className="sec-aviso" key={a.clave}>
                <span className={`sec-aviso-punto is-${a.tono}`} aria-hidden="true" />
                <span className="sec-aviso-texto">{a.texto}</span>
                <button type="button" className="chip" onClick={() => irA(a.ir)}>
                  {a.accion}
                </button>
              </div>
            ))}
          </div>
        )}

        {(vista === "resumen" || vista === "vender" || vista === "comprar") && onDecirleAEOS && !error && (
          <div className="sec-decile">
            <span className="sec-decile-ico" aria-hidden="true">EOS</span>
            <input
              className="sec-decile-input"
              aria-label="Contale a EOS lo que pasó en el negocio"
              placeholder="Decile a EOS: «vendí 3 cajas de agua a Juan, me paga el 30»"
              value={frase}
              maxLength={500}
              onChange={(e) => setFrase(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") decirle();
              }}
            />
            <button type="button" className="btn-pri" disabled={!frase.trim()} onClick={decirle}>
              Anotar
            </button>
          </div>
        )}

        {confSeccion && (
          <SubNav subs={confSeccion.subs} sub={pestania} onSub={irA} ariaLabel={`Partes de ${ENCABEZADOS[vista].titulo}`} />
        )}

        {error && (
          <div className="neg-load-error" role="alert">
            <AlertTriangle size={18} />
            <div>
              <strong>No mostramos ceros si no pudimos verificar los datos</strong>
              <p>{error}</p>
              <button type="button" className="chip" onClick={() => { setError(""); setCargando(true); void cargar(); }}>
                Reintentar
              </button>
            </div>
          </div>
        )}

        {cargando ? (
          <p className="empty-note">Cargando tu negocio…</p>
        ) : error ? null : vista === "resumen" ? (
          <ResultadoView />
        ) : pestania === "indicadores" ? (
          indicadores ?? <p className="empty-note">No hay indicadores para mostrar.</p>
        ) : pestania === "ventas" ? (
          <Ventas
            ventas={ventas}
            contactos={contactos}
            productos={productos}
            onCambio={() => void cargar()}
          />
        ) : pestania === "compras" ? (
          <Compras
            contactos={contactos}
            productos={productos}
            onCambio={() => void cargar()}
          />
        ) : pestania === "cobrar" || pestania === "pagar" ? (
          <Cartera key={pestania} tipo={pestania} onCambio={() => void cargar()} />
        ) : pestania === "pronostico" ? (
          <Pronostico />
        ) : pestania === "inventario" ? (
          <Inventario />
        ) : pestania === "resultado" ? (
          <ResultadoView />
        ) : pestania === "rentabilidad" ? (
          <Rentabilidad productos={productos} />
        ) : pestania === "productos" ? (
          <Productos productos={productos} diasRestantes={diasRestantes} onCambio={() => void cargar()} />
        ) : (
          <Emisor />
        )}
      </div>
    </div>
  );
}

/* ============================================================
   VENTAS
   ============================================================ */

type LineaEnEdicion = LineaVenta & { producto_id: string | null };

function Ventas({
  ventas,
  contactos,
  productos,
  onCambio,
}: {
  ventas: Venta[];
  contactos: Contacto[];
  productos: Producto[];
  onCambio: () => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [contactoId, setContactoId] = useState("");
  const [condicion, setCondicion] = useState<"contado" | "credito">("contado");
  /** Opcional (v168): sin ella, la venta queda como siempre — a crédito y sin plazo. */
  const [venceEl, setVenceEl] = useState("");
  const [lineas, setLineas] = useState<LineaEnEdicion[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  /*
   * Editar no es un formulario aparte: es este mismo, precargado.
   *
   * `editandoId` distingue las dos cosas que puede hacer "Registrar/Guardar":
   * null es una venta nueva; con id, el servidor anula la vieja y registra
   * esta como nueva por dentro (`eos_erp_editar_venta`, v116) — pero para
   * quien está mirando la pantalla es "corregí esta venta", no "hice dos".
   */
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [motivoEdicion, setMotivoEdicion] = useState("");

  const totales = useMemo(() => calcularVenta(lineas), [lineas]);

  /*
   * Lo que ya se vendió de más.
   *
   * El stock negativo no está bloqueado en ningún lado —ver el comentario en
   * la migración v69 y en app/api/erp/ventas/route.ts— pero hasta acá vivía
   * escondido: solo se veía como un número raro en el catálogo o el
   * inventario, sin decir "esto es un sobrepedido" en ningún lado. Quien
   * trabaja así necesita verlo junto a donde carga la venta, no adivinarlo.
   */
  const sobrepedidos = useMemo(
    () =>
      productos
        .filter((p) => p.controla_stock && p.stock_actual < 0)
        .sort((a, b) => a.stock_actual - b.stock_actual),
    [productos],
  );

  /*
   * Lo anulado sale de la lista, no se tacha.
   *
   * Ver el comentario en la tarjeta de ventas: se esconde en vez de borrarse
   * porque una venta anulada sigue siendo parte del registro contable, pero
   * dejarla ocupando un renglón tachado obliga a leer dos veces cada línea
   * para saber cuál cuenta.
   */
  const [verAnuladas, setVerAnuladas] = useState(false);

  /*
   * Cada fila de venta llegó a tener cinco acciones a la vez: corregir el
   * costo, corregir la venta, cobrar, facturar y anular. Cobrar y Anular son
   * las que alguien busca en el 90% de las filas; Corregir costo y Corregir
   * son para cuando algo se cargó mal, que no es lo normal. Se esconden
   * detrás de "Más" en vez de sacarlas — la función sigue entera, a un clic
   * de distancia en vez de compitiendo por atención en cada fila.
   */
  const [masAbiertoId, setMasAbiertoId] = useState<string | null>(null);
  useEscape(masAbiertoId !== null, () => setMasAbiertoId(null));

  const anuladas = useMemo(() => ventas.filter((v) => v.estado === "anulada"), [ventas]);

  const ventasVisibles = useMemo(
    () => (verAnuladas ? ventas : ventas.filter((v) => v.estado !== "anulada")),
    [ventas, verAnuladas],
  );

  // La moneda sale de los productos que están EN esta venta, no del primero
  // del catálogo. Ver `lib/erp/moneda-documento` y el trigger de la v93.
  const monedaDocumento = useMemo(
    () => monedaDelDocumento(lineas.map((l) => productos.find((p) => p.id === l.producto_id)?.moneda)),
    [lineas, productos],
  );

  const moneda = monedaDocumento.ok ? monedaDocumento.moneda : "PYG";
  const mezclaMonedas = !monedaDocumento.ok;

  /** Cada línea se muestra en la moneda de SU producto, mezcladas o no. */
  function monedaDeLinea(productoId: string | null | undefined) {
    const resultado = monedaDelDocumento([productos.find((p) => p.id === productoId)?.moneda]);
    return resultado.ok ? resultado.moneda : moneda;
  }

  function agregar(producto: Producto) {
    setLineas((actual) => {
      // Sumar cantidad en vez de repetir la línea: es lo que espera quien está
      // cargando una venta con el cliente enfrente.
      const yaEsta = actual.find((l) => l.producto_id === producto.id);

      if (yaEsta) {
        return actual.map((l) =>
          l.producto_id === producto.id ? { ...l, cantidad: l.cantidad + 1 } : l,
        );
      }

      return [
        ...actual,
        {
          producto_id: producto.id,
          descripcion: producto.nombre,
          cantidad: 1,
          precio_unitario: producto.precio_venta,
          iva: tasaValida(producto.iva),
        },
      ];
    });
  }

  function cerrarFormulario() {
    setLineas([]);
    setContactoId("");
    setVenceEl("");
    setEditandoId(null);
    setMotivoEdicion("");
    setAbierto(false);
    setError("");
  }

  /** Precarga el formulario con una venta existente, en vez de uno vacío. */
  function editar(venta: Venta) {
    setLineas(
      [...venta.items]
        .sort((a, b) => a.orden - b.orden)
        .map((item) => ({
          producto_id: item.producto_id,
          descripcion: item.descripcion,
          cantidad: item.cantidad,
          precio_unitario: item.precio_unitario,
          iva: tasaValida(item.iva),
        })),
    );
    setContactoId(venta.contacto?.id ?? "");
    setCondicion(venta.condicion === "credito" ? "credito" : "contado");
    // El vencimiento que ya tenía (v178): sin precargarlo, el campo aparecería
    // vacío y parecería que la venta no lo tiene.
    setVenceEl(venta.vence_el ?? "");
    setEditandoId(venta.id);
    setMotivoEdicion("");
    setError("");
    setAbierto(true);
  }

  async function registrar() {
    if (lineas.length === 0 || guardando) return;

    // La base lo rechaza igual (trigger v93), pero enterarse acá evita perder
    // la carga entera contra un error que ya se podía ver.
    if (!monedaDocumento.ok) {
      setError(avisoMonedasMezcladas(monedaDocumento.monedas));
      return;
    }

    if (editandoId && motivoEdicion.trim().length < 3) {
      setError("Escribí brevemente qué corregiste.");
      return;
    }

    setGuardando(true);
    setError("");

    try {
      const items = lineas.map((l) => ({
        producto_id: l.producto_id,
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        precio_unitario: l.precio_unitario,
        iva: l.iva,
      }));

      const respuesta = editandoId
        ? await fetch(`/api/erp/ventas/${editandoId}/editar`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contacto_id: contactoId || null,
              condicion,
              moneda,
              items,
              motivo: motivoEdicion.trim(),
              vence_el: condicion === "credito" && venceEl ? venceEl : null,
            }),
          })
        : await fetch("/api/erp/ventas", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contacto_id: contactoId || null,
              condicion,
              moneda,
              items,
              vence_el: condicion === "credito" && venceEl ? venceEl : null,
            }),
          });

      const resultado = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        throw new Error(
          resultado?.error || (editandoId ? "No se pudo editar la venta." : "No se pudo registrar la venta."),
        );
      }

      cerrarFormulario();
      onCambio();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : editandoId ? "No se pudo editar la venta." : "No se pudo registrar la venta.",
      );
    } finally {
      setGuardando(false);
    }
  }

  async function cobrar(venta: Venta) {
    try {
      const respuesta = await fetch(`/api/erp/ventas/${venta.id}/cobrar`, { method: "POST" });
      if (respuesta.ok) onCambio();
    } catch (err) {
      console.error("No se pudo cobrar la venta:", err);
    }
  }

  const hoy = hoyIso();

  /*
   * La lista es una tabla: fecha, cliente, qué, total, estado y acciones, una
   * columna para cada cosa. Antes cada venta era un renglón con todo en una
   * línea de texto y cinco botones, y había que leer la frase entera para
   * saber si estaba cobrada.
   */
  return (
    <>
      <div className="neg-barra">
        {productos.length > 0 && !abierto ? (
          <button type="button" className="btn-pri" onClick={() => setAbierto(true)}>
            <Plus size={14} /> Nueva venta
          </button>
        ) : (
          <span />
        )}
        {/*
          Lo anulado NO se queda en la lista.

          Antes se mostraba tachado, y el pedido fue explícito: cuando alguien
          elimina algo tiene que desaparecer de la pantalla, no quedar con una
          raya encima. Pero no se borra del registro: una venta anulada es parte
          de la contabilidad. Por eso se esconde y se puede volver a mirar en un
          clic.
        */}
        {anuladas.length > 0 && (
          <button type="button" className="btn-link" onClick={() => setVerAnuladas((v) => !v)}>
            {verAnuladas ? "Ocultar anuladas" : `Ver anuladas (${anuladas.length})`}
          </button>
        )}
      </div>

      {productos.length === 0 && (
        <div className="card">
          <div className="card-title">Cargar una venta</div>
          <p className="empty-note">
            Primero cargá al menos un producto o servicio en Catálogo › Productos.
          </p>
        </div>
      )}

      {abierto && (
        <div className="card">
          <div className="card-title">{editandoId ? "Corregir venta" : "Cargar una venta"}</div>
            <div className="field-row">
              <span className="field-label">Cliente</span>
              <select
                className="neg-input"
                value={contactoId}
                onChange={(e) => setContactoId(e.target.value)}
              >
                <option value="">Consumidor final</option>
                {contactos
                  .filter((c) => c.es_cliente)
                  .map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.nombre}
                    </option>
                  ))}
              </select>
            </div>

            <div className="field-row">
              <span className="field-label">
                Condición
                <span className="field-hint">
                  A crédito la plata no entra al panel hasta que la cobres
                </span>
              </span>
              <select
                className="neg-input"
                value={condicion}
                onChange={(e) => setCondicion(e.target.value === "credito" ? "credito" : "contado")}
              >
                <option value="contado">Contado</option>
                <option value="credito">Crédito</option>
              </select>
            </div>

            {/*
              También al corregir (v178): "corregir" anula y vuelve a registrar
              por dentro, y desde la v178 conserva el vencimiento que ya tenía o
              toma el nuevo. Antes se ocultaba acá porque no se guardaba.
            */}
            {condicion === "credito" && (
              <div className="field-row">
                <span className="field-label">
                  Vence el
                  <span className="field-hint">
                    {editandoId
                      ? "Si lo dejás como está, se conserva. Para quitarlo, anulá la venta y cargala de nuevo"
                      : "Opcional. Sin fecha, el aviso de cobro demorado usa 30 días desde hoy"}
                  </span>
                </span>
                <input
                  type="date"
                  className="neg-input"
                  value={venceEl}
                  onChange={(e) => setVenceEl(e.target.value)}
                />
              </div>
            )}

            <div className="neg-catalogo">
              {productos.map((p) => (
                <button key={p.id} type="button" className="neg-chip" onClick={() => agregar(p)}>
                  {p.nombre}
                  <span>{formatearMonto(p.precio_venta, p.moneda)}</span>
                </button>
              ))}
            </div>

            {lineas.length > 0 && (
              <div className="neg-lineas">
                {totales.lineas.map((l, i) => (
                  <div className="neg-linea" key={`${l.descripcion}-${i}`}>
                    <span className="neg-linea-nombre"><small>Producto</small>{l.descripcion}</span>
                    <label className="neg-linea-control"><small>Cantidad</small>
                    <input
                      className="neg-input neg-cantidad"
                      type="number"
                      min={1}
                      step="1"
                      value={lineas[i].cantidad}
                      onChange={(e) =>
                        setLineas((actual) =>
                          actual.map((linea, j) =>
                            j === i ? { ...linea, cantidad: Number(e.target.value) || 1 } : linea,
                          ),
                        )
                      }
                    /></label>
                    {/*
                      El precio de catálogo es el punto de partida, no el
                      final: un descuento en el mostrador es normal y el
                      servidor ya lo acepta (ver el comentario en
                      app/api/erp/ventas/route.ts). Sin este campo, cambiarlo
                      obligaba a editar el producto del catálogo antes de
                      vender y volver a editarlo después.
                    */}
                    <label className="neg-linea-control"><small>Precio unitario</small>
                    <input
                      className="neg-input neg-cantidad"
                      inputMode="numeric"
                      placeholder="Precio"
                      value={lineas[i].precio_unitario || ""}
                      onChange={(e) =>
                        setLineas((actual) =>
                          actual.map((linea, j) =>
                            j === i
                              ? {
                                  ...linea,
                                  precio_unitario: Number(e.target.value.replace(/[^\d]/g, "")) || 0,
                                }
                              : linea,
                          ),
                        )
                      }
                    /></label>
                    <span className="neg-linea-total">
                      {formatearMonto(l.total, monedaDeLinea(lineas[i]?.producto_id))}
                    </span>
                    <button
                      type="button"
                      className="neg-quitar"
                      onClick={() => setLineas((actual) => actual.filter((_, j) => j !== i))}
                      aria-label={`Quitar ${l.descripcion}`}
                    >
                      ×
                    </button>
                  </div>
                ))}

                {/*
                  Con dos monedas adentro no se muestra ningún total: el único
                  que se podría dibujar sería la suma de guaraníes con dólares,
                  y ese número no existe. Se dice el problema en su lugar.
                */}
                {mezclaMonedas ? (
                  <p className="neg-error" role="alert">
                    {avisoMonedasMezcladas(monedaDocumento.monedas)}
                  </p>
                ) : (
                  <div className="neg-total">
                    <span>IVA incluido {formatearMonto(totales.iva_total, moneda)}</span>
                    <strong>{formatearMonto(totales.total, moneda)}</strong>
                  </div>
                )}
              </div>
            )}

            {editandoId && (
              <input
                className="neg-input"
                placeholder="¿Qué corregiste? (obligatorio)"
                value={motivoEdicion}
                maxLength={500}
                onChange={(e) => {
                  setMotivoEdicion(e.target.value);
                  if (error) setError("");
                }}
              />
            )}

            {error && <p className="neg-error" role="alert">{error}</p>}

            <div className="chip-row" style={{ marginTop: 12 }}>
              <button
                type="button"
                className="reco-btn"
                disabled={lineas.length === 0 || guardando || mezclaMonedas}
                onClick={registrar}
              >
                {guardando ? "Guardando…" : editandoId ? "Guardar cambios" : "Registrar venta"}
              </button>
              <button type="button" className="chip" onClick={cerrarFormulario}>
                Cancelar
              </button>
            </div>
        </div>
      )}

      {/*
        Solo aparece si hay algo que mostrar: para quien nunca vende de más,
        un aviso fijo es ruido, no información.
      */}
      {sobrepedidos.length > 0 && (
        <div className="neg-banner" role="status">
          <span className="neg-pill is-av">Sobrepedido</span>
          <span>
            {sobrepedidos.map((p, i) => (
              <span key={p.id}>
                {i > 0 && " · "}
                Vendiste {Math.abs(p.stock_actual)} <strong>{p.nombre}</strong> más de lo que tenías en stock
              </span>
            ))}
            .
          </span>
        </div>
      )}

      {ventasVisibles.length === 0 ? (
        <div className="card">
          <p className="empty-note">
            {ventas.length === 0
              ? "Todavía no cargaste ninguna venta."
              : "Todas tus ventas de este período están anuladas."}
          </p>
        </div>
      ) : (
        <div className="neg-tabla" role="table" aria-label="Ventas">
          <div className="neg-tabla-scroll">
            <div className="neg-tabla-fila neg-tabla-cab es-ventas" role="row">
              <span>Fecha</span>
              <span>Cliente</span>
              <span>Qué</span>
              <span className="n">Total</span>
              <span>Estado</span>
              <span className="n">Acciones</span>
            </div>

            {ventasVisibles.map((v) => {
              /*
               * Una venta anulada tiene que VERSE anulada. Ver el comentario
               * largo en `negocio/Compras.tsx`: anular borra el movimiento, así
               * que la fila volvía a ofrecer "Cobrar" y parecía que el botón no
               * había hecho nada. Solo se ve cuando la persona pidió ver las
               * anuladas.
               */
              const anulada = v.estado === "anulada";
              const estado = estadoDeVenta(v, hoy);

              return (
                <div className={`neg-tabla-fila es-ventas${anulada ? " is-anulada" : ""}`} role="row" key={v.id}>
                  <span className="neg-tabla-fecha">{diaMes(v.fecha)}</span>
                  <span className="neg-tabla-principal">
                    {v.contacto?.nombre ?? "Consumidor final"}
                    <small>{v.condicion === "credito" ? "Crédito" : "Contado"}</small>
                  </span>
                  <span className="neg-tabla-sec">{loVendido(v.items)}</span>
                  <span className="n neg-tabla-monto">{formatearMonto(v.total, v.moneda)}</span>
                  <span>
                    <span className={`neg-pill is-${estado.tono}`}>{estado.texto}</span>
                  </span>

                  <div className="neg-tabla-acciones">
                    {!anulada && (
                      <>
                        {!v.movimiento_id && (
                          <Confirmar
                            etiqueta="Cobrar"
                            clase="chip is-primario"
                            consecuencia={
                              `Se registra un ingreso de ${formatearMonto(v.total, v.moneda)} en tu panel, ` +
                              "con la fecha de hoy. Si te equivocaste de venta, se corrige anulándola."
                            }
                            confirmar="Sí, cobrar"
                            onConfirmar={() => void cobrar(v)}
                          />
                        )}

                        <Facturar ventaId={v.id} />

                        <button
                          type="button"
                          className="chip"
                          aria-expanded={masAbiertoId === v.id}
                          aria-label="Más acciones"
                          onClick={() => setMasAbiertoId((actual) => (actual === v.id ? null : v.id))}
                        >
                          <MoreHorizontal size={13} />
                        </button>
                      </>
                    )}
                  </div>

                  {/*
                    Corregir, corregir el costo y anular: lo que se usa cuando
                    algo se cargó mal, que no es lo normal. A un clic, debajo de
                    la fila, y no compitiendo con Cobrar en cada renglón.

                    El costo se corrige en la venta y no sólo en el producto
                    porque el de una venta ya hecha quedó congelado: arreglar la
                    ficha no arregla el margen de lo que ya se vendió.
                  */}
                  {masAbiertoId === v.id && !anulada && (
                    <div className="neg-tabla-mas">
                      <button type="button" className="chip" onClick={() => editar(v)}>
                        <Pencil size={11} style={{ display: "inline", marginRight: 3, verticalAlign: -1 }} />
                        Corregir venta
                      </button>
                      <CorregirCosto
                        modo="venta"
                        etiqueta="Corregir costo"
                        documentoId={v.id}
                        moneda={v.moneda}
                        items={v.items ?? []}
                        onCorregido={onCambio}
                      />
                      <Anular recurso="ventas" id={v.id} onAnulado={onCambio} />
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </>
  );
}

/** El estado de una venta en una palabra, con el color de lo que pide. */
function estadoDeVenta(v: Venta, hoy: string): { texto: string; tono: "ok" | "mal" | "av" | "neutro" } {
  if (v.estado === "anulada") return { texto: "Anulada", tono: "neutro" };
  if (v.movimiento_id) return { texto: "Cobrada", tono: "ok" };
  if (v.vence_el && v.vence_el < hoy) return { texto: `Venció el ${diaMes(v.vence_el)}`, tono: "mal" };
  if (v.vence_el) return { texto: `Vence el ${diaMes(v.vence_el)}`, tono: "av" };
  return { texto: "Por cobrar", tono: "av" };
}

/**
 * Emitir el comprobante de una venta.
 *
 * Dice "comprobante" y no "factura" mientras el documento no esté aprobado por
 * SIFEN. La diferencia no es de vocabulario: llamar factura a un borrador mete
 * al usuario en un problema con la SET, y el que aprieta el botón confía en que
 * el sistema no le mienta sobre eso.
 */
function Facturar({ ventaId }: { ventaId: string }) {
  const [estado, setEstado] = useState<"listo" | "emitiendo" | "hecho" | "sin-modulo" | "error">(
    "listo",
  );
  const [url, setUrl] = useState("");
  const [mensaje, setMensaje] = useState("");

  async function emitir() {
    setEstado("emitiendo");

    try {
      const respuesta = await fetch("/api/facturacion/emitir", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ venta_id: ventaId }),
      });

      if (respuesta.status === 403) {
        setEstado("sin-modulo");
        return;
      }

      const resultado = await respuesta.json().catch(() => null);

      if (!respuesta.ok) {
        setMensaje(resultado?.error || "No se pudo emitir el comprobante.");
        setEstado("error");
        return;
      }

      setUrl(resultado?.comprobante_url ?? "");
      setMensaje(resultado?.numero ?? "");
      setEstado("hecho");
    } catch (err) {
      console.error("No se pudo emitir el comprobante:", err);
      setEstado("error");
    }
  }

  if (estado === "sin-modulo") return <span className="neg-estado">sin facturación</span>;

  if (estado === "hecho") {
    return url ? (
      <a className="chip" href={url} rel="noopener noreferrer">
        {mensaje || "Comprobante"}
      </a>
    ) : (
      <span className="neg-estado is-ok">{mensaje}</span>
    );
  }

  if (estado === "error") return <span className="neg-estado is-mal">{mensaje}</span>;

  /*
    Emitir quema un número correlativo. Ese número no se puede devolver: el
    siguiente comprobante saldrá con el que sigue, y el hueco queda. Por eso
    esta acción confirma aunque el papel todavía sea un borrador interno.
  */
  return (
    <Confirmar
      etiqueta="Comprobante"
      consecuencia={
        "Se emite el comprobante de esta venta y se usa el próximo número de tu " +
        "numeración, que no se puede devolver. Sale rotulado como borrador: todavía " +
        "no está firmado ni aprobado por la SET."
      }
      confirmar="Sí, emitir"
      onConfirmar={() => void emitir()}
      ocupado={estado === "emitiendo"}
      ocupadoTexto="Emitiendo…"
    />
  );
}

/* ============================================================
   PRODUCTOS
   ============================================================ */

function Productos({
  productos,
  diasRestantes,
  onCambio,
}: {
  productos: Producto[];
  /** Cuántos días alcanza el stock al ritmo de venta, de los que se acaban pronto. */
  diasRestantes: Map<string, number>;
  onCambio: () => void;
}) {
  /** `null`: lo decide si hay catálogo o no. Con catálogo, cerrados hasta que se pidan. */
  const [formularioAbierto, setFormularioAbierto] = useState<boolean | null>(null);
  const [importarAbierto, setImportarAbierto] = useState<boolean | null>(null);
  const [nombre, setNombre] = useState("");
  const [precio, setPrecio] = useState("");
  const [mayorista, setMayorista] = useState("");
  const [costo, setCosto] = useState("");
  const [iva, setIva] = useState<TasaIva>(10);
  const [controlaStock, setControlaStock] = useState(false);
  const [stock, setStock] = useState("");
  const [categoriaNueva, setCategoriaNueva] = useState("");
  const [marcaNueva, setMarcaNueva] = useState("");
  /*
   * Talles o variantes, separados por coma ("S, M, L"). Con esto lleno, el
   * "Nombre" es la base ("Conjunto verde oliva") y se crea una fila por
   * variante, cada una nombrada "base + variante" -- la misma forma que el
   * resolver del chat ya sabe leer desde la v156/v157 (busca sin el talle,
   * lo usa para descartar). No hace falta ninguna columna nueva para esto.
   */
  const [variantes, setVariantes] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  /*
   * Buscar, filtrar y ordenar (05/10/2026). Una tienda con cien productos no
   * se recorre de arriba abajo: se busca. El orden por defecto es de la A a la
   * Z, que es como la persona espera encontrar un nombre en una lista.
   */
  const [busqueda, setBusqueda] = useState("");
  const [categoria, setCategoria] = useState("");
  const [orden, setOrden] = useState<"az" | "za" | "precio" | "stock">("az");

  const categorias = useMemo(
    () =>
      [...new Set(productos.map((p) => p.categoria?.trim()).filter((c): c is string => !!c))].sort((a, b) =>
        a.localeCompare(b, "es"),
      ),
    [productos],
  );

  const marcas = useMemo(
    () =>
      [...new Set(productos.map((p) => p.marca?.trim()).filter((m): m is string => !!m))].sort((a, b) =>
        a.localeCompare(b, "es"),
      ),
    [productos],
  );

  const visibles = useMemo(() => {
    const q = busqueda
      .trim()
      .toLocaleLowerCase("es")
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "");
    const plano = (t: string | null | undefined) =>
      (t ?? "").toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    const lista = productos.filter(
      (p) =>
        (!categoria || (p.categoria ?? "") === categoria) &&
        (!q || plano(p.nombre).includes(q) || plano(p.categoria).includes(q) || plano(p.codigo).includes(q)),
    );
    const porNombre = (a: Producto, b: Producto) => a.nombre.localeCompare(b.nombre, "es");
    return lista.sort((a, b) => {
      if (orden === "za") return -porNombre(a, b);
      if (orden === "precio") return a.precio_venta - b.precio_venta || porNombre(a, b);
      if (orden === "stock") {
        const sa = a.controla_stock ? a.stock_actual : Number.POSITIVE_INFINITY;
        const sb = b.controla_stock ? b.stock_actual : Number.POSITIVE_INFINITY;
        return sa - sb || porNombre(a, b);
      }
      return porNombre(a, b);
    });
  }, [productos, busqueda, categoria, orden]);

  /*
   * El margen se calcula mientras escribe, no después.
   *
   * Es el único momento en que sirve: quien está poniendo el precio todavía
   * puede cambiarlo. Verlo recién en un informe, tres semanas más tarde, es
   * enterarse de que se estuvo vendiendo a pérdida.
   */
  const margen = calcularMargen({
    costo: costo.trim() === "" ? null : Number(costo),
    precio_venta: Number(precio) || 0,
    iva,
  });

  /** Qué nombres van a salir, para que se vea antes de guardar y no después. */
  const variantesLista = useMemo(
    () =>
      variantes
        .split(",")
        .map((v) => v.trim())
        .filter((v) => v.length > 0),
    [variantes],
  );

  async function guardar() {
    if (!nombre.trim() || guardando) return;

    setGuardando(true);
    setError("");

    try {
      const listaVariantes = variantes
        .split(",")
        .map((v) => v.trim())
        .filter((v) => v.length > 0);

      const respuesta = await fetch("/api/erp/productos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre,
          precio_venta: Number(precio) || 0,
          // Vacío es null, no cero: un mayorista en cero se mostraría como
          // "gratis al por mayor" en el catálogo, que es falso.
          precio_mayorista: mayorista.trim() === "" ? null : Number(mayorista),
          // Vacío es null, no cero: un costo en cero mostraría 100% de
          // margen en todo producto nuevo, que es un número precioso y falso.
          costo: costo.trim() === "" ? null : Number(costo),
          iva,
          categoria: categoriaNueva.trim(),
          marca: marcaNueva.trim(),
          controla_stock: controlaStock,
          stock_actual: Number(stock) || 0,
          ...(listaVariantes.length > 0 ? { variantes: listaVariantes } : {}),
        }),
      });

      const resultado = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(resultado?.error || "No se pudo guardar.");

      setNombre("");
      setPrecio("");
      setMayorista("");
      setCosto("");
      setStock("");
      setCategoriaNueva("");
      setMarcaNueva("");
      setVariantes("");
      setFormularioAbierto(null);
      onCambio();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar.");
    } finally {
      setGuardando(false);
    }
  }

  /*
   * Dos puertas arriba —cargar uno o traer la planilla— y el catálogo como
   * tabla. Quien llega sin productos las ve abiertas: tiene su catálogo en una
   * planilla, no en la cabeza, y ofrecerle primero cargar de a uno es hacerle
   * empezar por el camino largo.
   */
  const vacio = productos.length === 0;
  const verFormulario = formularioAbierto ?? vacio;
  const verImportar = importarAbierto ?? vacio;

  return (
    <>
      <div className="neg-barra">
        <div className="neg-barra-izq">
          <button type="button" className="btn-pri" onClick={() => setFormularioAbierto(!verFormulario)}>
            <Plus size={14} /> Nuevo producto o servicio
          </button>
          <button type="button" className="btn-sec" onClick={() => setImportarAbierto(!verImportar)}>
            Traer desde una planilla
          </button>
        </div>
      </div>

      {verImportar && <ImportarProductos onImportado={onCambio} />}

      {verFormulario && (
      <div className="card">
        <div className="card-title">Nuevo producto o servicio</div>
        <div className="card-sub">El precio va como se lo decís al cliente: con IVA adentro. Si cargás el costo, EOS te dice el margen antes de guardar.</div>

        <div className="neg-form">
          <input
            className="neg-input"
            placeholder="Nombre"
            value={nombre}
            maxLength={200}
            onChange={(e) => setNombre(e.target.value)}
          />
          <input
            className="neg-input"
            placeholder="Talles o variantes (opcional)"
            title='Separados por coma: "S, M, L". Crea un producto por cada uno, con este nombre más la variante'
            aria-label="Talles o variantes"
            value={variantes}
            maxLength={200}
            onChange={(e) => setVariantes(e.target.value)}
          />
          <input
            className="neg-input"
            placeholder="Precio final"
            inputMode="numeric"
            value={precio}
            onChange={(e) => setPrecio(e.target.value.replace(/[^\d]/g, ""))}
          />
          <input
            className="neg-input"
            placeholder="Mayorista (opcional)"
            title="Precio al por mayor, con IVA incluido. Solo para mostrarlo en el catálogo"
            inputMode="numeric"
            value={mayorista}
            onChange={(e) => setMayorista(e.target.value.replace(/[^\d]/g, ""))}
          />
          <input
            className="neg-input"
            placeholder="Costo (opcional)"
            inputMode="numeric"
            value={costo}
            onChange={(e) => setCosto(e.target.value.replace(/[^\d]/g, ""))}
          />
          <input
            className="neg-input"
            placeholder="Categoría (opcional)"
            aria-label="Categoría"
            list="categorias-catalogo"
            value={categoriaNueva}
            maxLength={60}
            onChange={(e) => setCategoriaNueva(e.target.value)}
          />
          <input
            className="neg-input"
            placeholder="Marca (opcional)"
            aria-label="Marca"
            list="marcas-catalogo"
            value={marcaNueva}
            maxLength={60}
            onChange={(e) => setMarcaNueva(e.target.value)}
          />
          <select
            className="neg-input"
            value={iva}
            onChange={(e) => setIva(tasaValida(Number(e.target.value)))}
          >
            <option value={10}>IVA 10%</option>
            <option value={5}>IVA 5%</option>
            <option value={0}>Exenta</option>
          </select>
          <label className="neg-check">
            <input
              type="checkbox"
              checked={controlaStock}
              onChange={(e) => setControlaStock(e.target.checked)}
            />
            Llevar stock
          </label>
          {controlaStock && (
            <input
              className="neg-input"
              placeholder="Stock inicial"
              inputMode="numeric"
              value={stock}
              onChange={(e) => setStock(e.target.value.replace(/[^\d]/g, ""))}
            />
          )}
        </div>

        {variantesLista.length > 0 && nombre.trim() && (
          <p className="card-sub" style={{ marginTop: 6 }}>
            Se van a crear {variantesLista.length} productos:{" "}
            {variantesLista.map((v) => `${nombre.trim()} ${v}`).join(", ")}
          </p>
        )}

        {Number(precio) > 0 && (
          <p className={`fila-margen${margen.conocido && margen.pierde ? " is-perdida" : ""}`}>
            {textoMargen(margen)}
            {margen.conocido && (
              <span className="fila-margen-detalle">
                {" · "}
                {margen.pierde ? "perdés" : "ganás"}{" "}
                {formatearMonto(Math.abs(margen.ganancia), "PYG")} por unidad
              </span>
            )}
          </p>
        )}

        {error && <p className="neg-error" role="alert">{error}</p>}

        <div className="chip-row" style={{ marginTop: 12, marginBottom: 0 }}>
          <button type="button" className="btn-pri" disabled={guardando} onClick={guardar}>
            {guardando ? "Guardando…" : "Guardar"}
          </button>
          {!vacio && (
            <button type="button" className="chip" onClick={() => setFormularioAbierto(false)}>
              Cancelar
            </button>
          )}
        </div>
      </div>
      )}

      <datalist id="categorias-catalogo">
        {categorias.map((c) => (
          <option key={c} value={c} />
        ))}
      </datalist>

      <datalist id="marcas-catalogo">
        {marcas.map((m) => (
          <option key={m} value={m} />
        ))}
      </datalist>

      {!vacio && (
        <div className="cat-herramientas">
          <label className="cat-buscar">
            <Search size={15} aria-hidden="true" />
            <input
              type="search"
              placeholder="Buscar por nombre, categoría o código"
              aria-label="Buscar productos"
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
          </label>
          {categorias.length > 0 && (
            <select
              className="neg-input cat-select"
              aria-label="Filtrar por categoría"
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
            >
              <option value="">Todas las categorías</option>
              {categorias.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
          <select
            className="neg-input cat-select"
            aria-label="Ordenar"
            value={orden}
            onChange={(e) => setOrden(e.target.value as typeof orden)}
          >
            <option value="az">Nombre, A → Z</option>
            <option value="za">Nombre, Z → A</option>
            <option value="precio">Precio, menor primero</option>
            <option value="stock">Menos stock primero</option>
          </select>
        </div>
      )}

      {vacio ? (
        <div className="card">
          <p className="empty-note">Todavía no cargaste productos.</p>
        </div>
      ) : visibles.length === 0 ? (
        <div className="card">
          <p className="empty-note">
            Ningún producto coincide con {busqueda.trim() ? `«${busqueda.trim()}»` : "ese filtro"}.
          </p>
          <button
            type="button"
            className="chip"
            onClick={() => {
              setBusqueda("");
              setCategoria("");
            }}
          >
            Ver todos
          </button>
        </div>
      ) : (
        <div className="neg-tabla" role="table" aria-label="Tu catálogo">
          <div className="neg-tabla-scroll">
            <div className="neg-tabla-fila neg-tabla-cab es-productos" role="row">
              <span>Producto</span>
              <span className="n">Precio</span>
              <span className="n">Margen</span>
              <span className="n">Stock</span>
              <span>Te alcanza</span>
              <span className="n">Acciones</span>
            </div>
            {visibles.map((p) => (
              <FilaProducto key={p.id} producto={p} diasRestantes={diasRestantes.get(p.id)} onCambio={onCambio} />
            ))}
          </div>
        </div>
      )}
    </>
  );
}
