"use client";

import { useEffect, useState } from "react";
import { Camera, Check, ChevronDown, FileUp, ShoppingCart, Tag } from "lucide-react";
import { useTranslations } from "use-intl";

import { claveDeCategoria } from "@/lib/regional/textos";
import { DESTINOS } from "@/lib/finanzas/destinos";
import { hoyEnParaguay } from "@/lib/fecha";
import { useAnotarRapido } from "../../hooks/useAnotarRapido";
import type { Espacio } from "../espacios";
import { useFormato } from "../regional/ProveedorRegional";
import CajaDeTexto from "./CajaDeTexto";
import { useShell, type TipoCaptura } from "./ShellContext";

/**
 * "¿Qué pasó?": anotar con una frase, una foto o un archivo.
 *
 * En Personal la frase se anota acá mismo (`/api/finanzas/rapido`) y EOS dice
 * qué entendió. En el negocio va al chat, que es quien sabe registrar ventas,
 * compras y cobros hablando: dos formas de entender "vendí 3 cajas a Juan"
 * tarde o temprano dirían cosas distintas.
 */
export default function Capturar({
  espacio,
  tipo,
  onCerrar,
  onAnotado,
}: {
  espacio: Espacio;
  tipo?: TipoCaptura;
  onCerrar: () => void;
  onAnotado: () => void;
}) {
  const t = useTranslations("marco.capturar");
  const { irA, preguntar, sacarFoto, subirArchivo } = useShell();

  return (
    <>
      {espacio === "personal" ? (
        <AnotarPersonal onAnotado={onAnotado} onCerrar={onCerrar} />
      ) : (
        <>
          <CajaDeTexto
            autoFoco
            placeholder={tipo === "compra" ? t("ejemplo_compra") : t("ejemplo_venta")}
            onEnviar={(texto) => {
              onCerrar();
              preguntar(texto);
            }}
          />
          <p className="eo-nota">{t("nota_negocio")}</p>
        </>
      )}

      <div className="eo-tarjeta">
        <button
          type="button"
          className="eo-fila"
          onClick={() => {
            onCerrar();
            sacarFoto();
          }}
        >
          <span className="eo-icono">
            <Camera size={22} />
          </span>
          <span className="eo-fila-texto">
            <b>{t("foto")}</b>
            <small>{t("foto_ayuda")}</small>
          </span>
        </button>
        <button
          type="button"
          className="eo-fila"
          onClick={() => {
            onCerrar();
            subirArchivo();
          }}
        >
          <span className="eo-icono">
            <FileUp size={22} />
          </span>
          <span className="eo-fila-texto">
            <b>{t("archivo")}</b>
            <small>{t("archivo_ayuda")}</small>
          </span>
        </button>
        {espacio === "negocio" ? (
          <button
            type="button"
            className="eo-fila"
            onClick={() => {
              onCerrar();
              irA(tipo === "compra" ? "compras" : "ventas", tipo === "compra" ? "compras" : "ventas");
            }}
          >
            <span className="eo-icono">{tipo === "compra" ? <ShoppingCart size={22} /> : <Tag size={22} />}</span>
            <span className="eo-fila-texto">
              <b>{t("formulario")}</b>
              <small>{tipo === "compra" ? t("formulario_compra") : t("formulario_venta")}</small>
            </span>
          </button>
        ) : null}
      </div>
    </>
  );
}

type Cuenta = { id: string; nombre: string; tipo: string };

function AnotarPersonal({ onAnotado, onCerrar }: { onAnotado: () => void; onCerrar: () => void }) {
  const t = useTranslations("marco.capturar");
  const tc = useTranslations("common");
  const f = useFormato();
  const { irA, preguntar } = useShell();
  const [tipo, setTipo] = useState<"" | "gasto" | "ingreso">("");
  const [categoria, setCategoria] = useState("");
  const [fecha, setFecha] = useState("");
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [cuentaId, setCuentaId] = useState("");

  const { texto, setTexto, guardando, entendido, movimiento, errorAlta, anotar } = useAnotarRapido(() => {
    setCategoria("");
    setFecha("");
    onAnotado();
  });

  /*
   * Si la persona tiene una sola cuenta de efectivo, se elige esa: es el caso
   * típico de lo que se anota a mano. En los demás no se adivina.
   */
  useEffect(() => {
    fetch("/api/finanzas/cuentas", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((datos) => {
        const lista: Cuenta[] = Array.isArray(datos?.cuentas) ? datos.cuentas : [];
        setCuentas(lista);
        const efectivo = lista.filter((c) => c.tipo === "efectivo");
        if (efectivo.length === 1) setCuentaId(efectivo[0].id);
      })
      .catch(() => undefined);
  }, []);

  return (
    <>
      <CajaDeTexto
        autoFoco
        ocupada={guardando}
        placeholder={tipo === "ingreso" ? t("ejemplo_ingreso", { monto: f.numero(3500000) }) : t("ejemplo_gasto")}
        control={{ valor: texto, onCambiar: setTexto }}
        onEnviar={() => void anotar(tipo || undefined, { categoria, fecha, cuentaId })}
      />

      {errorAlta ? (
        <div className="eo-anotado" role="alert">
          <p>{errorAlta}</p>
          <button
            type="button"
            className="eo-ver"
            onClick={() => {
              onCerrar();
              preguntar(texto);
            }}
          >
            {t("al_chat")}
          </button>
        </div>
      ) : guardando ? (
        <p className="eo-nota" role="status">
          {t("anotando")}
        </p>
      ) : entendido ? (
        <div className="eo-anotado" role="status">
          <p>
            <Check size={20} />{" "}
            {movimiento
              ? t("entendido", {
                  tipo: movimiento.tipo,
                  monto: f.dinero(movimiento.monto, movimiento.moneda),
                  descripcion: movimiento.descripcion,
                })
              : entendido}
          </p>
          <button
            type="button"
            className="eo-ver"
            onClick={() => {
              onCerrar();
              irA("movimientos", "movimientos");
            }}
          >
            {t("corregir")}
          </button>
        </div>
      ) : (
        <p className="eo-nota">{t("nota_personal")}</p>
      )}

      <details className="eo-detalles">
        <summary>
          {t("detalles")} <ChevronDown size={18} />
        </summary>
        <div className="eo-campos">
          <label>
            {t("tipo")}
            <select value={tipo} onChange={(e) => setTipo(e.target.value as typeof tipo)}>
              <option value="">{t("tipo_auto")}</option>
              <option value="gasto">{t("gasto")}</option>
              <option value="ingreso">{t("ingreso")}</option>
            </select>
          </label>
          <label>
            {t("categoria")}
            <select value={categoria} onChange={(e) => setCategoria(e.target.value)}>
              <option value="">{t("categoria_auto")}</option>
              {DESTINOS.filter((d) => d.clave !== "otros").map((d) => (
                <option key={d.clave} value={d.clave}>
                  {tc.has(claveDeCategoria(d.clave)) ? tc(claveDeCategoria(d.clave)) : d.etiqueta}
                </option>
              ))}
            </select>
          </label>
          <label>
            {t("fecha")}
            <input type="date" value={fecha} max={hoyEnParaguay()} onChange={(e) => setFecha(e.target.value)} />
          </label>
          {cuentas.length > 0 ? (
            <label>
              {t("cuenta")}
              <select value={cuentaId} onChange={(e) => setCuentaId(e.target.value)}>
                <option value="">{t("sin_elegir")}</option>
                {cuentas.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.nombre}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        <p className="eo-nota">
          {t("transferencias")}
        </p>
      </details>
    </>
  );
}
