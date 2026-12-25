"use client";

import { useRef, useState } from "react";
import { FileSpreadsheet, Upload } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import { useFormato } from "../regional/ProveedorRegional";
import { useErrores } from "../regional/useErrores";
import { useEscape } from "../useEscape";

/**
 * Traer el catálogo desde la planilla que ya tenés.
 *
 * ============================================================
 * PRIMERO SE MUESTRA LO QUE ENTENDIÓ, DESPUÉS SE IMPORTA
 * ============================================================
 *
 * Lo que más se equivoca al leer una planilla no es un precio suelto: es la
 * COLUMNA. Si trae costo y precio de venta y se toma la equivocada, el catálogo
 * entero queda vendiéndose a pérdida y nadie lo nota hasta cerrar el mes.
 *
 * Por eso lo primero y más visible de la vista previa es qué columna se usó
 * para cada cosa. Recién debajo van los productos y las filas que no se
 * pudieron leer.
 *
 * Nada toca el catálogo hasta que se aprieta "Importar".
 */

type Interpretacion = { campo: string; columna: string | null };

type Vista = {
  interpretacion: Interpretacion[];
  cuantos: number;
  muestra: Array<{
    nombre: string;
    precio_venta: number;
    costo: number | null;
    stock_actual: number;
    iva: number;
  }>;
  problemas: Array<{ fila: number; motivo: string }>;
  repetidos: string[];
};

const COLUMNAS = ["nombre", "codigo", "precio", "costo", "stock", "iva", "unidad"] as const;
const esColumna = (campo: string): campo is (typeof COLUMNAS)[number] => (COLUMNAS as readonly string[]).includes(campo);

