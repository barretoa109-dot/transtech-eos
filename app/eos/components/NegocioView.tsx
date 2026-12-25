"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
} from "lucide-react";
import { useTranslations } from "use-intl";
import { formatearMonto } from "@/lib/finanzas/formato";
import { useEscape } from "./useEscape";
import { calcularVenta, tasaValida, type LineaVenta, type TasaIva } from "@/lib/erp/impuestos";
import { avisoMonedasMezcladas, monedaDelDocumento } from "@/lib/erp/moneda-documento";
import { calcularMargen, textoMargen } from "@/lib/erp/margen";
import Compras from "./negocio/Compras";
import Cartera from "./negocio/Cartera";
import { diaMes, hoyIso } from "./negocio/fecha";
import Pronostico from "./negocio/Pronostico";
import Inventario from "./negocio/Inventario";
import ResultadoView from "./negocio/Resultado";
import Rentabilidad from "./negocio/Rentabilidad";
import Confirmar from "./negocio/Confirmar";
import Anular from "./negocio/Anular";
import FilaProducto from "./negocio/FilaProducto";
import CorregirCosto from "./negocio/CorregirCosto";
import ImportarProductos from "./negocio/ImportarProductos";
import type { Contacto, Producto } from "./negocio/tipos";
import { useNegocio, type Venta, type VentaItem } from "./negocio/useNegocio";
import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";
import CasillaMonto from "./regional/CasillaMonto";
import { AVISO_ILEGIBLE, hayIlegible } from "@/lib/regional/casilla";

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
 * sección (`CRMView.tsx`); acá quedan solo las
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
  | "inventario";

type NegocioViewProps = {
  /** Qué parte mostrar. La elige la sección, que también dibuja el título y las pestañas. */
  parte: Pestania;
  /** Hallazgos, indicadores y el puntaje. Los arma la página. */
  indicadores?: ReactNode;
};

export default function NegocioView({ parte, indicadores }: NegocioViewProps) {
  const { contactos, productos, ventas, sinModulo, error, cargando, diasRestantes, cargar, reintentar } = useNegocio();

  if (sinModulo) {
    return (
      <>
        <SinGestion />
        {/* Los indicadores y el puntaje no dependen del módulo de gestión. */}
        {parte === "indicadores" && indicadores}
      </>
    );
  }

  if (error) return <NegocioSinLeer error={error} onReintentar={reintentar} />;
  if (cargando) return <p className="empty-note">Cargando tu negocio…</p>;

  const alCambiar = () => void cargar();

  switch (parte) {
    case "indicadores":
      return indicadores ?? <p className="empty-note">No hay indicadores para mostrar.</p>;
    case "ventas":
      return <Ventas ventas={ventas} contactos={contactos} productos={productos} onCambio={alCambiar} />;
    case "compras":
      return <Compras contactos={contactos} productos={productos} onCambio={alCambiar} />;
    case "cobrar":
    case "pagar":
      return <Cartera key={parte} tipo={parte} onCambio={alCambiar} />;
    case "pronostico":
      return <Pronostico />;
    case "inventario":
      return <Inventario />;
    case "resultado":
      return <ResultadoView />;
    case "rentabilidad":
      return <Rentabilidad productos={productos} />;
    case "productos":
      return <Productos productos={productos} diasRestantes={diasRestantes} onCambio={alCambiar} />;
  }
}

/** El módulo de gestión no está contratado: no es un error, es una invitación. */
export function SinGestion() {
  const t = useTranslations("marco.modulo");
  return (
    <div className="card">
      <div className="card-title">{t("sin_titulo")}</div>
      <p className="prose">
        {t("sin_ayuda")}
      </p>
      <SoloEnWeb>
        <a className="reco-btn" href="/planes" style={{ display: "inline-flex", marginTop: 12 }}>
          {t("sumar")}
        </a>
      </SoloEnWeb>
    </div>
  );
}

export function NegocioSinLeer({ error, onReintentar }: { error: string; onReintentar: () => void }) {
  const t = useTranslations("marco.modulo");
  return (
    <div className="neg-load-error" role="alert">
      <AlertTriangle size={18} />
      <div>
        <strong>{t("sin_leer")}</strong>
        <p>{error}</p>
        <button type="button" className="chip" onClick={onReintentar}>
          {t("reintentar")}
        </button>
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
  // Con dos monedas mezcladas no hay total: se calcula con centavos para que
  // cada línea se vea bien en la suya.
  const monedaDeLaCuenta = mezclaMonedas ? "USD" : moneda;
  const totales = useMemo(() => calcularVenta(lineas, monedaDeLaCuenta), [lineas, monedaDeLaCuenta]);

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
    if (lineas.some((l) => !Number.isFinite(l.precio_unitario))) {
      setError(AVISO_ILEGIBLE);
      return;
    }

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
                    <CasillaMonto
                      className="neg-input neg-cantidad"
                      placeholder="Precio"
                      moneda={monedaDeLinea(lineas[i]?.producto_id)}
                      valor={lineas[i].precio_unitario === 0 ? "" : String(lineas[i].precio_unitario)}
                      onValor={(v) =>
                        setLineas((actual) =>
                          actual.map((linea, j) =>
                            j === i
                              ? {
                                  ...linea,
                                  precio_unitario: v === "" ? 0 : Number(v),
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
    moneda: "PYG",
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
    if (hayIlegible(precio, mayorista, costo)) {
      setError(AVISO_ILEGIBLE);
      return;
    }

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
          <CasillaMonto
            className="neg-input"
            placeholder="Precio final"
            moneda="PYG"
            valor={precio}
            onValor={setPrecio}
          />
          <CasillaMonto
            className="neg-input"
            placeholder="Mayorista (opcional)"
            title="Precio al por mayor, con IVA incluido. Solo para mostrarlo en el catálogo"
            moneda="PYG"
            valor={mayorista}
            onValor={setMayorista}
          />
          <CasillaMonto
            className="neg-input"
            placeholder="Costo (opcional)"
            moneda="PYG"
            valor={costo}
            onValor={setCosto}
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
