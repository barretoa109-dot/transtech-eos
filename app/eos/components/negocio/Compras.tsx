"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import Confirmar from "./Confirmar";
import FacturasProveedorPendientes from "./FacturasProveedorPendientes";
import PropuestaReposicion from "./PropuestaReposicion";
import Anular from "./Anular";
import PasarAlCatalogo from "./PasarAlCatalogo";
import CorregirCosto from "./CorregirCosto";
import { AlertCircle, Check, MoreHorizontal, PackagePlus, Pencil, Plus, ReceiptText, Search, ShoppingCart, UserPlus } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";
import { enumerar } from "@/lib/regional/idiomas";
import { leerCasilla } from "@/lib/regional/formato";
import { calcularVenta, tasaValida, type LineaVenta } from "@/lib/erp/impuestos";
import { monedaDelDocumento } from "@/lib/erp/moneda-documento";
import { pendientes, vigentes } from "@/lib/erp/pendientes";
import type { Compra, Contacto, Producto } from "./tipos";
import { useEscape } from "../useEscape";
import { diaMes, hoyIso } from "./fecha";
import { useItems } from "./useItems";
import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";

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

type LineaEnEdicion = LineaVenta & {
  producto_id: string | null;
  /** El costo como está escrito en la casilla; `precio_unitario` es lo que se entendió. */
  precio_texto: string;
};

