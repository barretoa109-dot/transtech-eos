"use client";

import { useMemo, useState, type ReactNode } from "react";
import {
  AlertTriangle,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
} from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import { enumerar } from "@/lib/regional/idiomas";
import { leerCasilla, MontoIlegible } from "@/lib/regional/formato";
import { useEscape } from "./useEscape";
import { calcularVenta, tasaValida, type LineaVenta, type TasaIva } from "@/lib/erp/impuestos";
import { monedaDelDocumento } from "@/lib/erp/moneda-documento";
import { calcularMargen } from "@/lib/erp/margen";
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
import { useMargen } from "./negocio/useMargen";
import { useItems } from "./negocio/useItems";
import { useNegocio, type Venta } from "./negocio/useNegocio";
import { useFormato } from "./regional/ProveedorRegional";
import TextosDeSeccion from "./regional/TextosDeSeccion";
import { useErrores } from "./regional/useErrores";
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

export default function NegocioView(props: NegocioViewProps) {
  return (
    <TextosDeSeccion archivo="negocio">
      <Negocio {...props} />
    </TextosDeSeccion>
  );
}

function Negocio({ parte, indicadores }: NegocioViewProps) {
  const t = useTranslations("negocio");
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
  if (cargando) return <p className="empty-note">{t("cargando")}</p>;

  const alCambiar = () => void cargar();

  switch (parte) {
    case "indicadores":
      return indicadores ?? <p className="empty-note">{t("sin_indicadores")}</p>;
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

type LineaEnEdicion = LineaVenta & {
  producto_id: string | null;
  /** El precio como está escrito en la casilla; `precio_unitario` es lo que se entendió. */
  precio_texto: string;
};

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
  const t = useTranslations("negocio");
  const tc = useTranslations("common.acciones");
  const idioma = useLocale();
  const formato = useFormato();
  const { dinero } = formato;
  const { deGuardado, delServidor } = useErrores();
  // La venta se nombra por lo que salió del estante y no por el cliente: en un
  // mostrador serían cuatro filas seguidas que dicen "Consumidor final".
  const loVendido = useItems("ventas.sin_detalle");
  const estadoDeVenta = useEstadoDeVenta();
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
          precio_texto: formato.paraEditar(producto.precio_venta, producto.moneda),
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
          precio_texto: formato.paraEditar(item.precio_unitario, venta.moneda),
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
      setError(t("mezcla", { monedas: enumerar(monedaDocumento.monedas, idioma) }));
      return;
    }

    if (editandoId && motivoEdicion.trim().length < 3) {
      setError(t("comun.falta_motivo"));
      return;
    }

    setGuardando(true);
    setError("");

    try {
      const items = lineas.map((l) => ({
        producto_id: l.producto_id,
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        // Un precio que no se entiende frena acá: nunca se registra como cero.
        precio_unitario: leerCasilla(formato, l.precio_texto, monedaDeLinea(l.producto_id)) ?? 0,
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
        setError(delServidor(resultado?.error, t(editandoId ? "ventas.no_edito" : "ventas.no_registro")));
        return;
      }

      cerrarFormulario();
      onCambio();
    } catch (err) {
      setError(
        err instanceof MontoIlegible ? deGuardado(err) : t(editandoId ? "ventas.no_edito" : "ventas.no_registro"),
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
            <Plus size={14} /> {t("ventas.nueva")}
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
            {t("comun.anuladas", { viendo: verAnuladas ? "si" : "no", cantidad: String(anuladas.length) })}
          </button>
        )}
      </div>

      {productos.length === 0 && (
        <div className="card">
          <div className="card-title">{t("ventas.cargar")}</div>
          <p className="empty-note">
            {t("ventas.falta_producto")}
          </p>
        </div>
      )}

      {abierto && (
        <div className="card">
          <div className="card-title">{editandoId ? t("ventas.corregir") : t("ventas.cargar")}</div>
            <div className="field-row">
              <span className="field-label">{t("ventas.cliente")}</span>
              <select
                className="neg-input"
                value={contactoId}
                onChange={(e) => setContactoId(e.target.value)}
              >
                <option value="">{t("comun.consumidor")}</option>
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
                {t("comun.condicion")}
                <span className="field-hint">
                  {t("ventas.credito_ayuda")}
                </span>
              </span>
              <select
                className="neg-input"
                value={condicion}
                onChange={(e) => setCondicion(e.target.value === "credito" ? "credito" : "contado")}
              >
                <option value="contado">{t("comun.contado")}</option>
                <option value="credito">{t("comun.credito")}</option>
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
                  {t("comun.vence_el")}
                  <span className="field-hint">
                    {editandoId
                      ? t("ventas.vence_conserva")
                      : t("ventas.vence_opcional")}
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
                  <span>{dinero(p.precio_venta, p.moneda)}</span>
                </button>
              ))}
            </div>

            {lineas.length > 0 && (
              <div className="neg-lineas">
                {totales.lineas.map((l, i) => (
                  <div className="neg-linea" key={`${l.descripcion}-${i}`}>
                    <span className="neg-linea-nombre"><small>{t("comun.producto")}</small>{l.descripcion}</span>
                    <label className="neg-linea-control"><small>{t("comun.cantidad")}</small>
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
                    <label className="neg-linea-control"><small>{t("comun.precio_unitario")}</small>
                    <input
                      className="neg-input neg-cantidad"
                      inputMode="decimal"
                      placeholder={t("comun.precio")}
                      value={lineas[i].precio_texto}
                      onChange={(e) =>
                        setLineas((actual) =>
                          actual.map((linea, j) =>
                            j === i
                              ? {
                                  ...linea,
                                  precio_texto: e.target.value,
                                  precio_unitario:
                                    formato.leerDinero(e.target.value, monedaDeLinea(linea.producto_id)) ?? 0,
                                }
                              : linea,
                          ),
                        )
                      }
                    /></label>
                    <span className="neg-linea-total">
                      {dinero(l.total, monedaDeLinea(lineas[i]?.producto_id))}
                    </span>
                    <button
                      type="button"
                      className="neg-quitar"
                      onClick={() => setLineas((actual) => actual.filter((_, j) => j !== i))}
                      aria-label={t("comun.quitar", { nombre: l.descripcion })}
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
                    {t("mezcla", { monedas: enumerar(monedaDocumento.monedas, idioma) })}
                  </p>
                ) : (
                  <div className="neg-total">
                    <span>{t("comun.iva_incluido", { monto: dinero(totales.iva_total, moneda) })}</span>
                    <strong>{dinero(totales.total, moneda)}</strong>
                  </div>
                )}
              </div>
            )}

            {editandoId && (
              <input
                className="neg-input"
                placeholder={t("comun.que_corregiste")}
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
                {guardando ? tc("guardando") : editandoId ? t("comun.guardar_cambios") : t("ventas.registrar")}
              </button>
              <button type="button" className="chip" onClick={cerrarFormulario}>
                {tc("cancelar")}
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
          <span className="neg-pill is-av">{t("ventas.sobrepedido")}</span>
          <span>
            {sobrepedidos.map((p, i) => (
              <span key={p.id}>
                {i > 0 && " · "}
                {t.rich("ventas.vendiste_de_mas", {
                  b: (x) => <strong>{x}</strong>,
                  cantidad: formato.numero(Math.abs(p.stock_actual), 3),
                  nombre: p.nombre,
                })}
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
              ? t("ventas.ninguna")
              : t("ventas.todas_anuladas")}
          </p>
        </div>
      ) : (
        <div className="neg-tabla" role="table" aria-label={t("ventas.titulo")}>
          <div className="neg-tabla-scroll">
            <div className="neg-tabla-fila neg-tabla-cab es-ventas" role="row">
              <span>{t("comun.fecha")}</span>
              <span>{t("ventas.cliente")}</span>
              <span>{t("ventas.que")}</span>
              <span className="n">{t("comun.total")}</span>
              <span>{t("comun.estado")}</span>
              <span className="n">{t("comun.acciones")}</span>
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
                  <span className="neg-tabla-fecha">{diaMes(v.fecha, idioma)}</span>
                  <span className="neg-tabla-principal">
                    {v.contacto?.nombre ?? t("comun.consumidor")}
                    <small>{v.condicion === "credito" ? t("comun.credito") : t("comun.contado")}</small>
                  </span>
                  <span className="neg-tabla-sec">{loVendido(v.items)}</span>
                  <span className="n neg-tabla-monto">{dinero(v.total, v.moneda)}</span>
                  <span>
                    <span className={`neg-pill is-${estado.tono}`}>{estado.texto}</span>
                  </span>

                  <div className="neg-tabla-acciones">
                    {!anulada && (
                      <>
                        {!v.movimiento_id && (
                          <Confirmar
                            etiqueta={t("ventas.cobrar")}
                            clase="chip is-primario"
                            consecuencia={t("ventas.cobrar_que_pasa", { monto: dinero(v.total, v.moneda) })}
                            confirmar={t("ventas.cobrar_si")}
                            onConfirmar={() => void cobrar(v)}
                          />
                        )}

                        <Facturar ventaId={v.id} />

                        <button
                          type="button"
                          className="chip"
                          aria-expanded={masAbiertoId === v.id}
                          aria-label={t("comun.cancelar_mas")}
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
                        {t("ventas.corregir")}
                      </button>
                      <CorregirCosto
                        modo="venta"
                        etiqueta={t("comun.corregir_costo")}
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
function useEstadoDeVenta() {
  const t = useTranslations("negocio");
  const idioma = useLocale();

  return (v: Venta, hoy: string): { texto: string; tono: "ok" | "mal" | "av" | "neutro" } => {
    if (v.estado === "anulada") return { texto: t("comun.anulada"), tono: "neutro" };
    if (v.movimiento_id) return { texto: t("ventas.cobrada"), tono: "ok" };
    if (!v.vence_el) return { texto: t("ventas.por_cobrar"), tono: "av" };
    const fecha = diaMes(v.vence_el, idioma);
    return v.vence_el < hoy
      ? { texto: t("comun.vencio", { fecha }), tono: "mal" }
      : { texto: t("comun.vence", { fecha }), tono: "av" };
  };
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
  const t = useTranslations("negocio.comprobante");
  const { delServidor } = useErrores();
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
        setMensaje(delServidor(resultado?.error, t("no_emitio")));
        setEstado("error");
        return;
      }

      setUrl(resultado?.comprobante_url ?? "");
      setMensaje(resultado?.numero ?? "");
      setEstado("hecho");
    } catch (err) {
      console.error("No se pudo emitir el comprobante:", err);
      setMensaje(t("no_emitio"));
      setEstado("error");
    }
  }

  if (estado === "sin-modulo") return <span className="neg-estado">{t("sin_facturacion")}</span>;

  if (estado === "hecho") {
    return url ? (
      <a className="chip" href={url} rel="noopener noreferrer">
        {mensaje || t("nombre")}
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
      etiqueta={t("nombre")}
      consecuencia={t("que_pasa")}
      confirmar={t("si")}
      onConfirmar={() => void emitir()}
      ocupado={estado === "emitiendo"}
      ocupadoTexto={t("emitiendo")}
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
  const t = useTranslations("negocio");
  const tc = useTranslations("common.acciones");
  const formato = useFormato();
  const { deGuardado, delServidor } = useErrores();
  const textoDeMargen = useMargen();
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
    // Los productos nuevos se crean en guaraníes.
    costo: formato.leerDinero(costo, "PYG"),
    precio_venta: formato.leerDinero(precio, "PYG"),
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
          precio_venta: leerCasilla(formato, precio, "PYG") ?? 0,
          // Vacío es null, no cero: un mayorista en cero se mostraría como
          // "gratis al por mayor" en el catálogo, que es falso.
          precio_mayorista: leerCasilla(formato, mayorista, "PYG"),
          // Vacío es null, no cero: un costo en cero mostraría 100% de
          // margen en todo producto nuevo, que es un número precioso y falso.
          costo: leerCasilla(formato, costo, "PYG"),
          iva,
          categoria: categoriaNueva.trim(),
          marca: marcaNueva.trim(),
          controla_stock: controlaStock,
          stock_actual: Number(stock) || 0,
          ...(listaVariantes.length > 0 ? { variantes: listaVariantes } : {}),
        }),
      });

      const resultado = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(delServidor(resultado?.error, deGuardado(null)));
        return;
      }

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
      setError(deGuardado(err));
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
            <Plus size={14} /> {t("catalogo.nuevo")}
          </button>
          <button type="button" className="btn-sec" onClick={() => setImportarAbierto(!verImportar)}>
            {t("catalogo.planilla")}
          </button>
        </div>
      </div>

      {verImportar && <ImportarProductos onImportado={onCambio} />}

      {verFormulario && (
      <div className="card">
        <div className="card-title">{t("catalogo.nuevo")}</div>
        <div className="card-sub">{t("catalogo.ayuda")}</div>

        <div className="neg-form">
          <input
            className="neg-input"
            placeholder={t("catalogo.nombre")}
            value={nombre}
            maxLength={200}
            onChange={(e) => setNombre(e.target.value)}
          />
          <input
            className="neg-input"
            placeholder={t("catalogo.variantes_opcional")}
            title={t("catalogo.variantes_ayuda")}
            aria-label={t("catalogo.variantes")}
            value={variantes}
            maxLength={200}
            onChange={(e) => setVariantes(e.target.value)}
          />
          <input
            className="neg-input"
            placeholder={t("catalogo.precio_final")}
            inputMode="decimal"
            value={precio}
            onChange={(e) => setPrecio(e.target.value)}
          />
          <input
            className="neg-input"
            placeholder={t("catalogo.mayorista_opcional")}
            title={t("catalogo.mayorista_ayuda")}
            inputMode="decimal"
            value={mayorista}
            onChange={(e) => setMayorista(e.target.value)}
          />
          <input
            className="neg-input"
            placeholder={t("catalogo.costo_opcional")}
            inputMode="decimal"
            value={costo}
            onChange={(e) => setCosto(e.target.value)}
          />
          <input
            className="neg-input"
            placeholder={t("catalogo.categoria_opcional")}
            aria-label={t("catalogo.categoria")}
            list="categorias-catalogo"
            value={categoriaNueva}
            maxLength={60}
            onChange={(e) => setCategoriaNueva(e.target.value)}
          />
          <input
            className="neg-input"
            placeholder={t("catalogo.marca_opcional")}
            aria-label={t("catalogo.marca")}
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
            <option value={10}>{t("comun.iva", { tasa: "10" })}</option>
            <option value={5}>{t("comun.iva", { tasa: "5" })}</option>
            <option value={0}>{t("comun.iva", { tasa: "0" })}</option>
          </select>
          <label className="neg-check">
            <input
              type="checkbox"
              checked={controlaStock}
              onChange={(e) => setControlaStock(e.target.checked)}
            />
            {t("catalogo.llevar_stock")}
          </label>
          {controlaStock && (
            <input
              className="neg-input"
              placeholder={t("catalogo.stock_inicial")}
              inputMode="numeric"
              value={stock}
              onChange={(e) => setStock(e.target.value.replace(/[^\d]/g, ""))}
            />
          )}
        </div>

        {variantesLista.length > 0 && nombre.trim() && (
          <p className="card-sub" style={{ marginTop: 6 }}>
            {t("catalogo.se_crean", {
              cantidad: variantesLista.length,
              nombres: variantesLista.map((v) => `${nombre.trim()} ${v}`).join(", "),
            })}
          </p>
        )}

        {(formato.leerDinero(precio, "PYG") ?? 0) > 0 && (
          <p className={`fila-margen${margen.conocido && margen.pierde ? " is-perdida" : ""}`}>
            {textoDeMargen.texto(margen)}
            {margen.conocido && (
              <span className="fila-margen-detalle">
                {" · "}
                {textoDeMargen.porUnidad(margen, "PYG")}
              </span>
            )}
          </p>
        )}

        {error && <p className="neg-error" role="alert">{error}</p>}

        <div className="chip-row" style={{ marginTop: 12, marginBottom: 0 }}>
          <button type="button" className="btn-pri" disabled={guardando} onClick={guardar}>
            {guardando ? tc("guardando") : tc("guardar")}
          </button>
          {!vacio && (
            <button type="button" className="chip" onClick={() => setFormularioAbierto(false)}>
              {tc("cancelar")}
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
              placeholder={t("catalogo.buscar")}
              aria-label={t("catalogo.buscar_productos")}
              value={busqueda}
              onChange={(e) => setBusqueda(e.target.value)}
            />
          </label>
          {categorias.length > 0 && (
            <select
              className="neg-input cat-select"
              aria-label={t("catalogo.filtrar")}
              value={categoria}
              onChange={(e) => setCategoria(e.target.value)}
            >
              <option value="">{t("catalogo.todas")}</option>
              {categorias.map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          )}
          <select
            className="neg-input cat-select"
            aria-label={t("catalogo.ordenar")}
            value={orden}
            onChange={(e) => setOrden(e.target.value as typeof orden)}
          >
            <option value="az">{t("catalogo.orden.az")}</option>
            <option value="za">{t("catalogo.orden.za")}</option>
            <option value="precio">{t("catalogo.orden.precio")}</option>
            <option value="stock">{t("catalogo.orden.stock")}</option>
          </select>
        </div>
      )}

      {vacio ? (
        <div className="card">
          <p className="empty-note">{t("catalogo.vacio")}</p>
        </div>
      ) : visibles.length === 0 ? (
        <div className="card">
          <p className="empty-note">
            {busqueda.trim()
              ? t("catalogo.sin_coincidencia", { texto: busqueda.trim() })
              : t("catalogo.sin_coincidencia_filtro")}
          </p>
          <button
            type="button"
            className="chip"
            onClick={() => {
              setBusqueda("");
              setCategoria("");
            }}
          >
            {tc("ver_todos")}
          </button>
        </div>
      ) : (
        <div className="neg-tabla" role="table" aria-label={t("catalogo.titulo")}>
          <div className="neg-tabla-scroll">
            <div className="neg-tabla-fila neg-tabla-cab es-productos" role="row">
              <span>{t("comun.producto")}</span>
              <span className="n">{t("comun.precio")}</span>
              <span className="n">{t("catalogo.margen")}</span>
              <span className="n">{t("catalogo.stock")}</span>
              <span>{t("catalogo.te_alcanza")}</span>
              <span className="n">{t("comun.acciones")}</span>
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