export default function ImportarProductos({ onImportado }: { onImportado: () => void }) {
  const t = useTranslations("negocio.importar");
  const tn = useTranslations("negocio");
  const tc = useTranslations("common.acciones");
  const idioma = useLocale();
  const { dinero, numero } = useFormato();
  const { delServidor } = useErrores();
  const entrada = useRef<HTMLInputElement | null>(null);
  const [archivo, setArchivo] = useState<File | null>(null);
  const [vista, setVista] = useState<Vista | null>(null);

  // Escape cierra lo que se abrió en el lugar del botón: con teclado,
  // llegar hasta "Cancelar" son varios Tab en una dirección que la
  // persona no puede prever. Ver `useEscape`.
  useEscape(vista !== null, () => setVista(null));
  const [trabajando, setTrabajando] = useState(false);
  const [error, setError] = useState("");
  const [listo, setListo] = useState("");

  /*
   * Una clave por planilla elegida, no una por clic. Si "Confirmar" falla a
   * mitad de camino (la conexión se corta, o lo que sea) y la persona vuelve a
   * apretar el mismo botón sobre la misma vista previa, tiene que viajar la
   * MISMA clave: es lo que le permite al servidor reconocer un reintento en
   * vez de una segunda importación.
   */
  const claveRef = useRef<string>(crypto.randomUUID());

  async function enviar(confirmar: boolean) {
    if (!archivo) return;

    setTrabajando(true);
    setError("");

    try {
      const cuerpo = new FormData();
      cuerpo.append("archivo", archivo);
      if (confirmar) {
        cuerpo.append("confirmar", "1");
        cuerpo.append("clave", claveRef.current);
      }

      const respuesta = await fetch("/api/erp/importar", { method: "POST", body: cuerpo });
      const datos = await respuesta.json().catch(() => null);

      if (!respuesta.ok) {
        setError(delServidor(datos?.error, t("no_leyo")));
        return;
      }

      if (confirmar) {
        setListo(t("listo", { cantidad: Number(datos.importados) }));
        setVista(null);
        setArchivo(null);
        if (entrada.current) entrada.current.value = "";
        onImportado();
      } else {
        setVista(datos as Vista);
      }
    } catch {
      setError(t("no_leyo"));
    } finally {
      setTrabajando(false);
    }
  }

  return (
    <div className="card">
      <div className="card-title">{tn("catalogo.planilla")}</div>

      {listo ? (
        <>
          <p className="empty-note">{listo}</p>
          <button type="button" className="chip" onClick={() => setListo("")}>
            {t("otra")}
          </button>
        </>
      ) : (
        <>
          <p className="empty-note">
            {t("ayuda")}
          </p>

          <input
            ref={entrada}
            type="file"
            accept=".xlsx,.xls,.csv"
            className="neg-input"
            onChange={(e) => {
              setArchivo(e.target.files?.[0] ?? null);
              setVista(null);
              setError("");
              claveRef.current = crypto.randomUUID();
            }}
          />

          {archivo && !vista && (
            <button
              type="button"
              className="reco-btn"
              disabled={trabajando}
              style={{ display: "inline-flex", marginTop: 10 }}
              onClick={() => enviar(false)}
            >
              <FileSpreadsheet size={13} style={{ marginRight: 6 }} />
              {trabajando ? t("leyendo") : t("ver")}
            </button>
          )}

          {vista && (
            <div className="fila-editor" style={{ marginTop: 14 }}>
              <p className="fila-editor-nota">
                {t.rich("revisa", { b: (x) => <strong>{x}</strong> })}
              </p>

              <ul className="paquete-incluye" style={{ margin: 0 }}>
                {vista.interpretacion.map((i) => (
                  <li key={i.campo}>
                    {esColumna(i.campo) ? t(`columnas.${i.campo}`) : i.campo}:{" "}
                    <strong>{i.columna ?? t("sin_columna")}</strong>
                  </li>
                ))}
              </ul>

              <p className="fila-editor-nota">
                {t.rich("listos", { b: (x) => <strong>{x}</strong>, cantidad: vista.cuantos })}
              </p>

              {vista.muestra.length > 0 && (
                <div className="neg-lista">
                  {vista.muestra.map((p, i) => (
                    <div className="neg-fila" key={`${p.nombre}-${i}`}>
                      <div className="neg-fila-texto">
                        <strong>{p.nombre}</strong>
                        <small>
                          {tn("comun.iva", { tasa: String(p.iva) })}
                          {p.costo !== null ? ` · ${tn("producto.costo_de", { monto: dinero(p.costo, "PYG") })}` : ""}
                          {` · ${t("stock_de", { cantidad: numero(p.stock_actual, 3) })}`}
                        </small>
                      </div>
                      {/* El importador todavía no lee moneda de la planilla: crea en PYG. */}
                      <span className="neg-fila-monto">
                        {dinero(p.precio_venta, "PYG")}
                      </span>
                    </div>
                  ))}
                </div>
              )}

              {vista.repetidos.length > 0 && (
                <p className="anular-error" role="alert">
                  {t("repetidos", {
                    nombres: vista.repetidos.slice(0, 5).join(", ") + (vista.repetidos.length > 5 ? "…" : ""),
                  })}
                </p>
              )}

              {vista.problemas.length > 0 && (
                <>
                  <p className="fila-editor-nota">
                    {t("problemas")}
                  </p>
                  <ul className="paquete-incluye" style={{ margin: 0 }}>
                    {vista.problemas.slice(0, 8).map((p) => (
                      <li key={p.fila}>
                        {/* El motivo lo escribe el servidor, en español. */}
                        {t("fila", { fila: String(p.fila), motivo: idioma === "es" ? p.motivo : t("no_se_leyo") })}
                      </li>
                    ))}
                  </ul>
                </>
              )}

              <div className="anular-acciones">
                <button
                  type="button"
                  className="chip active"
                  disabled={trabajando || vista.cuantos === 0}
                  onClick={() => enviar(true)}
                >
                  <Upload size={12} style={{ marginRight: 4, verticalAlign: -1 }} />
                  {trabajando ? t("importando") : t("importar", { cantidad: String(vista.cuantos) })}
                </button>

                <button
                  type="button"
                  className="chip"
                  disabled={trabajando}
                  onClick={() => setVista(null)}
                >
                  {tc("cancelar")}
                </button>
              </div>
            </div>
          )}

          {error && <p className="anular-error" role="alert">{error}</p>}
        </>
      )}
    </div>
  );
}
