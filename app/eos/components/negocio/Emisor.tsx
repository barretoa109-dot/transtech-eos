"use client";

import { useCallback, useEffect, useState } from "react";
import { ShieldCheck } from "lucide-react";
import { useTranslations } from "use-intl";
import { useErrores } from "../regional/useErrores";
import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";

/**
 * Los datos con los que el usuario factura.
 *
 * ============================================================
 * POR QUÉ ESTA PANTALLA DICE LO QUE NO PUEDE HACER
 * ============================================================
 *
 * Emitir una factura electrónica en Paraguay son cinco pasos, y dos de ellos no
 * dependen del software: el certificado digital lo compra el contribuyente a un
 * prestador habilitado, y el RUC lo habilita la SET.
 *
 * Una pantalla de configuración que no diga eso deja creer que completando el
 * formulario ya se está facturando electrónicamente. El que lo crea le va a
 * entregar comprobantes a sus clientes pensando que son facturas, y se va a
 * enterar de que no lo eran cuando tenga el problema con la SET encima.
 *
 * Por eso el estado del módulo va arriba, antes que el formulario.
 *
 * ============================================================
 * EL CERTIFICADO NO SE SUBE ACÁ
 * ============================================================
 *
 * Y no hay campo para hacerlo. Un `.p12` guardado en la base es la llave con la
 * que se puede facturar a nombre de otro: el día que se filtre un backup, se
 * filtró la identidad tributaria de todos. Cuando llegue el paso de la firma,
 * el certificado va a vivir en un almacén de secretos.
 */

type Config = {
  ruc: string;
  ruc_dv: number;
  razon_social: string;
  nombre_fantasia: string | null;
  tipo_contribuyente: number;
  timbrado_numero: string | null;
  timbrado_inicio: string | null;
  timbrado_fin: string | null;
  establecimiento: string;
  punto_expedicion: string;
  direccion: string | null;
  telefono: string | null;
  ambiente: string;
};

const VACIA = {
  ruc: "",
  ruc_dv: "",
  razon_social: "",
  nombre_fantasia: "",
  timbrado_numero: "",
  timbrado_inicio: "",
  timbrado_fin: "",
  establecimiento: "001",
  punto_expedicion: "001",
  direccion: "",
  telefono: "",
  tipo_contribuyente: "1",
};

