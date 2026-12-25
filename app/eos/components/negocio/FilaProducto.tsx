"use client";

import { useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ImageIcon, MoreHorizontal, Scale, X } from "lucide-react";
import { useTranslations } from "use-intl";

import { useEscape } from "../useEscape";
import { achicarFoto } from "./foto";
import { leerCasilla } from "@/lib/regional/formato";
import { calcularMargen } from "@/lib/erp/margen";
import { tasaValida } from "@/lib/erp/impuestos";
import Confirmar from "./Confirmar";
import type { Producto } from "./tipos";
import { useMargen } from "./useMargen";
import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";

/**
 * Una fila del catálogo, con sus dos formas de corregir.
 *
 * ============================================================
 * EDITAR Y AJUSTAR NO SON LO MISMO
 * ============================================================
 *
 * Y por eso son dos botones y no uno.
 *
 * **Editar** cambia lo que el producto ES: cómo se llama, cuánto sale, qué IVA
 * lleva. Se corrige y listo, no hay nada que explicar.
 *
 * **Ajustar** cambia cuántos HAY, y eso es un hecho del depósito, no del
 * catálogo. Deja un movimiento con su motivo, igual que una venta o una compra,
 * porque es la única forma de que dentro de seis meses alguien pueda explicar
 * por qué el sistema dice 12 y en el estante hay 9.
 *
 * Mezclarlos en un solo formulario —un campo "stock" al lado del precio— haría
 * que corregir un precio y corregir un inventario se sientan igual de livianos,
 * y uno de los dos no lo es. El servidor tampoco lo permite: la ruta que edita
 * el producto no puede escribir `stock_actual`.
 */

type Props = {
  producto: Producto;
  /** Días que alcanza el stock al ritmo de venta. Solo llega para los que se acaban pronto. */
  diasRestantes?: number;
  onCambio: () => void;
};

/**
 * Cuánto alcanza el stock, en una palabra y con el color de lo que pide.
 *
 * Los días salen de `lib/erp/agotamiento` y solo existen para lo que se acaba
 * en las próximas dos semanas. Del resto no se dice un número que no se
 * calculó: se dice el estado.
 */
type Alcance = "servicio" | "sobrepedido" | "sin_stock" | "dias" | "bajo_minimo" | "alcanza";

function alcance(p: Producto, dias: number | undefined): { clave: Alcance; tono: "ok" | "mal" | "av" | "neutro" } {
  if (!p.controla_stock) return { clave: "servicio", tono: "neutro" };
  if (p.stock_actual < 0) return { clave: "sobrepedido", tono: "mal" };
  if (p.stock_actual === 0) return { clave: "sin_stock", tono: "mal" };
  if (dias !== undefined) return { clave: "dias", tono: dias <= 7 ? "mal" : "av" };
  if (p.bajo_minimo) return { clave: "bajo_minimo", tono: "av" };
  return { clave: "alcanza", tono: "ok" };
}

