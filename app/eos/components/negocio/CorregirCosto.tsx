"use client";

import { useState } from "react";
import { Check, Pencil, X } from "lucide-react";
import { useTranslations } from "use-intl";

import { leerCasilla } from "@/lib/regional/formato";
import { calcularMargen } from "@/lib/erp/margen";
import { tasaValida } from "@/lib/erp/impuestos";

import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import { useMargen } from "./useMargen";

/**
 * Corregir lo que se cargó mal, en una venta o en una compra.
 *
 * ============================================================
 * POR QUÉ EXISTE
 * ============================================================
 *
 * Lo pidió Sofía, que usa EOS para su negocio: "poder editar si cargué mal el
 * costo". Son dos agujeros distintos con la misma forma.
 *
 * En VENTAS, cada línea congela el costo que el producto tenía al venderse,
 * para que la subida de un proveedor no cambie el margen de una venta de la
 * semana pasada. El efecto secundario es que un costo mal tipeado queda mal
 * para siempre: arreglar la ficha no arregla lo ya vendido.
 *
 * En COMPRAS, el precio que se paga ES el costo. Un número mal tipeado se
 * convierte en el costo del producto, en el margen de todo lo que se venda
 * después y en un gasto del panel.
 *
 * Corregir un error de carga no es reescribir la historia; es escribirla bien.
 *
 * ============================================================
 * UN SOLO COMPONENTE PARA LAS DOS
 * ============================================================
 *
 * Porque la pantalla es la misma —una lista de líneas con un número editable y
 * el margen al lado— y dos copias divergen: se arregla un detalle en ventas y
 * seis meses después alguien descubre que en compras nunca se arregló.
 *
 * Lo que cambia entre las dos va en esta tabla y en ningún otro lado.
 */

const MODOS = {
  venta: {
    campo: "costo_unitario" as const,
    lista: "costos" as const,
    ruta: (id: string) => `/api/erp/ventas/${id}/costos`,
    // En una venta, vacío es "no sé cuánto costó" — legítimo y distinto de
    // cero, que mostraría 100% de margen.
    permiteVacio: true,  },
  compra: {
    campo: "precio_unitario" as const,
    lista: "precios" as const,
    ruta: (id: string) => `/api/erp/compras/${id}/precios`,
    // Una compra sin precio no existe: algo se pagó.
    permiteVacio: false,  },
};

type Item = {
  id: string;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  iva: number;
  costo_unitario?: number | null;
};

export default function CorregirCosto({
  modo,
  documentoId,
  moneda,
  items,
  onCorregido,
  etiqueta,
}: {
  modo: keyof typeof MODOS;
  documentoId: string;
  moneda: string;
  items: Item[];
  onCorregido: () => void;
  /** El texto del botón, cuando el lugar pide uno más explícito que el de siempre. */
  etiqueta?: string;
}) {
  const t = useTranslations("negocio.costo");
  const tc = useTranslations("common.acciones");
  const formato = useFormato();
  const { deGuardado, delServidor } = useErrores();
  const textoDeMargen = useMargen();
  const config = MODOS[modo];

  const [abierto, setAbierto] = useState(false);
  const [valores, setValores] = useState<Record<string, string>>({});
  const [tambienProducto, setTambienProducto] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  function valorInicial(item: Item): string {
    const actual = modo === "venta" ? item.costo_unitario : item.precio_unitario;
    return formato.paraEditar(actual, moneda);
  }

  function abrir() {
    setValores(Object.fromEntries(items.map((i) => [i.id, valorInicial(i)])));
    setError("");
    setAbierto(true);
  }

  async function guardar() {
    if (guardando) return;

    if (!config.permiteVacio && items.some((i) => (valores[i.id] ?? "").trim() === "")) {
      setError(t("faltan"));
      return;
    }

    setGuardando(true);
    setError("");

    try {
      const respuesta = await fetch(config.ruta(documentoId), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          [config.lista]: items.map((i) => ({
            item_id: i.id,
            [config.campo]: leerCasilla(formato, valores[i.id] ?? "", moneda),
          })),
          actualizar_producto: tambienProducto,
        }),
      });

      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(delServidor(datos?.error, t("fallo")));
        return;
      }

      setAbierto(false);
      onCorregido();
    } catch (err) {
      setError(deGuardado(err));
    } finally {
      setGuardando(false);
    }
  }

  if (!abierto) {
    return (
      <button type="button" className="chip" onClick={abrir}>
        <Pencil size={13} /> {etiqueta ?? (modo === "venta" ? t("boton_venta") : tc("editar"))}
      </button>
    );
  }

  return (
    <div className="neg-costos">
      <div className="neg-costos-titulo">
        {t(`titulo_${modo}`)}
        <button type="button" className="chip" onClick={() => setAbierto(false)} aria-label={tc("cerrar")}>
          <X size={13} />
        </button>
      </div>

      {items.map((item) => {
        /*
         * El margen se recalcula mientras escribe, con la misma función que la
         * ficha del producto y que los indicadores. Es lo que le dice si el
         * número que está tipeando tiene sentido antes de guardarlo.
         *
         * En una compra no hay precio de venta a mano, así que no hay margen
         * que mostrar: se muestra el total de la línea, que es lo que cambia.
         */
        const escrito = valores[item.id]?.trim() ?? "";
        const numero = formato.leerDinero(escrito, moneda);

        const margen =
          modo === "venta"
            ? calcularMargen({
                costo: numero,
                precio_venta: item.precio_unitario,
                iva: tasaValida(item.iva),
                moneda,
              })
            : null;

        return (
          <label className="neg-costos-fila" key={item.id}>
            <span className="neg-costos-nombre">
              {item.descripcion}
              <small>
                {t(`referencia_${modo}`, { monto: formato.dinero(item.precio_unitario, moneda) })}
                {" · "}
                {t("unidades", { cantidad: formato.numero(item.cantidad, 3), una: item.cantidad === 1 ? "si" : "no" })}
              </small>
            </span>

            <input
              className="neg-input"
              inputMode="decimal"
              placeholder={t(`marcador_${modo}`)}
              value={valores[item.id] ?? ""}
              onChange={(e) =>
                setValores((previo) => ({
                  ...previo,
                  [item.id]: e.target.value,
                }))
              }
            />

            <small
              className={`fila-margen${margen?.conocido && margen.pierde ? " is-perdida" : ""}`}
            >
              {margen
                ? textoDeMargen.texto(margen)
                : numero === null
                  ? t("falta_precio")
                  : t("linea_pasa", { monto: formato.dinero(numero * item.cantidad, moneda) })}
            </small>
          </label>
        );
      })}

      <label className="neg-check">
        <input
          type="checkbox"
          checked={tambienProducto}
          onChange={(e) => setTambienProducto(e.target.checked)}
        />
        {t(`casilla_${modo}`)}
      </label>
      <p className="neg-costos-nota">{t(`nota_${modo}`)}</p>

      {error && <p className="neg-error" role="alert">{error}</p>}

      <button type="button" className="reco-btn" disabled={guardando} onClick={guardar}>
        <Check size={14} /> {guardando ? tc("guardando") : tc("guardar")}
      </button>
    </div>
  );
}
