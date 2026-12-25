"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Confirmar from "./Confirmar";
import FacturasProveedorPendientes from "./FacturasProveedorPendientes";
import PropuestaReposicion from "./PropuestaReposicion";
import Anular from "./Anular";
import PasarAlCatalogo from "./PasarAlCatalogo";
import CorregirCosto from "./CorregirCosto";
import { AlertCircle, Check, MoreHorizontal, PackagePlus, Pencil, Plus, ReceiptText, Search, ShoppingCart, UserPlus } from "lucide-react";
import { formatearMonto } from "@/lib/finanzas/formato";
import { calcularVenta, tasaValida, type LineaVenta } from "@/lib/erp/impuestos";
import { avisoMonedasMezcladas, monedaDelDocumento } from "@/lib/erp/moneda-documento";
import { pendientes, vigentes } from "@/lib/erp/pendientes";
import type { Compra, Contacto, CompraItem, Producto } from "./tipos";
import { useEscape } from "../useEscape";
import { diaMes, hoyIso } from "./fecha";
import CasillaMonto from "../regional/CasillaMonto";

/**
 * Qué se compró, para el renglón de la lista.
 *
 * Mismo criterio que en ventas, por el mismo motivo: el proveedor se repite
 * —una tienda a la que se le compra todas las semanas son diez filas
 * iguales— y lo que distingue una compra de otra es la mercadería. El
 * proveedor baja a la segunda línea, junto a la fecha y el comprobante.
 */
function loComprado(items: CompraItem[] | undefined): string {
  if (!items || items.length === 0) return "Compra sin detalle";

  const [primero, ...resto] = [...items].sort((a, b) => a.orden - b.orden);
  const cantidad = Number(primero.cantidad);

  const veces = Number.isInteger(cantidad)
    ? String(cantidad)
    : String(cantidad).replace(".", ",");

  const cabeza = cantidad === 1 ? primero.descripcion : `${veces} × ${primero.descripcion}`;

  return resto.length === 0 ? cabeza : `${cabeza} y ${resto.length} más`;
}

/**
 * Lo que el negocio compra.
 *
 * El espejo de las ventas, con la diferencia que importa: acá la plata sale y
 * el stock entra. Y una compra a crédito no descuenta nada todavía — anotarla
 * como gasto hoy mostraría menos disponible del que hay, y el usuario dejaría
 * de gastar plata que sí tiene.
 *
 * El precio que se carga es el de la FACTURA del proveedor, con IVA incluido
 * como viene. Registrarla además actualiza el costo del producto: sin eso, el
 * margen que muestre cualquier informe es el del día que se cargó el producto,
 * y en Paraguay los precios de reposición se mueven seguido.
 */

type LineaEnEdicion = LineaVenta & { producto_id: string | null };