export default function Emisor() {
  const t = useTranslations("empresa");
  const tc = useTranslations("common");
  const { delServidor } = useErrores();
  const [campos, setCampos] = useState(VACIA);
  const [configurado, setConfigurado] = useState(false);
  const [sinModulo, setSinModulo] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState("");
  const [guardado, setGuardado] = useState(false);

  const cargar = useCallback(() => {
    return fetch("/api/facturacion/config", { cache: "no-store" })
      .then(async (respuesta) => {
        if (respuesta.status === 403) {
          setSinModulo(true);
          return;
        }

        const data = await respuesta.json().catch(() => null);
        const config = data?.config as Config | null;

        setConfigurado(Boolean(data?.configurado));

        if (config) {
          setCampos({
            ruc: config.ruc ?? "",
            ruc_dv: String(config.ruc_dv ?? ""),
            razon_social: config.razon_social ?? "",
            nombre_fantasia: config.nombre_fantasia ?? "",
            timbrado_numero: config.timbrado_numero ?? "",
            timbrado_inicio: config.timbrado_inicio ?? "",
            timbrado_fin: config.timbrado_fin ?? "",
            establecimiento: config.establecimiento ?? "001",
            punto_expedicion: config.punto_expedicion ?? "001",
            direccion: config.direccion ?? "",
            telefono: config.telefono ?? "",
            tipo_contribuyente: String(config.tipo_contribuyente ?? 1),
          });
        }
      })
      .catch((err) => console.error("No se pudo leer la configuración de facturación:", err))
      .finally(() => setCargando(false));
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  function actualizar(campo: keyof typeof VACIA, valor: string) {
    setCampos((actual) => ({ ...actual, [campo]: valor }));
    setGuardado(false);
  }

  async function guardar() {
    if (guardando) return;

    setGuardando(true);
    setError("");

    try {
      const respuesta = await fetch("/api/facturacion/config", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...campos,
          ruc_dv: campos.ruc_dv === "" ? undefined : Number(campos.ruc_dv),
          tipo_contribuyente: Number(campos.tipo_contribuyente),
        }),
      });

      const resultado = await respuesta.json().catch(() => null);
      if (!respuesta.ok) throw new Error(delServidor(resultado?.error, t("no_guardo")));

      setConfigurado(true);
      setGuardado(true);
    } catch (err) {
      setError(err instanceof Error && !(err instanceof TypeError) ? err.message : t("sin_red"));
    } finally {
      setGuardando(false);
    }
  }

  if (sinModulo) {
    return (
      <div className="card">
        <div className="card-title">{t("emisor.aparte")}</div>
        <p className="prose">
          {t("emisor.aparte_detalle")}
        </p>
        <SoloEnWeb>
          <a className="reco-btn" href="/planes" style={{ display: "inline-flex", marginTop: 12 }}>
            {t("emisor.como_sumarla")}
          </a>
        </SoloEnWeb>
      </div>
    );
  }

  if (cargando) return <p className="empty-note">{tc("estados.cargando")}</p>;

  return (
    <>
      {/*
        El estado va ARRIBA del formulario, no abajo. Completar estos campos no
        habilita a facturar electrónicamente, y alguien tiene que decirlo antes
        de que la persona apriete guardar y se quede tranquila.
      */}
      <div className="card fin-card">
        <div className="fin-head">
          <span className="fin-badge fin-badge-atencion">
            <ShieldCheck size={14} />
            {t("emisor.en_preparacion")}
          </span>
        </div>

        <p className="prose" style={{ marginTop: 10 }}>
          {t("emisor.que_hace")}
        </p>

        <p className="prose" style={{ marginTop: 8 }}>
          {t.rich("emisor.que_falta", { b: (x) => <strong>{x}</strong> })}
        </p>
      </div>

      <div className="card">
        <div className="card-title">{t("emisor.titulo")}</div>
        <div className="card-sub">
          {t("emisor.detalle")}
        </div>

        <div className="neg-form">
          <input
            className="neg-input"
            placeholder={t("emisor.razon_social")}
            value={campos.razon_social}
            maxLength={200}
            onChange={(e) => actualizar("razon_social", e.target.value)}
          />
          <input
            className="neg-input"
            placeholder={t("emisor.fantasia")}
            value={campos.nombre_fantasia}
            maxLength={200}
            onChange={(e) => actualizar("nombre_fantasia", e.target.value)}
          />
          <input
            className="neg-input"
            placeholder="RUC"
            inputMode="numeric"
            value={campos.ruc}
            onChange={(e) => actualizar("ruc", e.target.value.replace(/[^\d]/g, ""))}
          />
          <input
            className="neg-input neg-cantidad"
            placeholder={t("emisor.dv")}
            inputMode="numeric"
            maxLength={1}
            value={campos.ruc_dv}
            onChange={(e) => actualizar("ruc_dv", e.target.value.replace(/[^\d]/g, ""))}
          />
          <select
            className="neg-input"
            value={campos.tipo_contribuyente}
            onChange={(e) => actualizar("tipo_contribuyente", e.target.value)}
          >
            <option value="1">{t("emisor.fisica")}</option>
            <option value="2">{t("emisor.juridica")}</option>
          </select>
        </div>

        <div className="neg-form">
          <input
            className="neg-input"
            placeholder={t("emisor.timbrado")}
            inputMode="numeric"
            value={campos.timbrado_numero}
            onChange={(e) => actualizar("timbrado_numero", e.target.value.replace(/[^\d]/g, ""))}
          />
          <input
            className="neg-input"
            type="date"
            title={t("emisor.inicio")}
            value={campos.timbrado_inicio}
            onChange={(e) => actualizar("timbrado_inicio", e.target.value)}
          />
          <input
            className="neg-input"
            type="date"
            title={t("emisor.fin")}
            value={campos.timbrado_fin}
            onChange={(e) => actualizar("timbrado_fin", e.target.value)}
          />
          <input
            className="neg-input neg-cantidad"
            placeholder={t("emisor.establecimiento")}
            maxLength={3}
            value={campos.establecimiento}
            onChange={(e) => actualizar("establecimiento", e.target.value.replace(/[^\d]/g, ""))}
          />
          <input
            className="neg-input neg-cantidad"
            placeholder={t("emisor.punto")}
            maxLength={3}
            value={campos.punto_expedicion}
            onChange={(e) => actualizar("punto_expedicion", e.target.value.replace(/[^\d]/g, ""))}
          />
        </div>

        <div className="neg-form">
          <input
            className="neg-input"
            placeholder={t("emisor.direccion")}
            value={campos.direccion}
            maxLength={300}
            onChange={(e) => actualizar("direccion", e.target.value)}
          />
          <input
            className="neg-input"
            placeholder={t("emisor.telefono")}
            value={campos.telefono}
            maxLength={40}
            onChange={(e) => actualizar("telefono", e.target.value)}
          />
        </div>

        {error && <p className="neg-error" role="alert">{error}</p>}
        {guardado && (
          <p className="prose" style={{ color: "var(--green)", fontSize: 13 }}>
            {t("emisor.guardado")}
          </p>
        )}

        <button type="button" className="reco-btn" disabled={guardando} onClick={guardar}>
          {guardando ? tc("acciones.guardando") : t(configurado ? "emisor.actualizar" : "emisor.guardar")}
        </button>
      </div>
    </>
  );
}
