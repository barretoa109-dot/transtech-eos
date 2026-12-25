"use client";

import { useCallback, useEffect, useState } from "react";
import { useTranslations } from "use-intl";
import ConversacionesWA from "./ConversacionesWA";
import SeguimientosCRM from "./SeguimientosCRM";
import FichaCliente from "./FichaCliente";
import Embudo from "./negocio/Embudo";
import FilaContacto from "./negocio/FilaContacto";
import type { Contacto } from "./negocio/tipos";
import TextosDeSeccion from "./regional/TextosDeSeccion";
import { useErrores } from "./regional/useErrores";
import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";

/**
 * El CRM, separado del ERP.
 *
 * ============================================================
 * POR QUÉ ESTE ARCHIVO EXISTE
 * ============================================================
 *
 * Hasta acá, Contactos y el embudo de oportunidades vivían como dos pestañas
 * más dentro de `NegocioView.tsx`, bajo el título "Tu ERP y tu CRM". A nivel
 * de base y de motor de indicadores, ERP y CRM ya estaban separados desde
 * siempre (`eos_erp_*` vs `eos_crm_*`, y hasta el módulo que se factura es
 * distinto: "crm" existe como anexo propio desde el 25 de agosto). Lo único
 * que faltaba separar era la pantalla, y eso es lo que hace este archivo.
 *
 * No se movió lógica de negocio: `Embudo` ya era su propio componente y
 * seguía viviendo en `./negocio/Embudo.tsx` (se sigue reutilizando tal cual,
 * solo cambia quién lo renderiza). Lo único que se trasladó fue el
 * formulario+lista de contactos, que vivía como una función interna de
 * `NegocioView.tsx` (`Clientes`) y ahora es la pestaña "Contactos" de acá.
 *
 * ============================================================
 * POR QUÉ SIGUE USANDO `/api/erp/contactos`
 * ============================================================
 *
 * Esa ruta no es "de ERP" en el sentido de que solo sirva al ERP: acepta a
 * cualquiera con el módulo `crm` O `erp` (`exigirAlgunModulo(["crm","erp"])`,
 * ver `app/api/erp/contactos/route.ts`), porque un contacto es el mismo
 * objeto en la venta, en la compra y en el embudo (ver `negocio/tipos.ts`).
 * Cambiarle el nombre a la ruta para que "sonara" a CRM sería tocar una API
 * que ya funciona para ambos módulos, sin ganar nada — exactamente lo que el
 * encargo pide evitar.
 */

export type PestaniaCRM = "seguimientos" | "oportunidades" | "contactos" | "conversaciones";

type CRMViewProps = {
  /** Qué parte mostrar. La elige la sección, que también dibuja el título y las pestañas. */
  parte: PestaniaCRM;
  onIrAParte: (parte: PestaniaCRM) => void;
};

export default function CRMView(props: CRMViewProps) {
  return (
    <TextosDeSeccion archivo="crm">
      <Clientes {...props} />
    </TextosDeSeccion>
  );
}

