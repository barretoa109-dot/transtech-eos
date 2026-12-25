"use client";

import { FormEvent, useState } from "react";
import { useTranslations } from "use-intl";
import { motivoDeEntrada } from "@/lib/auth/errores";
import { createClient } from "@/lib/supabase/client";
import { isPasswordPwned } from "@/lib/pwnedPassword";
import CampoContrasena from "./CampoContrasena";

interface Props {
  onLogin: () => void;
}

export default function RegisterForm({ onLogin }: Props) {
  const t = useTranslations("entrada");
  const supabase = createClient();

  const [nombre, setNombre] = useState("");
  const [email, setEmail] = useState("");
  const [whatsapp, setWhatsapp] = useState("");
  const [password, setPassword] = useState("");

  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [successMessage, setSuccessMessage] = useState("");
  // Se separa del error normal porque no hay nada roto: la persona ya tiene
  // cuenta, y lo que necesita no es un mensaje de error sino un botón que la
  // lleve a ingresar.
  const [cuentaExistente, setCuentaExistente] = useState(false);

  async function register(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const cleanName = nombre.trim();
    const cleanEmail = email.trim().toLowerCase();
    const cleanWhatsapp = whatsapp.trim();

    setErrorMessage("");
    setSuccessMessage("");
    setCuentaExistente(false);

    if (!cleanName || !cleanEmail || !password) {
      setErrorMessage(t("registro.faltan"));
      return;
    }

    if (password.length < 8) {
      setErrorMessage(t("errores.contrasena_corta"));
      return;
    }

    setLoading(true);

    try {
      if (await isPasswordPwned(password)) {
        setErrorMessage(t("errores.contrasena_filtrada"));
        return;
      }

      const { data, error } = await supabase.auth.signUp({
        email: cleanEmail,
        password,
        options: {
          // A onboarding y no al chat: es una cuenta que recién nace, y la
          // conversación fundacional existe hace tiempo sin que nada la
          // enlazara — 0 de 40 usuarios la usaron nunca.
          emailRedirectTo: `${window.location.origin}/auth/callback?next=/eos/onboarding`,
          data: {
            nombre: cleanName,
            whatsapp: cleanWhatsapp,
            plan: "free",
          },
        },
      });

      if (error) {
        throw error;
      }

      if (!data.user) {
        throw new Error("Supabase no devolvió el usuario creado.");
      }

      /*
       * Cuenta duplicada: Supabase no avisa con un error.
       *
       * Para no dejar adivinar desde afuera qué correos ya están registrados,
       * signUp() con un correo ya confirmado responde SIN error, sin sesión,
       * y con un usuario que tiene `identities: []` —hasta el `created_at`
       * viene falsificado con la fecha de ahora—. Sin este chequeo, quien
       * reintenta registrarse con su propio correo ve "Cuenta creada, revisá
       * tu correo" y espera para siempre una confirmación que nunca llega,
       * porque no se creó nada ni se mandó nada.
       */
      if (data.user.identities?.length === 0) {
        setCuentaExistente(true);
        return;
      }

      // Si la confirmación de correo está desactivada,
      // ya existe sesión y podemos guardar el perfil inmediatamente.
      if (data.session) {
        const { error: profileError } = await supabase
          .from("usuarios")
          .upsert(
            {
              id: data.user.id,
              nombre: cleanName,
              email: cleanEmail,
              whatsapp: cleanWhatsapp || null,
              plan: "free",
            },
            {
              onConflict: "id",
            }
          );

        if (profileError) {
          throw profileError;
        }

        // Sin esperar respuesta: si falla, no hay nada que el usuario deba
        // ver ni reintentar acá — es un correo de cortesía, no un paso del
        // registro.
        fetch("/api/auth/bienvenida", { method: "POST" }).catch(() => {});

        window.location.assign("/eos/onboarding");
        return;
      }

      setSuccessMessage(t("registro.lista"));

      setNombre("");
      setEmail("");
      setWhatsapp("");
      setPassword("");
    } catch (error) {
      console.error("Error de registro:", error);
      const motivo = motivoDeEntrada(error);
      setErrorMessage(motivo ? t(`errores.${motivo}`) : t("registro.no_se_pudo"));
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="rounded-3xl border border-white/10 bg-[#060c1c]/90 p-8 shadow-2xl backdrop-blur-xl sm:p-10">
      <h2 className="text-4xl font-black">{t("registro.titulo")}</h2>

      <p className="mt-3 text-slate-400">
        {t("registro.texto")}
      </p>

      <form onSubmit={register}>
        <input
          type="text"
          autoComplete="name"
          required
          aria-label={t("campos.nombre")}
          className="mt-8 w-full rounded-xl border border-white/10 bg-white/[0.03] p-4 text-white outline-none transition focus:border-[#2f72d6] focus:bg-white/[0.05]"
          placeholder={t("campos.nombre")}
          value={nombre}
          onChange={(event) => setNombre(event.target.value)}
        />

        <input
          type="email"
          autoComplete="email"
          required
          aria-label={t("campos.correo")}
          className="mt-4 w-full rounded-xl border border-white/10 bg-white/[0.03] p-4 text-white outline-none transition focus:border-[#2f72d6] focus:bg-white/[0.05]"
          placeholder={t("campos.correo")}
          value={email}
          onChange={(event) => setEmail(event.target.value)}
        />

        <input
          type="tel"
          autoComplete="tel"
          aria-label={t("campos.whatsapp")}
          className="mt-4 w-full rounded-xl border border-white/10 bg-white/[0.03] p-4 text-white outline-none transition focus:border-[#2f72d6] focus:bg-white/[0.05]"
          placeholder={t("campos.whatsapp")}
          value={whatsapp}
          onChange={(event) => setWhatsapp(event.target.value)}
        />

        <CampoContrasena
          autoComplete="new-password"
          required
          minLength={8}
          aria-label={t("campos.contrasena")}
          className="mt-4 w-full rounded-xl border border-white/10 bg-white/[0.03] p-4 text-white outline-none transition focus:border-[#2f72d6] focus:bg-white/[0.05]"
          placeholder={t("campos.contrasena")}
          value={password}
          onChange={(event) => setPassword(event.target.value)}
        />

        {errorMessage && (
          <div role="alert" className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
            {errorMessage}
          </div>
        )}

        {successMessage && (
          <div role="status" className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 p-4 text-sm leading-6 text-emerald-300">
            {successMessage}
          </div>
        )}

        {cuentaExistente && (
          <div role="status" className="mt-4 rounded-xl border border-[#6fa3e8]/30 bg-[#2f72d6]/10 p-4 text-sm leading-6 text-[#a9c6ee]">
            {t.rich("registro.existente", {
              entrar: (texto) => (
                <button
                  type="button"
                  onClick={onLogin}
                  className="font-bold underline underline-offset-2 hover:text-white"
                >
                  {texto}
                </button>
              ),
            })}
          </div>
        )}

        <button
          type="submit"
          disabled={loading}
          className="mt-8 w-full rounded-xl bg-gradient-to-br from-[#2f72d6] to-[#113f8c] p-4 font-bold text-white shadow-[0_8px_22px_rgba(22,86,189,.35)] transition hover:-translate-y-0.5 disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0"
        >
          {loading ? t("registro.creando") : t("registro.crear")}
        </button>
      </form>

      <div className="mt-8 text-center">
        <span className="text-slate-400">{t("registro.con_cuenta")}</span>

        <button
          type="button"
          onClick={onLogin}
          className="ml-2 font-bold text-[#6fa3e8] transition hover:text-[#a9c6ee]"
        >
          {t("registro.entrar")}
        </button>
      </div>
    </div>
  );
}
