"use client";

import { FileText, Upload } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";

import { ACEPTA_CV, MAX_MOTIVO, problemaDelCv } from "@/lib/empleo/postulacion";

import { FORMULARIO as T } from "./textos";

/** Se manda a `/api/empleo/postular`. Si algo falla, lo escrito queda en su lugar. */
export default function FormularioPostulacion() {
  const [estado, setEstado] = useState<"listo" | "enviando" | "enviado">("listo");
  const [problema, setProblema] = useState("");
  const [problemaCv, setProblemaCv] = useState("");
  const [archivo, setArchivo] = useState("");
  const campoCv = useRef<HTMLInputElement>(null);
  const recibido = useRef<HTMLDivElement>(null);

  // El formulario desaparece al enviarse: el foco pasa al aviso, así también lo lee un lector de pantalla.
  useEffect(() => {
    if (estado === "enviado") recibido.current?.focus();
  }, [estado]);

  function alElegirCv() {
    const cv = campoCv.current?.files?.[0];
    setArchivo(cv?.name ?? "");
    setProblemaCv((cv && problemaDelCv(cv)) || "");
  }

  async function enviar(evento: FormEvent<HTMLFormElement>) {
    evento.preventDefault();
    const datos = new FormData(evento.currentTarget);
    const cv = campoCv.current?.files?.[0];
    const falla = cv ? problemaDelCv(cv) : T.faltaCv;
    setProblema("");
    setProblemaCv(falla ?? "");
    if (falla) {
      campoCv.current?.focus();
      return;
    }

    setEstado("enviando");
    try {
      const respuesta = await fetch("/api/empleo/postular", { method: "POST", body: datos });
      if (respuesta.ok) {
        setEstado("enviado");
        return;
      }
      const cuerpo = (await respuesta.json().catch(() => null)) as { error?: string } | null;
      setProblema(cuerpo?.error || T.fallo);
    } catch {
      setProblema(T.sinConexion);
    }
    setEstado("listo");
  }

  if (estado === "enviado") {
    return (
      <div className="ew-recibido" ref={recibido} tabIndex={-1}>
        <h3>{T.listoTitulo}</h3>
        <p>{T.listoTexto}</p>
      </div>
    );
  }

  return (
    <form className="ew-formulario ew-postular" onSubmit={enviar}>
      <label>
        {T.nombre}
        <input name="nombre" autoComplete="name" required pattern=".*\S.*" maxLength={120} />
      </label>
      <label>
        {T.email}
        <input name="email" type="email" autoComplete="email" required maxLength={180} />
      </label>
      <label>
        {T.telefono}
        <input name="telefono" type="tel" autoComplete="tel" required pattern=".*\S.*" maxLength={50} />
      </label>
      <label>
        {T.lugar}
        <input name="lugar" required pattern=".*\S.*" maxLength={120} />
      </label>
      <label className="ancho">
        <span>
          {T.motivo} <small>{T.motivoAyuda}</small>
        </span>
        <textarea name="motivo" rows={5} required maxLength={MAX_MOTIVO} />
      </label>

      <div className="ancho ew-cv">
        <label data-mal={problemaCv ? "" : undefined}>
          <span>{T.cv}</span>
          <input
            ref={campoCv}
            name="cv"
            type="file"
            accept={ACEPTA_CV}
            onChange={alElegirCv}
            aria-describedby="cv-ayuda"
            aria-invalid={problemaCv ? true : undefined}
          />
          <span className="ew-cv-campo">
            {archivo ? <FileText size={20} aria-hidden /> : <Upload size={20} aria-hidden />}
            <b>{archivo || T.cvElegir}</b>
            {archivo ? <i>{T.cvCambiar}</i> : null}
          </span>
        </label>
        <small id="cv-ayuda" role="status" data-mal={problemaCv ? "" : undefined}>
          {problemaCv || T.cvAyuda}
        </small>
      </div>

      <div className="ancho ew-casillas">
        <label>
          <input type="checkbox" name="mayor" value="si" required />
          <span>{T.mayor}</span>
        </label>
        <label>
          <input type="checkbox" name="acepta" value="si" required />
          <span>{T.acepta}</span>
        </label>
        <Link href="/privacidad" target="_blank">
          {T.privacidad}
        </Link>
      </div>

      <div className="ew-trampa" aria-hidden="true">
        <input name="website" tabIndex={-1} autoComplete="off" />
      </div>

      <button type="submit" className="ew-boton" disabled={estado === "enviando"}>
        {estado === "enviando" ? T.enviando : T.enviar}
      </button>
      <p role="alert" data-mal="">
        {problema}
      </p>
    </form>
  );
}
