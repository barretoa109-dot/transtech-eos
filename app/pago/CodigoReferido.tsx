"use client";

import { useEffect, useRef, useState } from "react";
import { useTranslations } from "use-intl";
import { Check, Loader2 } from "lucide-react";

type Problema = "no_existe" | "propio" | "ya_es_cliente" | "no_guardo";
const PROBLEMAS: readonly string[] = ["no_existe", "propio", "ya_es_cliente", "no_guardo"];

/**
 * El código de referido del vendedor. Se guarda en la cuenta, así vale para la
 * transferencia y para la tarjeta.
 *
 * `antesDePagar` guarda el código que se escribió sin tocar "Aplicar". Si está
 * mal frena una sola vez, para que se pueda corregir: al insistir, el pago sigue.
 */
export function useCodigoReferido(listo: boolean) {
  const [texto, setTexto] = useState("");
  const [aplicado, setAplicado] = useState<string | null>(null);
  const [problema, setProblema] = useState<Problema | null>(null);
  const [guardando, setGuardando] = useState(false);
  const yaAvisado = useRef("");

  useEffect(() => {
    if (!listo) return;
    let activo = true;
    fetch("/api/pagos/referido", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((r) => {
        if (activo && r?.codigo) setAplicado(r.codigo);
      })
      .catch(() => {});
    return () => {
      activo = false;
    };
  }, [listo]);

  async function aplicar(): Promise<boolean> {
    const codigo = texto.trim();
    if (!codigo) return true;
    setGuardando(true);
    setProblema(null);
    try {
      const r = await fetch("/api/pagos/referido", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ codigo }),
      });
      const datos = await r.json().catch(() => null);
      if (r.ok && datos?.codigo) {
        setAplicado(datos.codigo);
        setTexto("");
        return true;
      }
      setProblema(PROBLEMAS.includes(datos?.motivo) ? datos.motivo : "no_guardo");
    } catch {
      setProblema("no_guardo");
    } finally {
      setGuardando(false);
    }
    return false;
  }

  async function antesDePagar(): Promise<boolean> {
    const codigo = texto.trim();
    if (!codigo || yaAvisado.current === codigo) return true;
    if (await aplicar()) return true;
    yaAvisado.current = codigo;
    // El botón de pagar está más abajo: sin esto el aviso queda fuera de la vista.
    const campo = document.getElementById("codigo-referido");
    campo?.closest("details")?.setAttribute("open", "");
    campo?.scrollIntoView({ block: "center" });
    campo?.focus({ preventScroll: true });
    return false;
  }

  function escribir(valor: string) {
    setTexto(valor);
    setProblema(null);
  }

  return { texto, escribir, aplicado, problema, guardando, aplicar, antesDePagar };
}

export default function CodigoReferido({ referido }: { referido: ReturnType<typeof useCodigoReferido> }) {
  const t = useTranslations("pago.checkout.referido");
  const { texto, escribir, aplicado, problema, guardando, aplicar } = referido;

  if (aplicado) {
    return (
      <p className="eos-referido-listo" role="status">
        <Check size={16} />
        {t("aplicado", { codigo: `EOS ${aplicado}` })}
      </p>
    );
  }

  return (
    <details className="eos-referido">
      <summary>{t("tengo")}</summary>
      <label htmlFor="codigo-referido">{t("campo")}</label>
      <div className="eos-referido-fila">
        <input
          id="codigo-referido"
          maxLength={60}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          placeholder={t("ejemplo")}
          value={texto}
          aria-invalid={problema !== null}
          aria-describedby={problema ? "codigo-referido-problema" : undefined}
          onChange={(e) => escribir(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            e.preventDefault();
            void aplicar();
          }}
        />
        <button type="button" onClick={() => void aplicar()} disabled={guardando || !texto.trim()}>
          {guardando ? <Loader2 className="spin" size={16} /> : t("aplicar")}
        </button>
      </div>
      {problema && (
        <p id="codigo-referido-problema" role="alert">
          {t(`problema.${problema}`)} {t("segui")}
        </p>
      )}
    </details>
  );
}
