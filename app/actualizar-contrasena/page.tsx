"use client";

import { FormEvent, useState } from "react";
import { useTranslations } from "use-intl";
import { motivoDeEntrada } from "@/lib/auth/errores";
import { createClient } from "@/lib/supabase/client";
import { isPasswordPwned } from "@/lib/pwnedPassword";
import CampoContrasena from "@/components/auth/CampoContrasena";
import { useRouter } from "next/navigation";

export default function ActualizarContrasenaPage() {
  const t = useTranslations("entrada");
  const supabase = createClient();
  const router = useRouter();

  const [password, setPassword] = useState("");
  const [confirmar, setConfirmar] = useState("");

  const [loading, setLoading] = useState(false);
  const [mensaje, setMensaje] = useState("");
  const [error, setError] = useState("");

  function explicar(fallo: unknown): string {
    const motivo = motivoDeEntrada(fallo);
    return motivo ? t(`errores.${motivo}`) : t("nueva.no_se_pudo");
  }

  async function actualizar(e: FormEvent) {
    e.preventDefault();

    setMensaje("");
    setError("");

    if (password.length < 8) {
      setError(t("errores.contrasena_corta"));
      return;
    }

    if (password !== confirmar) {
      setError(t("nueva.no_coinciden"));
      return;
    }

    setLoading(true);

    if (await isPasswordPwned(password)) {
      setLoading(false);
      setError(t("errores.contrasena_filtrada"));
      return;
    }

    /*
     * El enlace de recuperación no siempre deja una sesión ya abierta: el
     * `?code=` que arma Supabase por defecto exige el mismo navegador que
     * pidió el enlace, algo que casi nunca pasa con un correo (se abre desde
     * Gmail, Outlook, etc.). `token_hash` es la alternativa sin ese problema
     * — no depende de nada guardado en este navegador — pero solo llega acá
     * si la plantilla de "Reset Password" en Supabase la arma así
     * (`/actualizar-contrasena?token_hash={{ .TokenHash }}&type=recovery`).
     * Se verifica recién al mandar el formulario, no al cargar la página, a
     * propósito: así un escáner de enlaces de un cliente de correo (que solo
     * hace la petición GET, nunca aprieta un botón) no gasta el token antes
     * de que la persona lo use.
     */
    const params = new URLSearchParams(window.location.search);
    const tokenHash = params.get("token_hash");
    const tipo = params.get("type");

    if (tokenHash && tipo === "recovery") {
      const { error: errorVerificacion } = await supabase.auth.verifyOtp({
        type: "recovery",
        token_hash: tokenHash,
      });

      if (errorVerificacion) {
        setLoading(false);
        setError(explicar(errorVerificacion));
        return;
      }
    }

    const { error } = await supabase.auth.updateUser({
      password,
    });

    setLoading(false);

    if (error) {
      setError(explicar(error));
      return;
    }

    setMensaje(t("nueva.lista"));

    setTimeout(() => {
      router.replace("/login");
    }, 1500);
  }

  return (
    <main className="min-h-screen bg-[#040816] flex items-center justify-center p-6">

      <div className="w-full max-w-md rounded-3xl bg-slate-900 border border-slate-700 p-10">

        <h1 className="text-4xl font-black text-white">
          {t("nueva.titulo")}
        </h1>

        <p className="mt-3 text-slate-400">
          {t("nueva.texto")}
        </p>

        <form onSubmit={actualizar}>

          <CampoContrasena
            autoComplete="new-password"
            aria-label={t("nueva.nueva")}
            placeholder={t("nueva.nueva")}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="mt-8 w-full rounded-xl bg-slate-800 p-4 text-white"
          />

          <CampoContrasena
            autoComplete="new-password"
            aria-label={t("nueva.confirmar")}
            placeholder={t("nueva.confirmar")}
            value={confirmar}
            onChange={(e) => setConfirmar(e.target.value)}
            className="mt-4 w-full rounded-xl bg-slate-800 p-4 text-white"
          />

          {error && (
            <div role="alert" className="mt-4 rounded-xl bg-red-500/20 p-4 text-red-300">
              {error}
            </div>
          )}

          {mensaje && (
            <div role="status" className="mt-4 rounded-xl bg-green-500/20 p-4 text-green-300">
              {mensaje}
            </div>
          )}

          <button
            disabled={loading}
            className="mt-8 w-full rounded-xl bg-blue-600 p-4 font-bold text-white"
          >
            {loading
              ? t("nueva.actualizando")
              : t("nueva.actualizar")}
          </button>

        </form>

      </div>

    </main>
  );
}
