"use client";

import { useMemo, useState } from "react";
import { Check, PackagePlus } from "lucide-react";
import { useTranslations } from "use-intl";

import { leerCasilla } from "@/lib/regional/formato";
import { conceptosSinCatalogo, type CompraParaCatalogo } from "@/lib/erp/conceptos-sin-catalogo";
import { calcularMargen } from "@/lib/erp/margen";

import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import { useMargen } from "./useMargen";

/**
 * Pasar al catálogo lo que se compró escribiendo el concepto a mano.
 *
 * Una compra con un concepto libre no crea el producto, y quien empezó así ve
 * Productos vacío. Acá se ofrece cada concepto suelto con lo que ya se sabe
 * —costo y cantidad comprada— y se pide solo el precio de venta.
 *
 * Lo que se cargue sin precio de venta se saltea y sigue ofrecido: un producto
 * con precio cero vendería gratis sin avisar.
 */

type Fila = { nombre: string; precio: string; stock: string; llevaStock: boolean };

export default function PasarAlCatalogo({
  compras,
  nombresDelCatalogo,
  onCambio,
}: {
  compras: CompraParaCatalogo[];
  nombresDelCatalogo: string[];
  onCambio: () => void;
}) {
  const t = useTranslations("negocio.pasar");
  const tn = useTranslations("negocio.catalogo");
  const tc = useTranslations("common.acciones");
  const formato = useFormato();
  const { deGuardado } = useErrores();
  const textoDeMargen = useMargen();
  const conceptos = useMemo(
    () => conceptosSinCatalogo(compras, nombresDelCatalogo),
    [compras, nombresDelCatalogo],
  );

  const [abierto, setAbierto] = useState(false);
  const [filas, setFilas] = useState<Record<string, Fila>>({});
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [exito, setExito] = useState("");

  function fila(clave: string, nombre: string, cantidad: number): Fila {
    return filas[clave] ?? { nombre, precio: "", stock: String(cantidad), llevaStock: true };
  }

  function cambiar(clave: string, base: Fila, cambio: Partial<Fila>) {
    setFilas((actual) => ({ ...actual, [clave]: { ...base, ...cambio } }));
  }

  async function guardar() {
    setError("");
    setExito("");

    // Se leen todos los precios antes de mandar el primero: uno mal escrito no deja la carga por la mitad.
    const precios = new Map<string, number | null>();
    try {
      for (const c of conceptos) {
        precios.set(c.clave, leerCasilla(formato, fila(c.clave, c.nombre, c.cantidad).precio, c.moneda));
      }
    } catch (err) {
      setError(deGuardado(err));
      return;
    }

    setGuardando(true);

    let creados = 0;
    const fallidos: string[] = [];

    for (const c of conceptos) {
      const f = fila(c.clave, c.nombre, c.cantidad);
      const precio = precios.get(c.clave);
      if (!precio || !f.nombre.trim()) continue;

      try {
        const respuesta = await fetch("/api/erp/productos", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            nombre: f.nombre,
            precio_venta: precio,
            costo: c.costo,
            iva: c.iva,
            moneda: c.moneda,
            controla_stock: f.llevaStock,
            stock_actual: f.llevaStock ? Number(f.stock) || 0 : 0,
          }),
        });

        if (respuesta.ok) creados += 1;
        else fallidos.push(f.nombre);
      } catch {
        fallidos.push(f.nombre);
      }
    }

    setGuardando(false);

    if (creados === 0 && fallidos.length === 0) {
      setError(t("falta_precio"));
      return;
    }

    if (creados > 0) {
      setFilas({});
      setExito(t("listo", { cantidad: creados }));
      onCambio();
    }

    if (fallidos.length > 0) {
      setError(t("fallidos", { nombres: fallidos.join(", ") }));
    }
  }

  if (conceptos.length === 0) {
    return exito ? (
      <p className="neg-feedback is-ok" role="status">
        <Check size={15} /> {exito}
      </p>
    ) : null;
  }

  return (
    <div className="neg-empty-state" style={{ alignItems: "stretch", textAlign: "left" }}>
      <strong>
        <PackagePlus size={16} style={{ display: "inline", marginRight: 6, verticalAlign: -3 }} />
        {t("titulo", { cantidad: conceptos.length })}
      </strong>
      <p>
        {t("ayuda")}
      </p>

      {exito && (
        <p className="neg-feedback is-ok" role="status">
          <Check size={15} /> {exito}
        </p>
      )}

      {!abierto ? (
        <button type="button" className="chip active" onClick={() => setAbierto(true)}>
          {t("pasar")}
        </button>
      ) : (
        <>
          {conceptos.map((c) => {
            const f = fila(c.clave, c.nombre, c.cantidad);
            const margen = calcularMargen({
              costo: c.costo,
              precio_venta: formato.leerDinero(f.precio, c.moneda),
              iva: c.iva,
              moneda: c.moneda,
            });

            return (
              <div className="neg-manual-item" key={c.clave}>
                <label className="neg-field neg-field-wide">
                  <span>{tn("nombre")}</span>
                  <input
                    className="neg-input"
                    value={f.nombre}
                    maxLength={200}
                    onChange={(e) => cambiar(c.clave, f, { nombre: e.target.value })}
                  />
                </label>
                <label className="neg-field">
                  <span>{t("precio")}</span>
                  <input
                    className="neg-input"
                    inputMode="decimal"
                    placeholder={t("falta_este")}
                    value={f.precio}
                    onChange={(e) => cambiar(c.clave, f, { precio: e.target.value })}
                  />
                </label>
                <label className="neg-field neg-field-small">
                  <span>{tn("stock")}</span>
                  <input
                    className="neg-input"
                    inputMode="numeric"
                    disabled={!f.llevaStock}
                    value={f.llevaStock ? f.stock : ""}
                    onChange={(e) => cambiar(c.clave, f, { stock: e.target.value.replace(/[^\d.]/g, "") })}
                  />
                </label>
                <label className="neg-field neg-field-small">
                  <span>{t("lleva_stock")}</span>
                  <input
                    type="checkbox"
                    checked={f.llevaStock}
                    onChange={(e) => cambiar(c.clave, f, { llevaStock: e.target.checked })}
                  />
                </label>
                <small style={{ flexBasis: "100%" }}>
                  {t("costo_comprado", {
                    monto: formato.dinero(c.costo, c.moneda),
                    cantidad: formato.numero(c.cantidad, 3),
                  })}
                  {f.precio ? ` · ${textoDeMargen.texto(margen)}` : ""}
                </small>
              </div>
            );
          })}

          {error && (
            <p className="neg-error" role="alert">
              {error}
            </p>
          )}

          <button type="button" className="reco-btn" disabled={guardando} onClick={() => void guardar()}>
            {guardando ? tc("guardando") : t("agregar")}
          </button>
        </>
      )}
    </div>
  );
}
