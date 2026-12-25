"use client";

import { useState } from "react";
import { useTranslations } from "use-intl";
import { Building2, Pencil, Phone } from "lucide-react";
import Confirmar from "./Confirmar";
import { useErrores } from "../regional/useErrores";
import type { Contacto } from "./tipos";

/**
 * Una fila de la agenda, editable en el lugar.
 *
 * El campo que más se corrige es el RUC, y casi siempre tarde: el cliente lo
 * trae recién el día que pide factura. Sin poder editarlo había que crear un
 * contacto nuevo, y desde ahí las ventas del mismo cliente quedan repartidas
 * entre dos fichas.
 *
 * El dígito verificador se deja vacío a propósito. El servidor lo calcula solo
 * cuando no viene, y si el que se escribe no cierra con el RUC devuelve el
 * error antes de guardar — que es mejor que descubrirlo cuando SIFEN rechaza
 * una factura ya entregada.
 */

type Props = {
  contacto: Contacto;
  onCambio: () => void;
  /** Si viene, la fila ofrece abrir la ficha completa (el CRM la pasa; el ERP no). */
  onFicha?: (contacto: Contacto) => void;
};

export default function FilaContacto({ contacto, onCambio, onFicha }: Props) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { delServidor } = useErrores();
  const [editando, setEditando] = useState(false);

  /** La baja es lógica: el historial que ya lo nombra no se toca. */
  async function darDeBaja() {
    const respuesta = await fetch(`/api/erp/contactos/${contacto.id}`, { method: "DELETE" });

    if (!respuesta.ok) {
      const datos = await respuesta.json().catch(() => null);
      window.alert(delServidor(datos?.error, t("contacto.no_baja")));
      return;
    }

    onCambio();
  }

  const rol = contacto.es_proveedor ? (contacto.es_cliente ? "ambos" : "proveedor") : "cliente";

  return (
    <div className="neg-fila">
      <div className="crm-contacto-icono" aria-hidden="true">
        <Building2 size={16} />
      </div>
      <div className="neg-fila-texto">
        <strong>{contacto.nombre}</strong>
        <small>
          {contacto.ruc
            ? t("contacto.ruc", { ruc: `${contacto.ruc}${contacto.ruc_dv !== null ? `-${contacto.ruc_dv}` : ""}` })
            : t("contacto.sin_ruc")}
          {contacto.telefono ? ` · ${contacto.telefono}` : ""}
        </small>
      </div>

      <span className="neg-estado">{t("contacto.rol", { rol })}</span>

      {onFicha && !editando && (
        <button type="button" className="chip crm-contacto-accion" onClick={() => onFicha(contacto)}>
          {t("contacto.ficha")}
        </button>
      )}

      {contacto.telefono && !editando && (
        <a className="chip crm-contacto-accion" href={`tel:${contacto.telefono}`} aria-label={t("contacto.llamar_a", { nombre: contacto.nombre })}>
          <Phone size={11} /> {t("llamar")}
        </a>
      )}

      {/*
        Igual que en el producto: la ruta de baja existía y nadie la
        llamaba. Un contacto cargado con el nombre mal escrito se quedaba
        para siempre, y el segundo intento creaba el duplicado.
      */}
      {!editando && (
        <Confirmar
          etiqueta={t("contacto.baja")}
          peligro
          consecuencia={t("contacto.baja_que_pasa", { nombre: contacto.nombre })}
          confirmar={t("contacto.si_baja")}
          onConfirmar={() => void darDeBaja()}
        />
      )}

      {editando ? (
        <Editar
          contacto={contacto}
          onCerrar={() => setEditando(false)}
          onListo={() => {
            setEditando(false);
            onCambio();
          }}
        />
      ) : (
        <button type="button" className="chip crm-contacto-accion" onClick={() => setEditando(true)}>
          <Pencil size={11} style={{ display: "inline", marginRight: 3, verticalAlign: -1 }} />
          {tc("acciones.editar")}
        </button>
      )}
    </div>
  );
}