function Clientes({ parte, onIrAParte }: CRMViewProps) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const [contactos, setContactos] = useState<Contacto[]>([]);
  const [sinModulo, setSinModulo] = useState(false);
  const [error, setError] = useState<"" | "sesion" | "sin_contactos_red">("");
  const [cargando, setCargando] = useState(true);

  const cargar = useCallback(() => {
    return fetch("/api/erp/contactos", { cache: "no-store" })
      .then(async (respuesta) => {
        if (respuesta.status === 401) throw new Error("SESSION_EXPIRED");

        // 403 acá significa "ni CRM ni ERP contratados": sin ninguno de los
        // dos módulos no hay ni un contacto que mostrar. Igual que en
        // NegocioView, no es un error: es una invitación.
        if (respuesta.status === 403) {
          setSinModulo(true);
          return;
        }

        if (!respuesta.ok) throw new Error("CRM_UNAVAILABLE");

        const datos = await respuesta.json().catch(() => null);
        setSinModulo(false);
        setError("");
        setContactos(datos?.contactos ?? []);
      })
      .catch((err) => {
        console.error("No se pudo cargar el CRM:", err);
        setError(
          err instanceof Error && err.message === "SESSION_EXPIRED"
            ? "sesion"
            : "sin_contactos_red",
        );
      })
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  if (sinModulo) {
    return (
      <div className="card">
        <div className="card-title">{t("inactivo")}</div>
        <p className="prose">
          {t("que_hace")}
        </p>
        <SoloEnWeb>
          <a className="reco-btn" href="/planes" style={{ display: "inline-flex", marginTop: 12 }}>
            {t("como_sumarlo")}
          </a>
        </SoloEnWeb>
      </div>
    );
  }

  if (error) {
    return (
      <div className="neg-load-error" role="alert">
        <div>
          <strong>{t("sin_verificar")}</strong>
          <p>{t(error)}</p>
          <button
            type="button"
            className="chip"
            onClick={() => {
              setError("");
              setCargando(true);
              void cargar();
            }}
          >
            {tc("acciones.otro_intento")}
          </button>
        </div>
      </div>
    );
  }

  if (cargando) return <p className="empty-note">{t("cargando")}</p>;

  switch (parte) {
    case "seguimientos":
      return <SeguimientosCRM onIrAConversaciones={() => onIrAParte("conversaciones")} />;
    case "oportunidades":
      return <Embudo contactos={contactos} />;
    case "conversaciones":
      return <ConversacionesWA />;
    case "contactos":
      return <Contactos contactos={contactos} onCambio={() => void cargar()} />;
  }
}

/* ============================================================
   CONTACTOS
   ============================================================
   Movido tal cual desde `NegocioView.tsx` (era la función `Clientes`):
   mismo formulario, misma validación de RUC en el servidor, mismo
   `FilaContacto` para editar. Solo cambió dónde vive. */

function Contactos({ contactos, onCambio }: { contactos: Contacto[]; onCambio: () => void }) {
  const t = useTranslations("crm");
  const tc = useTranslations("common");
  const { delServidor } = useErrores();
  // Con una ficha abierta, la ficha reemplaza a la lista: es la misma pestaña, un nivel más adentro.
  const [fichaId, setFichaId] = useState<string | null>(null);
  const [nombre, setNombre] = useState("");
  const [ruc, setRuc] = useState("");
  const [rucDv, setRucDv] = useState("");
  const [telefono, setTelefono] = useState("");
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");

  async function guardar() {
    if (!nombre.trim() || guardando) return;

    setGuardando(true);
    setError("");

    try {
      const respuesta = await fetch("/api/erp/contactos", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          nombre,
          ruc: ruc || null,
          ruc_dv: rucDv === "" ? undefined : Number(rucDv),
          telefono: telefono || null,
        }),
      });

      const resultado = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(delServidor(resultado?.error, t("no_guardo")));

      setNombre("");
      setRuc("");
      setRucDv("");
      setTelefono("");
      onCambio();
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : t("sin_red"));
    } finally {
      setGuardando(false);
    }
  }

  if (fichaId) {
    return <FichaCliente contactoId={fichaId} onVolver={() => { setFichaId(null); onCambio(); }} />;
  }

  return (
    <>
      <div className="card">
        <div className="card-title">{t("contacto.nuevo")}</div>
        <div className="card-sub">
          {t("contacto.nuevo_detalle")}
        </div>

        <div className="neg-form">
          <input
            className="neg-input"
            placeholder={t("contacto.razon_social")}
            value={nombre}
            maxLength={160}
            onChange={(e) => setNombre(e.target.value)}
          />
          <input
            className="neg-input"
            placeholder={t("contacto.ruc_opcional")}
            inputMode="numeric"
            value={ruc}
            onChange={(e) => setRuc(e.target.value.replace(/[^\d]/g, ""))}
          />
          <input
            className="neg-input neg-cantidad"
            placeholder={t("contacto.dv")}
            inputMode="numeric"
            maxLength={1}
            value={rucDv}
            onChange={(e) => setRucDv(e.target.value.replace(/[^\d]/g, ""))}
          />
          <input
            className="neg-input"
            placeholder={t("contacto.telefono")}
            value={telefono}
            onChange={(e) => setTelefono(e.target.value)}
          />
        </div>

        {error && <p className="neg-error" role="alert">{error}</p>}

        <button type="button" className="reco-btn" disabled={guardando} onClick={guardar}>
          {guardando ? tc("acciones.guardando") : tc("acciones.agregar")}
        </button>
      </div>

      <div className="card">
        <div className="card-title">{t("contacto.tu_gente")}</div>

        {contactos.length === 0 ? (
          <p className="empty-note">{t("contacto.vacio")}</p>
        ) : (
          <div className="neg-lista">
            {contactos.map((c) => (
              <FilaContacto key={c.id} contacto={c} onCambio={onCambio} onFicha={(x) => setFichaId(x.id)} />
            ))}
          </div>
        )}
      </div>
    </>
  );
}