export default function FilaProducto({ producto, diasRestantes, onCambio }: Props) {
  const t = useTranslations("negocio");
  const tc = useTranslations("common.acciones");
  const { delServidor } = useErrores();
  const { dinero, numero } = useFormato();
  const textoDeMargen = useMargen();
  const [modo, setModo] = useState<"ver" | "editar" | "ajustar">("ver");
  const [masAbierto, setMasAbierto] = useState(false);
  /** La foto grande, encima de todo. Se cierra tocando afuera o con Escape. */
  const [verFoto, setVerFoto] = useState(false);
  useEscape(verFoto, () => setVerFoto(false));

  /** La baja es lógica: las ventas que ya lo nombran no se tocan. */
  async function darDeBaja() {
    const respuesta = await fetch(`/api/erp/productos/${producto.id}`, { method: "DELETE" });

    if (!respuesta.ok) {
      const datos = await respuesta.json().catch(() => null);
      window.alert(delServidor(datos?.error, t("producto.no_baja")));
      return;
    }

    onCambio();
  }
  const [aviso, setAviso] = useState("");

  const margen = calcularMargen({
    costo: producto.costo,
    precio_venta: producto.precio_venta,
    iva: tasaValida(producto.iva),
    moneda: producto.moneda,
  });
  const estado = alcance(producto, diasRestantes);

  function listo(mensaje: string) {
    setModo("ver");
    setMasAbierto(false);
    setAviso(mensaje);
    onCambio();
    window.setTimeout(() => setAviso(""), 4000);
  }

  return (
    <div className="neg-tabla-fila es-productos" role="row">
      <span className="neg-tabla-principal prod-principal">
        {/*
          La foto, chica (v232). En la lista mide lo mismo que una línea de
          texto doble: identifica el producto sin empujar al resto. Tocarla
          la abre grande. Sin foto, un recuadro punteado del mismo tamaño
          para que las filas no se desalineen.
        */}
        {producto.foto_url ? (
          <button
            type="button"
            className="prod-foto"
            onClick={() => setVerFoto(true)}
            aria-label={t("producto.ver_foto", { nombre: producto.nombre })}
          >
            {/* eslint-disable-next-line @next/next/no-img-element -- enlace firmado de Storage, cambia cada hora */}
            <img src={producto.foto_url} alt="" loading="lazy" />
          </button>
        ) : (
          <span className="prod-foto is-vacia" title={t("producto.sin_foto")} aria-hidden="true">
            <ImageIcon size={15} />
          </span>
        )}
        <span className="prod-texto">
        {producto.nombre}
        <small>
          {producto.categoria ? <span className="prod-categoria">{producto.categoria}</span> : null}
          {producto.marca ? <span className="prod-categoria">{producto.marca}</span> : null}
          {producto.codigo ? `${producto.codigo} · ` : ""}
          {t("comun.iva", { tasa: String(producto.iva) })}
          {producto.costo != null && producto.costo > 0
            ? ` · ${t("producto.costo_de", { monto: dinero(producto.costo, producto.moneda) })}`
            : ""}
          {producto.precio_mayorista != null
            ? ` · ${t("producto.mayorista_de", { monto: dinero(producto.precio_mayorista, producto.moneda) })}`
            : ""}
        </small>
        {aviso && <span className="neg-inline-success" role="status"><Check size={12} /> {aviso}</span>}
        </span>
      </span>

      {/*
        La foto grande va por un portal al contenedor de la app: la página
        entra con una animación que deja un `transform`, y eso encierra a
        cualquier `position: fixed` dentro de la tabla. Va a `.eos-app` y
        no a `body` para conservar los colores del tema (día o noche).
      */}
      {verFoto &&
        producto.foto_url &&
        typeof document !== "undefined" &&
        createPortal(
        <div className="prod-foto-capa" role="dialog" aria-label={t("producto.foto_de", { nombre: producto.nombre })} onClick={() => setVerFoto(false)}>
          <div className="prod-foto-grande" onClick={(e) => e.stopPropagation()}>
            <div className="prod-foto-grande-cab">
              <b>{producto.nombre}</b>
              <button type="button" className="mas-btn" onClick={() => setVerFoto(false)} aria-label={tc("cerrar")}>
                <X size={16} />
              </button>
            </div>
            {/* eslint-disable-next-line @next/next/no-img-element -- enlace firmado de Storage */}
            <img src={producto.foto_url} alt={producto.nombre} />
            <small>
              {producto.categoria ? `${producto.categoria} · ` : ""}
              {producto.marca ? `${producto.marca} · ` : ""}
              {dinero(producto.precio_venta, producto.moneda)}
              {producto.precio_mayorista != null
                ? ` · ${t("producto.mayorista_de", { monto: dinero(producto.precio_mayorista, producto.moneda) })}`
                : ""}
            </small>
          </div>
        </div>,
          document.querySelector(".eos-app") ?? document.body,
        )}

      <span className="n neg-tabla-monto">{dinero(producto.precio_venta, producto.moneda)}</span>

      {/*
        Cuánto se gana con este producto, calculado solo.

        Va al lado del precio y no escondido en la ficha porque es el número
        que decide si conviene seguir vendiéndolo, y hasta ahora había que
        sacarlo a mano — mal, casi siempre, porque la resta obvia no descuenta
        el IVA y da una ganancia que no existe.
      */}
      <span
        data-etiqueta={t("catalogo.margen")}
        className={`n${margen.conocido && margen.pierde ? " neg-tabla-perdida" : ""}`}
        title={
          margen.conocido
            ? t("producto.ganas", { monto: dinero(margen.ganancia, producto.moneda) })
            : textoDeMargen.texto(margen)
        }
      >
        {margen.conocido ? `${Math.round(margen.margen)}%` : "—"}
      </span>

      <span data-etiqueta={t("catalogo.stock")} className={`n${producto.controla_stock && producto.stock_actual < 0 ? " neg-tabla-perdida" : ""}`}>
        {producto.controla_stock ? numero(producto.stock_actual, 3) : "—"}
      </span>

      <span>
        <span className={`neg-pill is-${estado.tono}`}>{estado.clave === "sobrepedido"
            ? t("ventas.sobrepedido")
            : t(`producto.alcance.${estado.clave}`, { dias: diasRestantes ?? 0 })}</span>
      </span>

      <div className="neg-tabla-acciones">
        {modo === "ver" && (
          <>
            <button type="button" className="chip" onClick={() => setModo("editar")}>
              {tc("editar")}
            </button>
            <button
              type="button"
              className="chip"
              aria-expanded={masAbierto}
              aria-label={t("comun.cancelar_mas")}
              onClick={() => setMasAbierto((v) => !v)}
            >
              <MoreHorizontal size={13} />
            </button>
          </>
        )}
      </div>

      {/*
        Ajustar y dar de baja, detrás de "⋯": lo que se usa cuando el depósito
        no coincide o un producto se cargó por error.

        Dar de baja, con la consecuencia adentro. La ruta existía desde siempre
        y ninguna pantalla la llamaba: un catálogo del que no se puede sacar
        nada junta duplicados hasta que el informe de ventas deja de significar
        algo. La baja es lógica, no un borrado: las ventas viejas apuntan acá y
        borrarlo dejaría el historial sin nombres. Eso se dice, porque es la
        diferencia entre "lo perdí" y "lo saqué de la lista".

        Llevar inventario o no se cambia en Editar, junto con el resto de lo
        que el producto ES.
      */}
      {modo === "ver" && masAbierto && (
        <div className="neg-tabla-mas">
          {producto.controla_stock && (
            <button type="button" className="chip" onClick={() => setModo("ajustar")}>
              <Scale size={11} style={{ display: "inline", marginRight: 3, verticalAlign: -1 }} />
              {t("producto.ajustar_stock")}
            </button>
          )}
          <Confirmar
            etiqueta={t("producto.baja")}
            peligro
            consecuencia={t("producto.baja_que_pasa", { nombre: producto.nombre })}
            confirmar={t("producto.baja_si")}
            onConfirmar={() => void darDeBaja()}
          />
        </div>
      )}

      {modo === "editar" && (
        <div className="neg-tabla-extra">
          <Editar
            producto={producto}
            onCerrar={() => {
              setModo("ver");
              // La foto se guarda sola al elegirla: al cerrar sin guardar, igual hay que verla en la lista.
              onCambio();
            }}
            onListo={() => {
              listo(t("producto.guardado"));
            }}
          />
        </div>
      )}

      {modo === "ajustar" && (
        <div className="neg-tabla-extra">
          <Ajustar
            producto={producto}
            onCerrar={() => setModo("ver")}
            onListo={() => {
              listo(t("producto.stock_listo"));
            }}
          />
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Editar({
  producto,
  onCerrar,
  onListo,
}: {
  producto: Producto;
  onCerrar: () => void;
  onListo: () => void;
}) {
  const t = useTranslations("negocio");
  const tc = useTranslations("common.acciones");
  const formato = useFormato();
  const { deGuardado, delServidor } = useErrores();
  const textoDeMargen = useMargen();
  const { moneda } = producto;
  const [nombre, setNombre] = useState(producto.nombre);
  const [precio, setPrecio] = useState(formato.paraEditar(producto.precio_venta, moneda));
  const [mayorista, setMayorista] = useState(formato.paraEditar(producto.precio_mayorista, moneda));
  const [costo, setCosto] = useState(formato.paraEditar(producto.costo, moneda));
  const [iva, setIva] = useState<0 | 5 | 10>(producto.iva);
  const [minimo, setMinimo] = useState(String(producto.stock_minimo ?? 0));

  /*
   * Todo lo que la ruta acepta, editable.
   *
   * El formulario tenía cinco campos de los once que
   * `PATCH /api/erp/productos/[id]` sabe escribir. Los que faltaban —código,
   * unidad, descripción y si lleva inventario— no son campos avanzados: son
   * los que hacen que el catálogo sea el de ESTE negocio. Sin ellos, un
   * producto cargado mal se arreglaba borrándolo y creándolo de nuevo, y con
   * eso se perdía su historial de ventas.
   */
  const [codigo, setCodigo] = useState(producto.codigo ?? "");
  const [unidad, setUnidad] = useState(producto.unidad ?? "unidad");
  const [descripcion, setDescripcion] = useState(producto.descripcion ?? "");
  const [categoria, setCategoria] = useState(producto.categoria ?? "");
  const [marca, setMarca] = useState(producto.marca ?? "");
  /*
   * La foto se sube apenas se elige, aparte del resto del formulario: es un
   * archivo, no un campo, y esperar a "Guardar" haría que un error del
   * formulario se llevara puesta la foto. Cambia en el acto y se ve al cerrar.
   */
  const [fotoUrl, setFotoUrl] = useState<string | null>(producto.foto_url ?? null);
  const [subiendoFoto, setSubiendoFoto] = useState(false);
  const [errorFoto, setErrorFoto] = useState("");
  const inputFotoRef = useRef<HTMLInputElement | null>(null);

  async function elegirFoto(archivo: File | undefined) {
    if (!archivo) return;
    setSubiendoFoto(true);
    setErrorFoto("");
    try {
      const { tipo, base64 } = await achicarFoto(archivo);
      const r = await fetch(`/api/erp/productos/${producto.id}/foto`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ tipo, base64 }),
      });
      const datos = await r.json().catch(() => null);
      if (!r.ok) {
        setErrorFoto(delServidor(datos?.error, t("producto.foto.no_guardo")));
        return;
      }
      setFotoUrl(datos?.foto_url ?? null);
    } catch (e) {
      // `achicarFoto` explica en español qué tiene de malo el archivo.
      setErrorFoto(delServidor(e instanceof Error ? e.message : null, t("producto.foto.no_guardo")));
    } finally {
      setSubiendoFoto(false);
      if (inputFotoRef.current) inputFotoRef.current.value = "";
    }
  }

  async function sacarFoto() {
    setSubiendoFoto(true);
    setErrorFoto("");
    try {
      const r = await fetch(`/api/erp/productos/${producto.id}/foto`, { method: "DELETE" });
      const datos = await r.json().catch(() => null);
      if (!r.ok) {
        setErrorFoto(delServidor(datos?.error, t("producto.foto.no_saco")));
        return;
      }
      setFotoUrl(null);
    } catch {
      setErrorFoto(t("producto.foto.no_saco"));
    } finally {
      setSubiendoFoto(false);
    }
  }
  const [controlaStock, setControlaStock] = useState(producto.controla_stock);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  /*
   * El margen se recalcula mientras escribe, no al guardar.
   *
   * Es el momento en que sirve: la pregunta "¿a cuánto lo pongo?" se contesta
   * moviendo el precio y mirando qué pasa con la ganancia. Mostrarlo recién
   * después de guardar obligaría a guardar, mirar, volver a entrar y corregir.
   */
  const margenEnVivo = calcularMargen({
    costo: formato.leerDinero(costo, moneda),
    precio_venta: formato.leerDinero(precio, moneda),
    iva: tasaValida(iva),
    moneda: producto.moneda,
  });

  async function guardar() {
    if (!nombre.trim()) {
      setError(t("producto.falta_nombre"));
      return;
    }

    setGuardando(true);
    setError("");

    try {
      const respuesta = await fetch(`/api/erp/productos/${producto.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: nombre.trim(),
          precio_venta: leerCasilla(formato, precio, moneda) ?? 0,
          // Vacío significa "sin precio mayorista", no cero: un mayorista en
          // cero se mostraría como "gratis al por mayor", que es falso.
          precio_mayorista: leerCasilla(formato, mayorista, moneda),
          // Vacío significa "no sé cuánto me cuesta", que es distinto de cero:
          // un costo en cero mostraría 100% de margen, que es falso.
          costo: leerCasilla(formato, costo, moneda),
          iva,
          codigo: codigo.trim(),
          unidad: unidad.trim() || "unidad",
          descripcion: descripcion.trim(),
          categoria: categoria.trim(),
          marca: marca.trim(),
          controla_stock: controlaStock,
          // El mínimo se manda también cuando el inventario se ACABA de
          // prender: si no, quedaría el valor viejo, que puede ser cualquiera.
          ...(controlaStock ? { stock_minimo: Number(minimo) || 0 } : {}),
        }),
      });

      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(delServidor(datos?.error, deGuardado(null)));
        return;
      }

      onListo();
    } catch (err) {
      setError(deGuardado(err));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="fila-editor">
      <div className="prod-foto-editor">
        {fotoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element -- enlace firmado de Storage
          <img className="prod-foto-muestra" src={fotoUrl} alt={t("producto.foto_de", { nombre: producto.nombre })} />
        ) : (
          <span className="prod-foto-muestra is-vacia" aria-hidden="true">
            <ImageIcon size={18} />
          </span>
        )}
        <div className="prod-foto-acciones">
          <span className="prod-foto-titulo">{t("producto.foto.titulo")}</span>
          <span className="prod-foto-ayuda">{t("producto.foto.ayuda")}</span>
          <div className="chip-row" style={{ marginBottom: 0 }}>
            <label className={`chip prod-foto-subir${subiendoFoto ? " is-ocupado" : ""}`}>
              {subiendoFoto ? tc("guardando") : fotoUrl ? t("producto.foto.cambiar") : t("producto.foto.agregar")}
              <input
                ref={inputFotoRef}
                type="file"
                accept="image/jpeg,image/png,image/webp,image/heic,image/heif"
                disabled={subiendoFoto}
                onChange={(e) => void elegirFoto(e.target.files?.[0])}
              />
            </label>
            {fotoUrl && (
              <button type="button" className="chip" disabled={subiendoFoto} onClick={() => void sacarFoto()}>
                {t("producto.foto.sacar")}
              </button>
            )}
          </div>
          {errorFoto && <span className="neg-error" role="alert">{errorFoto}</span>}
        </div>
      </div>

      <div className="fila-editor-campos">
        <input
          className="neg-input"
          value={nombre}
          maxLength={200}
          autoFocus
          placeholder={t("catalogo.nombre")}
          onChange={(e) => setNombre(e.target.value)}
        />

        <input
          className="neg-input neg-cantidad"
          inputMode="decimal"
          value={costo}
          placeholder={t("producto.costo")}
          title={t("producto.costo_ayuda")}
          onChange={(e) => setCosto(e.target.value)}
        />

        <input
          className="neg-input neg-cantidad"
          inputMode="decimal"
          value={precio}
          placeholder={t("comun.precio")}
          title={t("producto.precio_ayuda")}
          onChange={(e) => setPrecio(e.target.value)}
        />

        <input
          className="neg-input neg-cantidad"
          inputMode="decimal"
          value={mayorista}
          placeholder={t("catalogo.mayorista_opcional")}
          title={t("catalogo.mayorista_ayuda")}
          onChange={(e) => setMayorista(e.target.value)}
        />

        <select
          className="neg-input neg-cantidad"
          value={iva}
          onChange={(e) => setIva(Number(e.target.value) as 0 | 5 | 10)}
        >
          <option value={10}>{t("comun.iva", { tasa: "10" })}</option>
          <option value={5}>{t("comun.iva", { tasa: "5" })}</option>
          <option value={0}>{t("comun.iva", { tasa: "0" })}</option>
        </select>

        {controlaStock && (
          <input
            className="neg-input neg-cantidad"
            type="number"
            min={0}
            value={minimo}
            placeholder={t("producto.minimo")}
            title={t("producto.minimo_ayuda")}
            onChange={(e) => setMinimo(e.target.value)}
          />
        )}

        <input
          className="neg-input neg-cantidad"
          value={codigo}
          maxLength={60}
          placeholder={t("producto.codigo")}
          title={t("producto.codigo_ayuda")}
          onChange={(e) => setCodigo(e.target.value)}
        />

        <input
          className="neg-input neg-cantidad"
          value={unidad}
          maxLength={20}
          placeholder={t("producto.unidad")}
          title={t("producto.unidad_ayuda")}
          onChange={(e) => setUnidad(e.target.value)}
        />

        <input
          className="neg-input neg-cantidad"
          value={categoria}
          maxLength={60}
          placeholder={t("catalogo.categoria")}
          title={t("producto.categoria_ayuda")}
          aria-label={t("catalogo.categoria")}
          list="categorias-catalogo"
          onChange={(e) => setCategoria(e.target.value)}
        />

        <input
          className="neg-input neg-cantidad"
          value={marca}
          maxLength={60}
          placeholder={t("catalogo.marca_opcional")}
          title={t("producto.marca_ayuda")}
          aria-label={t("catalogo.marca")}
          list="marcas-catalogo"
          onChange={(e) => setMarca(e.target.value)}
        />

        <input
          className="neg-input"
          value={descripcion}
          maxLength={500}
          placeholder={t("producto.descripcion")}
          onChange={(e) => setDescripcion(e.target.value)}
        />

        {/*
          Llevar inventario o no.

          Es lo que faltaba para poder arreglar un producto que entró por una
          venta —esos nacen sin control de stock, porque nadie dijo cuántos
          hay— sin borrarlo y volver a cargarlo perdiendo su historial.
        */}
        <label
          className="fila-editor-check"
          title={t("producto.inventario_ayuda")}
        >
          <input
            type="checkbox"
            checked={controlaStock}
            onChange={(e) => setControlaStock(e.target.checked)}
          />
          {t("producto.inventario")}
        </label>
      </div>

      {/*
        La ganancia, mientras escribe.

        Es el momento en que sirve: la pregunta "¿a cuánto lo pongo?" se
        contesta moviendo el precio y mirando qué pasa. Mostrarlo recién al
        guardar obligaría a guardar, mirar, volver a entrar y corregir.
      */}
      <p
        className={`fila-margen${
          margenEnVivo.conocido && margenEnVivo.pierde ? " is-perdida" : ""
        }`}
      >
        {textoDeMargen.texto(margenEnVivo)}
        {margenEnVivo.conocido && (
          <span className="fila-margen-detalle">
            {" · "}
            {textoDeMargen.porUnidad(margenEnVivo, moneda)}
          </span>
        )}
      </p>

      {/*
        Se dice por qué no está el stock acá. Sin esta línea, quien busca
        corregir "12 que en realidad son 9" abre este formulario, no lo
        encuentra y concluye que el sistema no lo deja.
      */}
      {controlaStock && (
        <p className="fila-editor-nota">
          {t.rich("producto.existencias", { b: (x) => <strong>{x}</strong> })}
        </p>
      )}

      {error && <p className="anular-error" role="alert">{error}</p>}

      <div className="anular-acciones">
        <button type="button" className="chip active" disabled={guardando} onClick={guardar}>
          {guardando ? tc("guardando") : tc("guardar")}
        </button>
        <button type="button" className="chip" disabled={guardando} onClick={onCerrar}>
          {tc("cancelar")}
        </button>
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */

function Ajustar({
  producto,
  onCerrar,
  onListo,
}: {
  producto: Producto;
  onCerrar: () => void;
  onListo: () => void;
}) {
  const t = useTranslations("negocio.ajuste");
  const tc = useTranslations("common.acciones");
  const { delServidor } = useErrores();
  const { numero } = useFormato();
  const [forma, setForma] = useState<"conteo" | "merma">("conteo");
  const [valor, setValor] = useState("");
  const [motivo, setMotivo] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");

  async function ajustar() {
    const cuantos = Number(valor);

    if (!valor.trim() || !Number.isFinite(cuantos)) {
      setError(forma === "conteo" ? t("cuantos_conteo") : t("cuantos_merma"));
      return;
    }

    if (forma === "conteo" && cuantos < 0) {
      setError(t("negativo"));
      return;
    }

    if (forma === "merma" && cuantos <= 0) {
      setError(t("positivo"));
      return;
    }

    if (motivo.trim().length < 3) {
      setError(t("falta_motivo"));
      return;
    }

    setEnviando(true);
    setError("");

    try {
      const respuesta = await fetch(`/api/erp/productos/${producto.id}/ajustar`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          forma === "conteo"
            ? { stock_contado: cuantos, motivo: motivo.trim() }
            : // La merma se escribe en positivo y se manda en negativo: nadie
              // piensa "menos tres" cuando se le rompen tres.
              { delta: -cuantos, motivo: motivo.trim() },
        ),
      });

      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(delServidor(datos?.error, t("fallo")));
        return;
      }

      onListo();
    } catch {
      setError(t("fallo"));
    } finally {
      setEnviando(false);
    }
  }

  return (
    <div className="fila-editor">
      <div className="chip-row">
        <button
          type="button"
          className={`chip${forma === "conteo" ? " active" : ""}`}
          onClick={() => setForma("conteo")}
        >
          {t("conte")}
        </button>
        <button
          type="button"
          className={`chip${forma === "merma" ? " active" : ""}`}
          onClick={() => setForma("merma")}
        >
          {t("perdieron")}
        </button>
      </div>

      <p className="fila-editor-nota">
        {forma === "conteo"
          ? t("sistema_dice", { stock: numero(producto.stock_actual, 3) })
          : t("merma_ayuda")}
      </p>

      <div className="fila-editor-campos">
        <input
          className="neg-input neg-cantidad"
          type="number"
          min={0}
          value={valor}
          autoFocus
          placeholder={forma === "conteo" ? t("contados") : t("perdidos")}
          onChange={(e) => {
            setValor(e.target.value);
            if (error) setError("");
          }}
        />

        <input
          className="neg-input"
          value={motivo}
          maxLength={300}
          placeholder={forma === "conteo" ? t("motivo_conteo") : t("motivo_merma")}
          onChange={(e) => {
            setMotivo(e.target.value);
            if (error) setError("");
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") ajustar();
            if (e.key === "Escape") onCerrar();
          }}
        />
      </div>

      {error && <p className="anular-error" role="alert">{error}</p>}

      <div className="anular-acciones">
        <button type="button" className="chip active" disabled={enviando} onClick={ajustar}>
          {enviando ? t("ajustando") : t("ajustar")}
        </button>
        <button type="button" className="chip" disabled={enviando} onClick={onCerrar}>
          {tc("cancelar")}
        </button>
      </div>
    </div>
  );
}
