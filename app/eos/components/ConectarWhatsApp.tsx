"use client";

import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { useTranslations } from "use-intl";
import { useErrores } from "./regional/useErrores";

/**
 * Conectar el WhatsApp Business de la empresa.
 *
 * Manda los datos a `POST /api/crm/whatsapp/canal`, que prueba el token contra Meta
 * ANTES de guardar nada, lo pasa a Vault y devuelve solo lo que hace falta para
 * terminar en Meta (el token de verificación del webhook).
 *
 * El token y el secreto de la app se escriben acá una vez y no vuelven a mostrarse:
 * la pantalla no tiene forma de leerlos de nuevo, a propósito.
 */

export function urlDelWebhook(): string {
  return typeof window === "undefined" ? "/api/whatsapp/webhook" : `${window.location.origin}/api/whatsapp/webhook`;
}

export function Copiable({ valor, etiqueta }: { valor: string; etiqueta: string }) {
  const t = useTranslations("crm");
  const [copiado, setCopiado] = useState(false);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(valor);
      setCopiado(true);
      window.setTimeout(() => setCopiado(false), 1600);
    } catch {
      /* sin portapapeles: la persona puede seleccionar el texto a mano */
    }
  }

  return (
    <div style={{ marginBottom: 8 }}>
      <small style={{ color: "var(--muted)", display: "block" }}>{etiqueta}</small>
      <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
        <code style={{ flex: 1, overflowWrap: "anywhere", fontSize: 12 }}>{valor}</code>
        <button type="button" className="ghost-btn" onClick={copiar} aria-label={t("conectar.copiar", { que: etiqueta })}>
          {copiado ? <Check size={13} /> : <Copy size={13} />}
        </button>
      </div>
    </div>
  );
}

/** Los pasos que quedan del lado de Meta. Se muestran al conectar y en los ajustes. */
export function InstruccionesWebhook({ verifyToken, conAppPropia }: { verifyToken: string; conAppPropia: boolean }) {
  const t = useTranslations("crm");
  return (
    <div className="card" style={{ background: "var(--panel)" }}>
      <div className="card-title">{t("conectar.ultimo_paso")}</div>
      <p className="prose" style={{ fontSize: 13 }}>
        {t.rich("conectar.webhook", { b: (x) => <strong>{x}</strong> })}
      </p>
      <Copiable etiqueta={t("conectar.url")} valor={urlDelWebhook()} />
      <Copiable etiqueta={t("conectar.verificacion")} valor={verifyToken} />
      <p className="prose" style={{ fontSize: 13 }}>
        {t.rich("conectar.campos", { b: (x) => <strong>{x}</strong> })}{" "}
        {t(conAppPropia ? "conectar.con_secreto" : "conectar.sin_secreto")}
      </p>
    </div>
  );
}

type Props = { onConectado: () => void; reconexion?: boolean };

export default function ConectarWhatsApp({ onConectado, reconexion = false }: Props) {
  const t = useTranslations("crm");
  const { delServidor } = useErrores();
  const [phoneNumberId, setPhoneNumberId] = useState("");
  const [wabaId, setWabaId] = useState("");
  const [token, setToken] = useState("");
  const [appSecret, setAppSecret] = useState("");
  const [nombre, setNombre] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [error, setError] = useState("");
  const [campoConError, setCampoConError] = useState("");
  const [listo, setListo] = useState<{ verify_token: string; conAppPropia: boolean } | null>(null);

  async function conectar(e: React.FormEvent) {
    e.preventDefault();
    if (enviando) return;

    setEnviando(true);
    setError("");
    setCampoConError("");

    try {
      const respuesta = await fetch("/api/crm/whatsapp/canal", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          phone_number_id: phoneNumberId,
          waba_id: wabaId,
          token,
          app_secret: appSecret,
          nombre_visible: nombre,
        }),
      });

      const datos = await respuesta.json().catch(() => null);
      if (!respuesta.ok) {
        setError(delServidor(datos?.error, t("conectar.no_conecto")));
        setCampoConError(datos?.campo || "");
        return;
      }

      // El token ya está en Vault: se borra de la memoria de la pantalla.
      setToken("");
      setAppSecret("");
      setListo({ verify_token: datos.webhook.verify_token, conAppPropia: Boolean(appSecret) });
      onConectado();
    } catch {
      setError(t("sin_red"));
    } finally {
      setEnviando(false);
    }
  }

  if (listo) {
    return (
      <>
        <div className="card">
          <div className="card-title">{t("conectar.listo")}</div>
          <p className="prose">
            {t.rich("conectar.listo_detalle", { b: (x) => <strong>{x}</strong> })}
          </p>
        </div>
        <InstruccionesWebhook verifyToken={listo.verify_token} conAppPropia={listo.conAppPropia} />
      </>
    );
  }

  const conError = (campo: string) => (campoConError === campo ? { borderColor: "var(--red)" } : undefined);

  return (
    <form className="card" onSubmit={conectar}>
      <div className="card-title">{t(reconexion ? "conectar.de_nuevo" : "conectar.titulo")}</div>
      <p className="prose">
        {t.rich("conectar.explicacion", { b: (x) => <strong>{x}</strong> })}
      </p>

      <div className="neg-form" style={{ flexDirection: "column", alignItems: "stretch" }}>
        <label className="neg-field">
          <span>{t("conectar.id_telefono")}</span>
          <input
            className="neg-input"
            style={conError("phone_number_id")}
            inputMode="numeric"
            placeholder={t("conectar.ejemplo", { ejemplo: "109876543210987" })}
            value={phoneNumberId}
            onChange={(ev) => setPhoneNumberId(ev.target.value.replace(/[^\d]/g, ""))}
            required
          />
          <small style={{ color: "var(--muted)" }}>{t("conectar.donde")}</small>
        </label>

        <label className="neg-field">
          <span>{t("conectar.id_cuenta")}</span>
          <input
            className="neg-input"
            style={conError("waba_id")}
            inputMode="numeric"
            placeholder={t("conectar.ejemplo", { ejemplo: "123456789012345" })}
            value={wabaId}
            onChange={(ev) => setWabaId(ev.target.value.replace(/[^\d]/g, ""))}
          />
          <small style={{ color: "var(--muted)" }}>{t("conectar.id_cuenta_detalle")}</small>
        </label>

        <label className="neg-field">
          <span>{t("conectar.token")}</span>
          <input
            className="neg-input"
            style={conError("token")}
            type="password"
            autoComplete="off"
            placeholder="EAAG…"
            value={token}
            onChange={(ev) => setToken(ev.target.value)}
            required
          />
          <small style={{ color: "var(--muted)" }}>
            {t.rich("conectar.token_detalle", { em: (x) => <em>{x}</em> })}
          </small>
        </label>

        <label className="neg-field">
          <span>{t("conectar.secreto")}</span>
          <input
            className="neg-input"
            style={conError("app_secret")}
            type="password"
            autoComplete="off"
            value={appSecret}
            onChange={(ev) => setAppSecret(ev.target.value)}
          />
          <small style={{ color: "var(--muted)" }}>
            {t("conectar.secreto_detalle")}
          </small>
        </label>

        <label className="neg-field">
          <span>{t("conectar.nombre")}</span>
          <input className="neg-input" value={nombre} maxLength={120} onChange={(ev) => setNombre(ev.target.value)} />
        </label>
      </div>

      {error && (
        <p className="neg-error" role="alert">
          {error}
        </p>
      )}

      <button type="submit" className="reco-btn" disabled={enviando || !phoneNumberId || !token}>
        {t(enviando ? "conectar.probando" : "conectar.conectar")}
      </button>
    </form>
  );
}
