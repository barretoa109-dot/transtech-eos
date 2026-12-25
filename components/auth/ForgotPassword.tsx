"use client";

import { FormEvent, useState } from "react";
import { useTranslations } from "use-intl";
import { motivoDeEntrada } from "@/lib/auth/errores";
import { createClient } from "@/lib/supabase/client";

interface Props {
  onBack: () => void;
}

export default function ForgotPassword({ onBack }: Props) {
  const t = useTranslations("entrada");
  const supabase = createClient();

  const [email, setEmail] = useState("");
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [errorMessage, setErrorMessage] = useState("");

  async function recoverPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail) {
      setErrorMessage(t("recuperar.falta"));
      return;
    }

    setLoading(true);
    setMessage("");
    setErrorMessage("");

    const redirectTo = `${window.location.origin}/actualizar-contrasena`;

    const { error } = await supabase.auth.resetPasswordForEmail(cleanEmail, {
      redirectTo,
    });

    setLoading(false);

    if (error) {
      console.error("Error completo al recuperar contraseña:", error);
      const motivo = motivoDeEntrada(error);
      setErrorMessage(motivo ? t(`errores.${motivo}`) : t("recuperar.no_se_pudo"));
      return;
    }

    setMessage(t("recuperar.enviado"));
  }

  return (
    <div className="rounded-3xl border border-white/10 bg-[#060c1c]/90 p-10 shadow-2xl backdrop-blur-xl">
      <button
        type="button"
        onClick={onBack}
        className="mb-8 text-sm font-semibold text-[#6fa3e8] transition hover:text-[#a9c6ee]"
      >
        ← {t("recuperar.volver")}
      </button>

      <h2 className="text-4xl font-black">{t("recuperar.titulo")}</h2>

      <p className="mt-3 leading-7 text-slate-400">
        {t("recuperar.texto")}
      </p>

      <form onSubmit={recoverPassword}>
        <label
          htmlFor="recovery-email"
          className="mt-8 block text-sm font-semibold text-slate-200"
        >
          {t("campos.correo")}
        </label>

        <input
          id="recovery-email"
          type="email"
          autoComplete="email"
          required
          className="mt-2 w-full rounded-xl border border-white/10 bg-white/[0.03] p-4 text-white outline-none transition placeholder:text-slate-400 focus:border-[#2f72d6] focus:bg-white/[0.05]"
          placeholder={t("campos.correo_ejemplo")}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />

        {errorMessage && (
          <div role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
            {errorMessage}
          </div>
        )}

        {message && (
          <div role="status" className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm leading-6 text-emerald-300">
            {message}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="mt-8 w-full rounded-xl bg-gradient-to-br from-[#2f72d6] to-[#113f8c] p-4 font-bold text-white shadow-[0_8px_22px_rgba(22,86,189,.35)] transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0"
        >
          {loading ? t("recuperar.enviando") : t("recuperar.enviar")}
        </button>
      </form>
    </div>
  );
}
