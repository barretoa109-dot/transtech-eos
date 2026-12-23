"use client";

import { useState, type FormEvent } from "react";

import { supabase } from "@/lib/supabase";

/** El pedido de contacto de la portada. Se guarda en `leads`. */
export default function FormularioContacto() {
  const [estado, setEstado] = useState<"listo" | "enviando" | "enviado" | "fallo">("listo");

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const formulario = evento.currentTarget;
    const datos = new FormData(formulario);
    const campo = (nombre: string) => String(datos.get(nombre) ?? "").trim();

    setEstado("enviando");
    const { error } = await supabase.from("leads").insert([
      {
        nombre: campo("nombre"),
        whatsapp: campo("whatsapp"),
        empresa: campo("empresa"),
        problema: campo("problema"),
      },
    ]);

    if (error) {
      console.error(error);
      setEstado("fallo");
      return;
    }
    formulario.reset();
    setEstado("enviado");
  }

  return (
    <form className="ew-formulario" onSubmit={enviar}>
      {/* El patrón pide algo más que espacios. */}
      <label>
        Nombre y apellido
        <input name="nombre" autoComplete="name" required pattern=".*\S.*" />
      </label>
      <label>
        WhatsApp
        <input name="whatsapp" type="tel" autoComplete="tel" required pattern=".*\S.*" />
      </label>
      <label className="ancho">
        <span>
          Empresa o profesión <small>(si querés)</small>
        </span>
        <input name="empresa" autoComplete="organization" />
      </label>
      <label className="ancho">
        ¿Qué querés mejorar?
        <textarea name="problema" rows={4} required />
      </label>
      <button type="submit" className="ew-boton" disabled={estado === "enviando"}>
        {estado === "enviando" ? "Enviando…" : "Enviar"}
      </button>
      <p role="status">
        {estado === "enviado"
          ? "Listo, lo recibimos. Te vamos a escribir."
          : estado === "fallo"
            ? "No se pudo enviar. Probá de nuevo."
            : null}
      </p>
    </form>
  );
}
