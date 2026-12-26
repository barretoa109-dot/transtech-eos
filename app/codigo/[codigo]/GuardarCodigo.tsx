"use client";

import { useState } from "react";
import { useTranslations } from "use-intl";

import { COOKIE_CODIGO, DIAS_CODIGO } from "@/lib/referidos/codigo";

const PROBLEMAS = ["no_existe", "propio", "ya_es_cliente", "no_guardo"] as const;
type Problema = (typeof PROBLEMAS)[number];

export default function GuardarCodigo({ codigo, conSesion }: { codigo: string; conSesion: boolean }) {
  const t = useTranslations("pago.enlace");
  const tProblema = useTranslations("pago.checkout.referido.problema");
  const [estado, setEstado] = useState<"inicial" | "guardando" | "listo">("inicial");
  const [problema, setProblema] = useState<Problema | null>(null);
  const visible = `EOS ${codigo}`;

  // Una cuenta nueva sigue al onboarding y no vuelve acá: el código queda en
  // el navegador y se guarda al abrir la sesión (lib/auth/tras-sesion.ts).
  function entrar() {
    const seguro = window.location.protocol === "https:" ? "; secure" : "";
    document.cookie = `${COOKIE_CODIGO}=${codigo}; path=/; max-age=${DIAS_CODIGO * 86_400}; samesite=lax${seguro}`;
    window.location.assign(`/login?next=${encodeURIComponent(`/codigo/${codigo}`)}`);
  }

  async function guardar() {
    setEstado("guardando");
    setProblema(null);
    try {
      const r = await fetch("/api/pagos/referido", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codigo }),
      });
      if (r.ok) {
        setEstado("listo");
        return;
      }
      const datos = await r.json().catch(() => null);
      setProblema(PROBLEMAS.find((p) => p === datos?.motivo) ?? "no_guardo");
    } catch {
      setProblema("no_guardo");
    }
    setEstado("inicial");
  }

  return (
    <main className="pagina">
      <section className="tarjeta">
        <h1>{t(estado === "listo" ? "listo" : "titulo", { codigo: visible })}</h1>
        <p>{t(estado === "listo" ? "listo_texto" : "texto")}</p>
        {problema && <p className="problema" role="alert">{tProblema(problema)}</p>}
        {estado === "listo" ? (
          <button type="button" onClick={() => window.location.assign("/eos/chat")}>{t("ir")}</button>
        ) : (
          <button type="button" disabled={estado === "guardando"} onClick={conSesion ? guardar : entrar}>
            {t(conSesion ? "usar" : "entrar")}
          </button>
        )}
      </section>

      <style jsx>{`
        .pagina { min-height: 100vh; display: grid; place-items: center; padding: 22px 16px; box-sizing: border-box;
          background: linear-gradient(180deg, #ffffff 0%, #f5f9ff 52%, #edf4ff 100%); color: #071226; font-family: Inter, Arial, sans-serif; }
        .tarjeta { width: min(480px, 100%); box-sizing: border-box; padding: 32px 26px; border: 1px solid #dbe5f2; border-radius: 24px; background: #fff; }
        h1 { margin: 0; font-size: 28px; font-weight: 800; line-height: 1.2; letter-spacing: -0.03em; overflow-wrap: anywhere; }
        p { margin: 12px 0 0; color: #475569; font-size: 16px; line-height: 1.55; }
        .problema { color: #b91c1c; }
        button { width: 100%; min-height: 50px; margin-top: 24px; border: 0; border-radius: 14px; background: #2563eb; color: #fff;
          font-size: 16px; font-weight: 800; cursor: pointer; }
        button:disabled { opacity: 0.6; cursor: wait; }
      `}</style>
    </main>
  );
}
