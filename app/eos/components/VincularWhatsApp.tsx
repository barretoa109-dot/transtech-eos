"use client";

import { useCallback, useEffect, useState } from "react";
import { Check, Copy, MessageCircle } from "lucide-react";
import { useTranslations } from "use-intl";

import TextosDeSeccion from "./regional/TextosDeSeccion";
import { esExplicado, useErrores } from "./regional/useErrores";

/**
 * Vincular WhatsApp como canal de EOS.
 *
 * El código es la prueba de que el número es de esta cuenta —ver
 * `app/api/whatsapp/vincular/route.ts`—, así que acá solo se pide, se
 * muestra y se cancela. Confirmarlo pasa por mandarlo desde WhatsApp, no
 * desde acá.
 */

type Estado = {
  vinculado: boolean;
  telefono_enmascarado: string | null;
  codigo_pendiente: boolean;
  numero_whatsapp_eos: string | null;
};

export default function VincularWhatsApp() {
  return (
    <TextosDeSeccion archivo="cuenta">
      <Vinculo />
    </TextosDeSeccion>
  );
}

function Vinculo() {
  const t = useTranslations("cuenta");
  const tc = useTranslations("common");
  const { delServidor } = useErrores();
  const [estado, setEstado] = useState<Estado | null>(null);
  const [cargando, setCargando] = useState(true);
  const [codigo, setCodigo] = useState("");
  const [copiado, setCopiado] = useState(false);
  const [pidiendo, setPidiendo] = useState(false);
  const [desvinculando, setDesvinculando] = useState(false);
  const [error, setError] = useState("");

  const cargar = useCallback(async () => {
    try {
      const respuesta = await fetch("/api/whatsapp/vincular", { cache: "no-store" });
      if (!respuesta.ok) throw new Error();
      setEstado(await respuesta.json());
      setError("");
    } catch {
      setError(t("whatsapp.no_consulto"));
    } finally {
      setCargando(false);
    }
  }, [t]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function pedirCodigo() {
    setPidiendo(true);
    setError("");

    try {
      const respuesta = await fetch("/api/whatsapp/vincular", { method: "POST" });
      const datos = await respuesta.json();

      if (!respuesta.ok) throw new Error(delServidor(datos?.error, t("whatsapp.no_codigo")));

      setCodigo(datos.codigo);
      setEstado((prev) => ({
        vinculado: false,
        telefono_enmascarado: null,
        codigo_pendiente: true,
        numero_whatsapp_eos: datos.numero_whatsapp_eos ?? prev?.numero_whatsapp_eos ?? null,
      }));
    } catch (err) {
      setError(esExplicado(err) ? err.message : t("whatsapp.no_codigo"));
    } finally {
      setPidiendo(false);
    }
  }

  async function desvincular() {
    setDesvinculando(true);
    setError("");

    try {
      const respuesta = await fetch("/api/whatsapp/vincular", { method: "DELETE" });
      if (!respuesta.ok) throw new Error(t("whatsapp.no_desvinculo"));

      setCodigo("");
      await cargar();
    } catch (err) {
      setError(esExplicado(err) ? err.message : t("whatsapp.no_desvinculo"));
    } finally {
      setDesvinculando(false);
    }
  }

  async function copiarCodigo() {
    if (!codigo || !navigator.clipboard) return;

    try {
      await navigator.clipboard.writeText(codigo);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 1800);
    } catch (err) {
      console.error("No se pudo copiar el código:", err);
    }
  }

  const numeroEOS = estado?.numero_whatsapp_eos;

  return (
    <div className="card">
      <div className="card-title">
        <MessageCircle size={14} style={{ display: "inline", marginRight: 6, verticalAlign: -2 }} />
        WhatsApp
      </div>

      {cargando ? (
        <p className="empty-note">{tc("estados.cargando")}</p>
      ) : estado?.vinculado ? (
        <>
          <div className="field-row">
            <span className="field-label">
              {t("whatsapp.numero")}
              <span className="field-hint">{t("whatsapp.numero_ayuda")}</span>
            </span>
            <span className="field-value">{estado.telefono_enmascarado}</span>
          </div>
          <button type="button" className="chip is-danger" disabled={desvinculando} onClick={desvincular}>
            {t(desvinculando ? "whatsapp.desvinculando" : "whatsapp.desvincular")}
          </button>
        </>
      ) : codigo ? (
        <>
          <p className="empty-note">
            {numeroEOS ? t("whatsapp.manda_a", { numero: numeroEOS }) : t("whatsapp.manda")}
          </p>
          <button
            type="button"
            onClick={copiarCodigo}
            className="field-value"
            style={{
              display: "inline-flex",
              alignItems: "center",
              gap: 6,
              background: "none",
              border: "none",
              cursor: "pointer",
              fontSize: 20,
              letterSpacing: 2,
              color: copiado ? "var(--green)" : "var(--blue)",
            }}
          >
            {copiado ? <Check size={15} /> : <Copy size={15} />}
            {codigo}
          </button>
        </>
      ) : (
        <>
          <p className="empty-note">
            {t("whatsapp.que_es")}
          </p>
          <button type="button" className="reco-btn" disabled={pidiendo} onClick={pedirCodigo}>
            {t(pidiendo ? "whatsapp.generando" : "whatsapp.conectar")}
          </button>
        </>
      )}

      {error && <p className="anular-error" role="alert">{error}</p>}
    </div>
  );
}