export default function Compras({
  contactos,
  productos,
  onCambio,
}: {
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
  // El proveedor se repite; lo que distingue una compra de otra es la mercadería.
  const loComprado = useItems("compras.sin_detalle");
  const estadoDeCompra = useEstadoDeCompra();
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
        if (r.ok) setCompras(data?.compras ?? []);
        else setErrorCarga(delServidor(data?.error, t("compras.no_cargo")));
      })
      .catch((err) => {
        console.error("No se pudieron cargar las compras:", err);
        setErrorCarga(t("compras.no_cargo"));
      })
      .finally(() => setCargando(false));
  }, [t, delServidor]);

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
          precio_texto: formato.paraEditar(producto.costo || null, producto.moneda),
          iva: tasaValida(producto.iva),
        },
      ];
    });
  }

  function agregarConcepto() {
    const descripcion = concepto.trim();
    const enMoneda = monedaDeLinea(null);
    if (!descripcion) return setError(t("compras.falta_que"));
    let costo: number | null;
    try {
      costo = leerCasilla(formato, costoConcepto, enMoneda);
    } catch (err) {
      return setError(deGuardado(err));
    }
    if (costo === null || costo <= 0) return setError(t("compras.falta_costo"));
    const precio_unitario = costo;

    setLineas((actual) => [
      ...actual,
      {
        producto_id: null,
        descripcion,
        cantidad: 1,
        precio_unitario,
        precio_texto: formato.paraEditar(precio_unitario, enMoneda),
        iva: ivaConcepto,
      },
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
      if (!respuesta.ok) {
        setError(delServidor(resultado?.error, t("compras.no_proveedor")));
        return;
      }
      const proveedor = resultado?.contacto as Contacto | undefined;
      if (!proveedor) {
        setError(t("compras.proveedor_sin_elegir"));
        return;
      }
      setProveedorNuevo(proveedor);
      setContactoId(proveedor.id);
      setNombreProveedor("");
      setTelefonoProveedor("");
      setCreandoProveedor(false);
      setExito(t("compras.proveedor_listo"));
    } catch {
      setError(t("compras.no_proveedor"));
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
          precio_texto: formato.paraEditar(item.precio_unitario, compra.moneda),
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
    try {
      // Primero que se entiendan los costos: si no, uno mal escrito se avisaría como un cero.
      for (const l of lineas) leerCasilla(formato, l.precio_texto, monedaDeLinea(l.producto_id));
    } catch (err) {
      setError(deGuardado(err));
      return;
    }
    if (lineas.some((l) => l.cantidad <= 0 || l.precio_unitario <= 0)) {
      setError(t("compras.revisa"));
      return;
    }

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
        setError(delServidor(resultado?.error, t(editandoId ? "compras.no_edito" : "compras.no_registro")));
        return;
      }

      const fueEdicion = Boolean(editandoId);
      cerrarFormulario();
      setExito(
        fueEdicion
          ? t("compras.editada")
          : t("compras.registrada"),
      );
      await cargar();
      // El panel financiero cambió: la compra pagada ya descontó.
      onCambio();
    } catch {
      setError(t(editandoId ? "compras.no_edito" : "compras.no_registro"));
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
      if (!respuesta.ok) {
        setError(delServidor(resultado?.error, t("compras.no_pago")));
        return;
      }
      setExito(t("compras.pago_listo"));
      await cargar();
      onCambio();
    } catch {
      setError(t("compras.no_pago"));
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
            <Plus size={14} /> {t("compras.nueva")}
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
          {t("comun.anuladas", { viendo: verAnuladas ? "si" : "no", cantidad: String(anuladas.length) })}
        </button>
      </div>

      {!cargando && compras.length > 0 && (
        <div className="neg-kpis" aria-label={t("compras.resumen")}>
          <div className="neg-kpi"><span>{t("compras.registradas")}</span><strong>{resumen.registradas}</strong></div>
          <div className="neg-kpi"><span>{t("compras.pendientes")}</span><strong>{resumen.pendientes}</strong></div>
          <div className="neg-kpi"><span>{t("compras.saldo")}</span><strong>{resumen.montoPendiente === null ? t("compras.varias_monedas") : dinero(resumen.montoPendiente, resumen.moneda)}</strong></div>
        </div>
      )}

      {exito && <p className="neg-feedback is-ok" role="status"><Check size={15} /> {exito}</p>}

      {abierto && (
        <div className="card">
          <div className="neg-section-heading">
            <div>
              <div className="card-title">{editandoId ? t("compras.corregir") : t("compras.nueva")}</div>
              <div className="card-sub">
                {editandoId
                  ? t("compras.corregir_ayuda")
                  : t("compras.nueva_ayuda")}
              </div>
            </div>
          </div>
            <div className="neg-form-title"><ReceiptText size={17} /> {t("compras.datos")}</div>
            <div className="neg-form">
              <label className="neg-field"><span>{t("compras.proveedor")}</span><select className="neg-input" value={contactoId} onChange={(e) => setContactoId(e.target.value)}><option value="">{t("compras.sin_asignar")}</option>{proveedores.map((c) => <option key={c.id} value={c.id}>{c.nombre}{c.es_proveedor ? "" : ` · ${t("compras.contacto_existente")}`}</option>)}</select></label>
              <label className="neg-field"><span>{t("compras.numero")}</span><input className="neg-input" placeholder={t("compras.numero_ejemplo")} value={comprobante} maxLength={40} onChange={(e) => setComprobante(e.target.value)} /></label>
              <label className="neg-field"><span>{t("comun.fecha")}</span><input className="neg-input" type="date" value={fecha} onChange={(e) => setFecha(e.target.value)} /></label>
              <label className="neg-field"><span>{t("comun.condicion")}</span><select className="neg-input" value={condicion} onChange={(e) => setCondicion(e.target.value === "credito" ? "credito" : "contado")}><option value="contado">{t("compras.contado")}</option><option value="credito">{t("compras.credito")}</option></select></label>
              {condicion === "credito" && (
                <label className="neg-field">
                  <span>{t("comun.vence_el")}</span>
                  <input className="neg-input" type="date" value={venceEl} onChange={(e) => setVenceEl(e.target.value)} />
                  <small style={{ color: "var(--muted)" }}>
                    {editandoId
                      ? t("compras.vence_conserva")
                      : t("compras.vence_opcional")}
                  </small>
                </label>
              )}
              <label className="neg-field neg-field-wide"><span>{t("compras.notas")}</span><input className="neg-input" placeholder={t("compras.notas_ejemplo")} value={notas} maxLength={2000} onChange={(e) => setNotas(e.target.value)} /></label>
            </div>

            <button type="button" className="chip neg-inline-action" onClick={() => setCreandoProveedor((actual) => !actual)}>
              <UserPlus size={14} /> {creandoProveedor ? t("compras.cancelar_proveedor") : t("compras.agregar_proveedor")}
            </button>
            {creandoProveedor && (
              <div className="neg-inline-create">
                <label className="neg-field"><span>{t("compras.razon_social")}</span><input className="neg-input" value={nombreProveedor} maxLength={160} onChange={(e) => setNombreProveedor(e.target.value)} /></label>
                <label className="neg-field"><span>{t("compras.telefono")}</span><input className="neg-input" value={telefonoProveedor} maxLength={40} onChange={(e) => setTelefonoProveedor(e.target.value)} /></label>
                <button type="button" className="reco-btn" disabled={!nombreProveedor.trim() || guardandoProveedor} onClick={() => void crearProveedor()}>{guardandoProveedor ? tc("guardando") : t("compras.guardar_proveedor")}</button>
              </div>
            )}

            <div className="neg-form-title"><ShoppingCart size={17} /> {t("compras.que_compraste")}</div>
            <div className="neg-manual-item">
              <label className="neg-field neg-field-wide"><span>{t("compras.concepto_pide")}</span><input className="neg-input" placeholder={t("compras.concepto_ejemplo")} value={concepto} maxLength={300} onChange={(e) => setConcepto(e.target.value)} /></label>
              <label className="neg-field"><span>{t("compras.costo_unitario_pide")}</span><input className="neg-input" inputMode="decimal" placeholder="0" value={costoConcepto} onChange={(e) => setCostoConcepto(e.target.value)} /></label>
              <label className="neg-field neg-field-small"><span>{t("compras.iva_incluido")}</span><select className="neg-input" value={ivaConcepto} onChange={(e) => setIvaConcepto(tasaValida(Number(e.target.value)))}><option value={10}>10%</option><option value={5}>5%</option><option value={0}>{t("comun.iva", { tasa: "0" })}</option></select></label>
              <button type="button" className="chip active" onClick={agregarConcepto}><Plus size={14} /> {t("compras.agregar_linea")}</button>
            </div>

            {productos.length > 0 && (
              <details className="neg-catalog-details">
                <summary><PackagePlus size={15} /> {t("compras.del_catalogo")}</summary>
                <label className="neg-search"><Search size={15} /><input value={busqueda} placeholder={t("compras.buscar")} onChange={(e) => setBusqueda(e.target.value)} /></label>
                <div className="neg-catalogo">
                  {productosVisibles.map((p) => (
                    <button key={p.id} type="button" className="neg-chip" onClick={() => agregar(p)}>
                      {p.nombre}
                      <span>{p.codigo ? `${p.codigo} · ` : ""}{p.controla_stock ? t("compras.en_stock", { cantidad: formato.numero(p.stock_actual, 3) }) : t("compras.servicio")}</span>
                    </button>
                  ))}
                </div>
                {productosVisibles.length === 0 && <p className="empty-note">{t("compras.sin_coincidencia", { texto: busqueda })}</p>}
              </details>
            )}

            {lineas.length > 0 && (
              <div className="neg-lineas">
                {totales.lineas.map((l, i) => (
                  <div className="neg-linea" key={`${l.descripcion}-${i}`}>
                    <span className="neg-linea-nombre"><small>{t("compras.concepto")}</small>{l.descripcion}</span>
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
                    <label className="neg-linea-control"><small>{t("compras.costo_unitario")}</small>
                    <input
                      className="neg-input neg-cantidad"
                      inputMode="decimal"
                      placeholder={t("producto.costo")}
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
              <label className="neg-field neg-field-wide">
                <span>{t("compras.que_corregiste")}</span>
                <input
                  className="neg-input"
                  placeholder={t("compras.obligatorio")}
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
                {guardando ? tc("guardando") : editandoId ? t("comun.guardar_cambios") : t("compras.registrar")}
              </button>
              <button type="button" className="chip" disabled={guardando} onClick={cerrarFormulario}>
                {tc("cancelar")}
              </button>
            </div>
        </div>
      )}

      {!abierto && !cargando && productos.length === 0 && compras.length === 0 && (
        <div className="card">
          <div className="neg-empty-state">
            <PackagePlus size={28} />
            <strong>{t("compras.sin_catalogo_titulo")}</strong>
            <p>{t("compras.sin_catalogo_ayuda")}</p>
            <button type="button" className="btn-pri" onClick={() => setAbierto(true)}>{t("compras.registrar_primera")}</button>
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
        <div className="card"><div className="neg-loading" role="status"><span /> {t("compras.cargando")}</div></div>
      ) : errorCarga ? (
        <div className="card"><div className="neg-empty-state is-error"><AlertCircle size={25} /><strong>{t("compras.no_pudimos")}</strong><p>{errorCarga}</p><button type="button" className="chip active" onClick={() => void cargar()}>{tc("otro_intento")}</button></div></div>
      ) : comprasVisibles.length === 0 && compras.length > 0 ? (
        <div className="card"><p className="empty-note">{t("compras.todas_anuladas")}</p></div>
      ) : compras.length === 0 ? (
        productos.length > 0 && !abierto ? (
          <div className="card"><div className="neg-empty-state"><ReceiptText size={28} /><strong>{t("compras.historial_titulo")}</strong><p>{t("compras.historial_ayuda")}</p><button type="button" className="btn-pri" onClick={() => setAbierto(true)}>{t("compras.registrar_primera")}</button></div></div>
        ) : null
      ) : (
        <div className="neg-tabla" role="table" aria-label={t("compras.titulo")}>
          <div className="neg-tabla-scroll">
            <div className="neg-tabla-fila neg-tabla-cab es-compras" role="row">
              <span>{t("comun.fecha")}</span>
              <span>{t("compras.proveedor")}</span>
              <span>{t("compras.factura")}</span>
              <span className="n">{t("comun.total")}</span>
              <span>{t("comun.estado")}</span>
              <span className="n">{t("comun.acciones")}</span>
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
                  <span className="neg-tabla-fecha">{diaMes(c.fecha, idioma)}</span>
                  <span className="neg-tabla-principal">
                    {c.contacto?.nombre ?? t("compras.sin_proveedor")}
                    <small>{loComprado(c.items)}</small>
                  </span>
                  <span className="neg-tabla-sec neg-tabla-codigo">{c.numero_comprobante || "—"}</span>
                  <span className="n neg-tabla-monto">{dinero(c.total, c.moneda)}</span>
                  <span>
                    <span className={`neg-pill is-${estado.tono}`}>{estado.texto}</span>
                  </span>

                  <div className="neg-tabla-acciones">
                    {!anulada && (
                      <>
                        {!c.movimiento_id && (
                          <Confirmar
                            etiqueta={t("compras.pagar")}
                            clase="chip is-primario"
                            consecuencia={t("compras.pagar_que_pasa", { monto: dinero(c.total, c.moneda) })}
                            confirmar={t("compras.pagar_si")}
                            onConfirmar={() => void pagar(c)}
                            ocupado={pagandoId === c.id}
                            ocupadoTexto={t("comun.registrando")}
                          />
                        )}
                        <button
                          type="button"
                          className="chip"
                          aria-expanded={masAbiertoId === c.id}
                          aria-label={t("comun.cancelar_mas")}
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
                        {t("compras.corregir")}
                      </button>
                      <CorregirCosto
                        modo="compra"
                        etiqueta={t("compras.corregir_precios")}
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
function useEstadoDeCompra() {
  const t = useTranslations("negocio");
  const idioma = useLocale();

  return (c: Compra, hoy: string): { texto: string; tono: "ok" | "mal" | "av" | "neutro" } => {
    if (c.estado === "anulada") return { texto: t("comun.anulada"), tono: "neutro" };
    if (c.movimiento_id) return { texto: t("compras.pagada"), tono: "ok" };
    if (!c.vence_el) return { texto: t("compras.por_pagar"), tono: "av" };
    const fecha = diaMes(c.vence_el, idioma);
    return c.vence_el < hoy
      ? { texto: t("comun.vencio", { fecha }), tono: "mal" }
      : { texto: t("comun.vence", { fecha }), tono: "av" };
  };
}