function Editar({
  contacto,
  onCerrar,
  onListo,
}: {
  contacto: Contacto;
  onCerrar: () => void;
  onListo: () => void;
}) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { delServidor } = useErrores();
  const [nombre, setNombre] = useState(contacto.nombre);
  const [ruc, setRuc] = useState(contacto.ruc ?? "");
  const [telefono, setTelefono] = useState(contacto.telefono ?? "");
  const [esCliente, setEsCliente] = useState(contacto.es_cliente);
  const [esProveedor, setEsProveedor] = useState(contacto.es_proveedor);

  /*
   * Todo lo que la ruta acepta, editable.
   *
   * El formulario tenía cinco campos de los doce que
   * `PATCH /api/erp/contactos/[id]` sabe escribir. Los que faltaban no son
   * detalles: el email es a donde va la factura electrónica, la dirección y
   * la ciudad salen impresas en el comprobante, y "empresa o persona"
   * decide cómo se lo trata ante la SET. Sin ellos, un contacto cargado a
   * medias se completaba borrándolo y creándolo de nuevo, perdiendo su
   * historial de ventas y compras.
   */
  const [tipo, setTipo] = useState<"persona" | "empresa">(
    contacto.tipo === "empresa" ? "empresa" : "persona",
  );
  const [email, setEmail] = useState(contacto.email ?? "");
  const [documento, setDocumento] = useState(contacto.documento ?? "");
  const [direccion, setDireccion] = useState(contacto.direccion ?? "");
  const [ciudad, setCiudad] = useState(contacto.ciudad ?? "");
  const [notas, setNotas] = useState(contacto.notas ?? "");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  async function guardar() {
    if (!nombre.trim()) {
      setError(t("contacto.falta_nombre"));
      return;
    }

    if (!esCliente && !esProveedor) {
      setError(t("contacto.falta_rol"));
      return;
    }

    setGuardando(true);
    setError("");

    try {
      const respuesta = await fetch(`/api/erp/contactos/${contacto.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre: nombre.trim(),
          ruc: ruc.trim(),
          telefono: telefono.trim(),
          es_cliente: esCliente,
          es_proveedor: esProveedor,
          tipo,
          documento: documento.trim(),
          email: email.trim(),
          direccion: direccion.trim(),
          ciudad: ciudad.trim(),
          notas: notas.trim(),
        }),
      });

      const datos = await respuesta.json().catch(() => null);

      // El error del RUC llega redactado desde el servidor y dice qué dígito
      // esperaba: mostrarlo entero le ahorra al usuario adivinar.
      if (!respuesta.ok) throw new Error(delServidor(datos?.error, t("no_guardo")));

      onListo();
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : t("sin_red"));
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="fila-editor">
      <div className="fila-editor-campos">
        <input
          className="neg-input"
          value={nombre}
          maxLength={160}
          autoFocus
          placeholder={t("contacto.nombre")}
          onChange={(e) => setNombre(e.target.value)}
        />

        <input
          className="neg-input neg-cantidad"
          value={ruc}
          maxLength={20}
          placeholder="RUC"
          onChange={(e) => {
            setRuc(e.target.value);
            if (error) setError("");
          }}
        />

        <input
          className="neg-input neg-cantidad"
          value={telefono}
          maxLength={40}
          placeholder={t("contacto.telefono")}
          onChange={(e) => setTelefono(e.target.value)}
        />

        <input
          className="neg-input"
          type="email"
          value={email}
          maxLength={180}
          placeholder={t("contacto.email_factura")}
          onChange={(e) => setEmail(e.target.value)}
        />

        {/*
          Documento aparte del RUC: una persona sin RUC igual tiene cédula, y
          es con lo que se la identifica en una venta a consumidor final.
        */}
        <input
          className="neg-input neg-cantidad"
          value={documento}
          maxLength={40}
          placeholder={t("contacto.documento")}
          onChange={(e) => setDocumento(e.target.value)}
        />

        <input
          className="neg-input"
          value={direccion}
          maxLength={200}
          placeholder={t("contacto.direccion")}
          onChange={(e) => setDireccion(e.target.value)}
        />

        <input
          className="neg-input neg-cantidad"
          value={ciudad}
          maxLength={80}
          placeholder={t("contacto.ciudad")}
          onChange={(e) => setCiudad(e.target.value)}
        />
      </div>

      <div className="chip-row">
        <button
          type="button"
          className={`chip${tipo === "persona" ? " active" : ""}`}
          onClick={() => setTipo("persona")}
        >
          {t("contacto.persona")}
        </button>
        <button
          type="button"
          className={`chip${tipo === "empresa" ? " active" : ""}`}
          onClick={() => setTipo("empresa")}
        >
          {t("contacto.empresa")}
        </button>
      </div>

      <textarea
        className="neg-input"
        rows={2}
        value={notas}
        maxLength={2000}
        placeholder={t("contacto.notas")}
        onChange={(e) => setNotas(e.target.value)}
      />

      <div className="chip-row">
        <button
          type="button"
          className={`chip${esCliente ? " active" : ""}`}
          onClick={() => setEsCliente((v) => !v)}
        >
          {t("contacto.me_compra")}
        </button>
        <button
          type="button"
          className={`chip${esProveedor ? " active" : ""}`}
          onClick={() => setEsProveedor((v) => !v)}
        >
          {t("contacto.me_vende")}
        </button>
      </div>

      {error && <p className="anular-error" role="alert">{error}</p>}

      <div className="anular-acciones">
        <button type="button" className="chip active" disabled={guardando} onClick={guardar}>
          {guardando ? tc("acciones.guardando") : tc("acciones.guardar")}
        </button>
        <button type="button" className="chip" disabled={guardando} onClick={onCerrar}>
          {tc("acciones.cancelar")}
        </button>
      </div>
    </div>
  );
}