export default function Compras({
  contactos,
  productos,
  onCambio,
}: {
  contactos: Contacto[];
  productos: Producto[];
  onCambio: () => void;
}) {
  const [compras, setCompras] = useState<Compra[]>([]);
  const [cargando, setCargando] = useState(true);
  const [abierto, setAbierto] = useState(false);

  /* Lo anulado sale de la lista. Ver el comentario en el título de la tarjeta. */
  const [verAnuladas, setVerAnuladas] = useState(false);

  /* Corregir costo y Corregir son para cuando algo se cargó mal, no lo
     normal en cada fila — ver el mismo criterio en NegocioView > Ventas. */
  const [masAbiertoId, setMasAbiertoId] = useState<string | null>(null);
  useEscape(masAbiertoId !== null, () => setMasAbiertoId(null));

  const anuladas = useMemo(() => compras.filter((c) => c.estado === "anulada"), [compras]);

  const comprasVisibles = useMemo(
    () => (verAnuladas ? compras : compras.filter((c) => c.estado !== "anulada")),
    [compras, verAnuladas],
  );

  // Escape cierra lo que se abrió en el lugar del botón: con teclado,
  // llegar hasta "Cancelar" son varios Tab en una dirección que la
  // persona no puede prever. Ver `useEscape`.
  // Se llama a `cerrarFormulario` y no a `setAbierto(false)`: cerrar el
  // panel sin limpiar dejaría las líneas cargadas esperando a la próxima
  // compra, que es exactamente lo que nadie quiere.
  useEscape(abierto, () => cerrarFormulario());
  const [contactoId, setContactoId] = useState("");
  const [proveedorNuevo, setProveedorNuevo] = useState<Contacto | null>(null);
  const [creandoProveedor, setCreandoProveedor] = useState(false);
  const [nombreProveedor, setNombreProveedor] = useState("");
  const [telefonoProveedor, setTelefonoProveedor] = useState("");
  const [guardandoProveedor, setGuardandoProveedor] = useState(false);
  const [comprobante, setComprobante] = useState("");
  const [fecha, setFecha] = useState("");
  const [notas, setNotas] = useState("");
  const [condicion, setCondicion] = useState<"contado" | "credito">("contado");
  /** Opcional (v180): cuándo hay que pagarle al proveedor. Solo a crédito. */
  const [venceEl, setVenceEl] = useState("");
  const [lineas, setLineas] = useState<LineaEnEdicion[]>([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [errorCarga, setErrorCarga] = useState("");
  const [exito, setExito] = useState("");
  const [busqueda, setBusqueda] = useState("");
  const [concepto, setConcepto] = useState("");
  const [costoConcepto, setCostoConcepto] = useState("");
  const [ivaConcepto, setIvaConcepto] = useState<0 | 5 | 10>(10);
  const [pagandoId, setPagandoId] = useState<string | null>(null);

  /*
   * Editar es este mismo formulario, precargado con una compra existente.
   * El espejo de `Ventas` en NegocioView.tsx — mismo motivo, misma forma
   * (`eos_erp_editar_compra`, v116: anula y vuelve a registrar por dentro).
   */
  const [editandoId, setEditandoId] = useState<string | null>(null);
  const [motivoEdicion, setMotivoEdicion] = useState("");

  const cargar = useCallback(() => {
    return Promise.resolve()
      .then(() => {
        setErrorCarga("");
        setCargando(true);
        return fetch("/api/erp/compras", { cache: "no-store" });
      })
      .then(async (r) => {
        const data = await r.json().catch(() => null);
        if (!r.ok) throw new Error(data?.error || "No se pudieron cargar las compras.");
        return data;
      })
      .then((data) => setCompras(data?.compras ?? []))
      .catch((err) => {
        console.error("No se pudieron cargar las compras:", err);
        setErrorCarga(err instanceof Error ? err.message : "No se pudieron cargar las compras.");
      })
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const proveedores = useMemo(
    () => proveedorNuevo && !contactos.some((c) => c.id === proveedorNuevo.id)
      ? [...contactos, proveedorNuevo]
      : contactos,
    [contactos, proveedorNuevo],
  );
  const productosVisibles = useMemo(() => {
    const termino = busqueda.trim().toLocaleLowerCase("es");
    if (!termino) return productos;
    return productos.filter((p) =>
      `${p.nombre} ${p.codigo ?? ""}`.toLocaleLowerCase("es").includes(termino),
    );
  }, [busqueda, productos]);
  const resumen = useMemo(() => {
    const vivas = vigentes(compras);
    const porPagar = pendientes(vivas);
    const monedas = new Set(porPagar.map((c) => c.moneda));
    const montoPendiente = monedas.size <= 1
      ? porPagar.reduce((suma, c) => suma + Number(c.total || 0), 0)
      : null;
    return {
      registradas: vivas.length,
      pendientes: porPagar.length,
      montoPendiente,
      moneda: porPagar[0]?.moneda ?? vivas[0]?.moneda ?? "PYG",
    };
  }, [compras]);

  // La moneda sale de los productos que están EN esta compra, no del primero
  // del catálogo: con un solo producto en dólares arriba de la lista, toda
  // compra en guaraníes se registraba como USD. Ver `lib/erp/moneda-documento`.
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
          // El costo conocido como punto de partida, no el precio de venta:
          // arrancar con el precio de venta hace registrar compras al valor de
          // la góndola y borra el margen de un plumazo.
          precio_unitario: Number(producto.costo ?? 0),
          iva: tasaValida(producto.iva),
        },
      ];
    });
  }

  function agregarConcepto() {
    const descripcion = concepto.trim();
    const costo = Number(costoConcepto);
    if (!descripcion) return setError("Escribí qué compraste.");
    if (!Number.isFinite(costo) || costo <= 0) return setError("Ingresá un costo mayor que cero.");

    setLineas((actual) => [
      ...actual,
      { producto_id: null, descripcion, cantidad: 1, precio_unitario: costo, iva: ivaConcepto },
    ]);
    setConcepto("");
    setCostoConcepto("");
    setError("");
  }

  async function crearProveedor() {
    if (!nombreProveedor.trim() || guardandoProveedor) return;
    setGuardandoProveedor(true);
    setError("");
    try {
      const respuesta = await fetch("/api/erp/contactos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: nombreProveedor,
          telefono: telefonoProveedor || null,
          es_cliente: false,
          es_proveedor: true,
        }),
      });
      const resultado = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(resultado?.error || "No se pudo guardar el proveedor.");
      const proveedor = resultado?.contacto as Contacto | undefined;
      if (!proveedor) throw new Error("El proveedor se guardó, pero no pudimos seleccionarlo.");
      setProveedorNuevo(proveedor);
      setContactoId(proveedor.id);
      setNombreProveedor("");
      setTelefonoProveedor("");
      setCreandoProveedor(false);
      setExito("Proveedor guardado y seleccionado.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo guardar el proveedor.");
    } finally {
      setGuardandoProveedor(false);
    }
  }

  function cerrarFormulario() {
    setAbierto(false);
    setLineas([]);
    setComprobante("");
    setFecha("");
    setNotas("");
    setContactoId("");
    setCondicion("contado");
    setVenceEl("");
    setEditandoId(null);
    setMotivoEdicion("");
    setError("");
  }

  /** Precarga el formulario con una compra existente, en vez de uno vacío. */
  function editar(compra: Compra) {
    setLineas(
      [...compra.items]
        .sort((a, b) => a.orden - b.orden)
        .map((item) => ({
          producto_id: item.producto_id,
          descripcion: item.descripcion,
          cantidad: item.cantidad,
          precio_unitario: item.precio_unitario,
          iva: tasaValida(item.iva),
        })),
    );
    setContactoId(compra.contacto?.id ?? "");
    setCondicion(compra.condicion === "credito" ? "credito" : "contado");
    // El vencimiento que ya tenía: sin precargarlo, el campo aparecería vacío y
    // parecería que la compra no lo tiene.
    setVenceEl(compra.vence_el ?? "");
    setComprobante(compra.numero_comprobante ?? "");
    setFecha(compra.fecha ?? "");
    setNotas("");
    setEditandoId(compra.id);
    setMotivoEdicion("");
    setError("");
    setExito("");
    setAbierto(true);
  }

  async function registrar() {
    if (lineas.length === 0 || guardando) return;
    if (lineas.some((l) => l.cantidad <= 0 || !(l.precio_unitario > 0))) {
      setError("Revisá las cantidades y costos: deben ser mayores que cero.");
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
    setExito("");

    try {
      const items = lineas.map((l) => ({
        producto_id: l.producto_id,
        descripcion: l.descripcion,
        cantidad: l.cantidad,
        precio_unitario: l.precio_unitario,
        iva: l.iva,
      }));

      const respuesta = editandoId
        ? await fetch(`/api/erp/compras/${editandoId}/editar`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contacto_id: contactoId || null,
              fecha: fecha || null,
              numero_comprobante: comprobante || null,
              notas: notas || null,
              condicion,
              moneda,
              items,
              motivo: motivoEdicion.trim(),
              vence_el: condicion === "credito" && venceEl ? venceEl : null,
            }),
          })
        : await fetch("/api/erp/compras", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({
              contacto_id: contactoId || null,
              fecha: fecha || null,
              numero_comprobante: comprobante || null,
              notas: notas || null,
              condicion,
              moneda,
              items,
              vence_el: condicion === "credito" && venceEl ? venceEl : null,
            }),
          });

      const resultado = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        throw new Error(
          resultado?.error || (editandoId ? "No se pudo editar la compra." : "No se pudo registrar la compra."),
        );
      }

      const fueEdicion = Boolean(editandoId);
      cerrarFormulario();
      setExito(
        fueEdicion
          ? "Compra editada. El stock y los indicadores ya están actualizados."
          : "Compra registrada. El stock y los indicadores ya están actualizados.",
      );
      await cargar();
      // El panel financiero cambió: la compra pagada ya descontó.
      onCambio();
    } catch (err) {
      setError(
        err instanceof Error ? err.message : editandoId ? "No se pudo editar la compra." : "No se pudo registrar la compra.",
      );
    } finally {
      setGuardando(false);
    }
  }

  async function pagar(compra: Compra) {
    if (pagandoId) return;
    setPagandoId(compra.id);
    setError("");
    setExito("");
    try {
      const respuesta = await fetch(`/api/erp/compras/${compra.id}/pagar`, { method: "POST" });
      const resultado = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(resultado?.error || "No se pudo registrar el pago.");
      setExito("Pago registrado en el panel financiero.");
      await cargar();
      onCambio();
    } catch (err) {
      setError(err instanceof Error ? err.message : "No se pudo registrar el pago.");
    } finally {
      setPagandoId(null);
    }
  }

  const hoy = hoyIso();

  /*
   * Arriba la acción y el resumen; abajo la tabla. Mismo esqueleto que
   * Ventas: una columna para cada cosa, "Pagar" a la vista y lo que se usa
   * cuando algo se cargó mal detrás de "⋯".
   */
  return (
    <>
      <FacturasProveedorPendientes onCambio={() => void cargar()} />
      <PropuestaReposicion />

      <div className="neg-barra">
        {!abierto ? (
          <button type="button" className="btn-pri" onClick={() => { setAbierto(true); setExito(""); }}>
            <Plus size={14} /> Nueva compra
          </button>
        ) : (
          <span />
        )}
        {/*
          Lo anulado no se queda tachado en la lista: se esconde. Mismo
          criterio que las ventas. Una compra anulada sigue siendo parte del
          registro —por eso se puede volver a mirar— pero no tiene por qué
          ocupar un renglón en la lista de todos los días.
        */}
        <button
          type="button"
          className="btn-link"
          disabled={anuladas.length === 0}
          onClick={() => setVerAnuladas((v) => !v)}
        >
          {verAnuladas ? "Ocultar anuladas" : `Ver anuladas (${anuladas.length})`}
        </button>
      </div>

      {!cargando && compras.length > 0 && (
        <div className="neg-kpis" aria-label="Resumen de compras">
          <div className="neg-kpi"><span>Compras registradas</span><strong>{resumen.registradas}</strong></div>
          <div className="neg-kpi"><span>Pagos pendientes</span><strong>{resumen.pendientes}</strong></div>
          <div className="neg-kpi"><span>Saldo pendiente</span><strong>{resumen.montoPendiente === null ? "Varias monedas" : formatearMonto(resumen.montoPendiente, resumen.moneda)}</strong></div>
        </div>
      )}

      {exito && <p className="neg-feedback is-ok" role="status"><Check size={15} /> {exito}</p>}

      {abierto && (
        <div className="card">
          <div className="neg-section-heading">
            <div>
              <div className="card-title">{editandoId ? "Corregir compra" : "Nueva compra"}</div>
              <div className="card-sub">
                {editandoId
                  ? "Se anula la compra vieja y se registra de nuevo con tus cambios."
                  : "Registrá la factura: se actualizan los costos y el stock."}
              </div>
            </div>
          </div>
            <div className="neg-form-title"><ReceiptText size={17} /> Datos de la factura</div>
            <div className="neg-form">
              <label className="neg-field"><span>Proveedor</span><select className="neg-input" value={contactoId} onChange={(e) => setContactoId(e.target.value)}><option value="">Sin proveedor asignado</option>{proveedores.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.es_proveedor ? "" : " · contacto existente"}</option>)}</select></label>
              <label className="neg-field"><span>Nº de factura</span><input className="neg-input" placeholder="Ej. 001-001-0001234" value={comprobante} maxLength={40} onChange={(e) => setComprobante(e.target.value)} /></label>
              <label className="neg-field"><span>Fecha</span><input className="neg-input" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
              <label className="neg-field"><span>Condición</span><select className="neg-input" value={condicion} onChange={(e) => setCondicion(e.target.value === "credito" ? "credito" : "contado")}><option value="contado">Contado · registrar pago ahora</option><option value="credito">Crédito · pagar después</option></select></label>
              {condicion === "credito" && (
                <label className="neg-field">
                  <span>Vence el</span>
                  <input className="neg-input" type="date" value={venceEl} onChange={(e) => setVenceEl(e.target.value)} />
                  <small style={{ color: "var(--muted)" }}>
                    {editandoId
                      ? "Si lo dejás como está, se conserva. Para quitarlo, anulá la compra y cargala de nuevo"
                      : "Opcional. Con fecha, EOS te avisa cuando el pago esté por vencer"}
                  </small>
                </label>
              )}
              <label className="neg-field neg-field-wide"><span>Notas</span><input className="neg-input" placeholder="Observación, orden de compra o referencia (opcional)" value={notas} maxLength={2000} onChange={(e) => setNotas(e.target.value)} /></label>
            </div>

            <button type="button" className="chip neg-inline-action" onClick={() => setCreandoProveedor((actual) => !actual)}>
              <UserPlus size={14} /> {creandoProveedor ? "Cancelar proveedor nuevo" : "Agregar proveedor nuevo"}
            </button>
            {creandoProveedor && (
              <div className="neg-inline-create">
                <label className="neg-field"><span>Nombre o razón social *</span><input className="neg-input" value={nombreProveedor} maxLength={160} onChange={(e) => setNombreProveedor(e.target.value)} /></label>
                <label className="neg-field"><span>Teléfono</span><input className="neg-input" value={telefonoProveedor} maxLength={40} onChange={(e) => setTelefonoProveedor(e.target.value)} /></label>
                <button type="button" className="reco-btn" disabled={!nombreProveedor.trim() || guardandoProveedor} onClick={() => void crearProveedor()}>{guardandoProveedor ? "Guardando…" : "Guardar proveedor"}</button>
              </div>
            )}

            <div className="neg-form-title"><ShoppingCart size={17} /> Qué compraste y cuánto costó</div>
            <div className="neg-manual-item">
              <label className="neg-field neg-field-wide"><span>Producto, servicio o gasto *</span><input className="neg-input" placeholder="Ej. Cajas de embalaje" value={concepto} maxLength={300} onChange={(e) => setConcepto(e.target.value)} /></label>
              <label className="neg-field"><span>Costo unitario *</span><CasillaMonto className="neg-input" placeholder="0" moneda="PYG" valor={costoConcepto} onValor={setCostoConcepto} /></label>
              <label className="neg-field neg-field-small"><span>IVA incluido</span><select className="neg-input" value={ivaConcepto} onChange={(e) => setIvaConcepto(tasaValida(Number(e.target.value)))}><option value={10}>10%</option><option value={5}>5%</option><option value={0}>Exenta</option></select></label>
              <button type="button" className="chip active" onClick={agregarConcepto}><Plus size={14} /> Agregar línea</button>
            </div>

            {productos.length > 0 && (
              <details className="neg-catalog-details">
                <summary><PackagePlus size={15} /> Elegir del catálogo para actualizar stock</summary>
                <label className="neg-search"><Search size={15} /><input value={busqueda} placeholder="Buscar por nombre o código" onChange={(e) => setBusqueda(e.target.value)} /></label>
                <div className="neg-catalogo">
                  {productosVisibles.map((p) => (
                    <button key={p.id} type="button" className="neg-chip" onClick={() => agregar(p)}>
                      {p.nombre}
                      <span>{p.codigo ? `${p.codigo} · ` : ""}{p.controla_stock ? `${p.stock_actual} en stock` : "servicio"}</span>
                    </button>
                  ))}
                </div>
                {productosVisibles.length === 0 && <p className="empty-note">No encontramos productos con “{busqueda}”.</p>}
              </details>
            )}

            {lineas.length > 0 && (
              <div className="neg-lineas">
                {totales.lineas.map((l, i) => (
                  <div className="neg-linea" key={`${l.descripcion}-${i}`}>
                    <span className="neg-linea-nombre"><small>Concepto</small>{l.descripcion}</span>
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
                    <label className="neg-linea-control"><small>Costo unitario</small>
                    <CasillaMonto
                      className="neg-input neg-cantidad"
                      placeholder="Costo"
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
              <label className="neg-field neg-field-wide">
                <span>¿Qué corregiste? *</span>
                <input
                  className="neg-input"
                  placeholder="Obligatorio"
                  value={motivoEdicion}
                  maxLength={500}
                  onChange={(e) => {
                    setMotivoEdicion(e.target.value);
                    if (error) setError("");
                  }}
                />
              </label>
            )}

            {error && <p className="neg-error" role="alert"><AlertCircle size={14} /> {error}</p>}

            <div className="chip-row" style={{ marginTop: 12 }}>
              <button
                type="button"
                className="reco-btn"
                disabled={lineas.length === 0 || guardando || mezclaMonedas}
                onClick={registrar}
              >
                {guardando ? "Guardando…" : editandoId ? "Guardar cambios" : "Registrar compra"}
              </button>
              <button type="button" className="chip" disabled={guardando} onClick={cerrarFormulario}>
                Cancelar
              </button>
            </div>
        </div>
      )}

      {!abierto && !cargando && productos.length === 0 && compras.length === 0 && (
        <div className="card">
          <div className="neg-empty-state">
            <PackagePlus size={28} />
            <strong>Podés registrar una compra aunque todavía no tengas catálogo</strong>
            <p>Agregá el proveedor y escribí cada concepto con su costo. Después vas a poder pasar lo comprado al catálogo para ver su stock y su margen.</p>
            <button type="button" className="btn-pri" onClick={() => setAbierto(true)}>Registrar primera compra</button>
          </div>
        </div>
      )}

      {!abierto && !cargando && (
        <PasarAlCatalogo
          compras={compras}
          nombresDelCatalogo={productos.map((p) => p.nombre)}
          onCambio={() => { onCambio(); void cargar(); }}
        />
      )}

      {cargando ? (
        <div className="card"><div className="neg-loading" role="status"><span /> Cargando compras…</div></div>
      ) : errorCarga ? (
        <div className="card"><div className="neg-empty-state is-error"><AlertCircle size={25} /><strong>No pudimos cargar las compras</strong><p>{errorCarga}</p><button type="button" className="chip active" onClick={() => void cargar()}>Reintentar</button></div></div>
      ) : comprasVisibles.length === 0 && compras.length > 0 ? (
        <div className="card"><p className="empty-note">Todas tus compras de este período están anuladas.</p></div>
      ) : compras.length === 0 ? (
        productos.length > 0 && !abierto ? (
          <div className="card"><div className="neg-empty-state"><ReceiptText size={28} /><strong>Tu historial empieza con la primera factura</strong><p>Las compras registradas aparecerán acá con su proveedor, condición de pago y total.</p><button type="button" className="btn-pri" onClick={() => setAbierto(true)}>Registrar primera compra</button></div></div>
        ) : null
      ) : (
        <div className="neg-tabla" role="table" aria-label="Compras">
          <div className="neg-tabla-scroll">
            <div className="neg-tabla-fila neg-tabla-cab es-compras" role="row">
              <span>Fecha</span>
              <span>Proveedor</span>
              <span>Factura</span>
              <span className="n">Total</span>
              <span>Estado</span>
              <span className="n">Acciones</span>
            </div>

            {comprasVisibles.map((c) => {
              /*
               * Una compra anulada tiene que VERSE anulada.
               *
               * Como anular borra el movimiento financiero, la fila volvía a
               * ofrecer "Pagar" y "Anular" — así que después de anular no
               * cambiaba nada en pantalla y la conclusión razonable era que
               * el botón no funcionaba. Lo reportó una clienta usando EOS de
               * verdad. Y no se le ofrece nada más que hacer: la base rechaza
               * pagar una compra anulada con EOS_COMPRA_ANULADA.
               */
              const anulada = c.estado === "anulada";
              const estado = estadoDeCompra(c, hoy);

              return (
                <div className={`neg-tabla-fila es-compras${anulada ? " is-anulada" : ""}`} role="row" key={c.id}>
                  <span className="neg-tabla-fecha">{diaMes(c.fecha)}</span>
                  <span className="neg-tabla-principal">
                    {c.contacto?.nombre ?? "Sin proveedor"}
                    <small>{loComprado(c.items)}</small>
                  </span>
                  <span className="neg-tabla-sec neg-tabla-codigo">{c.numero_comprobante || "—"}</span>
                  <span className="n neg-tabla-monto">{formatearMonto(c.total, c.moneda)}</span>
                  <span>
                    <span className={`neg-pill is-${estado.tono}`}>{estado.texto}</span>
                  </span>

                  <div className="neg-tabla-acciones">
                    {!anulada && (
                      <>
                        {!c.movimiento_id && (
                          <Confirmar
                            etiqueta="Pagar"
                            clase="chip is-primario"
                            consecuencia={
                              `Se registra un egreso de ${formatearMonto(c.total, c.moneda)} en tu panel, ` +
                              "con la fecha de hoy. Si te equivocaste de compra, se corrige anulándola."
                            }
                            confirmar="Sí, pagar"
                            onConfirmar={() => void pagar(c)}
                            ocupado={pagandoId === c.id}
                            ocupadoTexto="Registrando…"
                          />
                        )}
                        <button
                          type="button"
                          className="chip"
                          aria-expanded={masAbiertoId === c.id}
                          aria-label="Más acciones"
                          onClick={() => setMasAbiertoId((actual) => (actual === c.id ? null : c.id))}
                        >
                          <MoreHorizontal size={13} />
                        </button>
                      </>
                    )}
                  </div>

                  {/*
                    Corregir se ofrece acá porque la compra es donde entra el
                    costo: un número mal tipeado se vuelve el costo del
                    producto, el margen de todo lo que se venda después y un
                    gasto del panel. "Corregir compra" cambia cantidad, costo o
                    producto; "Corregir precios" solo lo que se pagó por unidad.
                  */}
                  {masAbiertoId === c.id && !anulada && (
                    <div className="neg-tabla-mas">
                      <button type="button" className="chip" onClick={() => editar(c)}>
                        <Pencil size={11} style={{ display: "inline", marginRight: 3, verticalAlign: -1 }} />
                        Corregir compra
                      </button>
                      <CorregirCosto
                        modo="compra"
                        etiqueta="Corregir precios"
                        documentoId={c.id}
                        moneda={c.moneda}
                        items={c.items ?? []}
                        onCorregido={cargar}
                      />
                      <Anular recurso="compras" id={c.id} onAnulado={cargar} />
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

/** El estado de una compra en una palabra, con el color de lo que pide. */
function estadoDeCompra(c: Compra, hoy: string): { texto: string; tono: "ok" | "mal" | "av" | "neutro" } {
  if (c.estado === "anulada") return { texto: "Anulada", tono: "neutro" };
  if (c.movimiento_id) return { texto: "Pagada", tono: "ok" };
  if (c.vence_el && c.vence_el < hoy) return { texto: `Venció el ${diaMes(c.vence_el)}`, tono: "mal" };
  if (c.vence_el) return { texto: `Vence el ${diaMes(c.vence_el)}`, tono: "av" };
  return { texto: "Por pagar", tono: "av" };
}
