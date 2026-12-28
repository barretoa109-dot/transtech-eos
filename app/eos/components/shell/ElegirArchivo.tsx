"use client";

import { useRef, type ChangeEvent } from "react";
import { Camera, FileUp } from "lucide-react";
import { useTranslations } from "use-intl";

/** Elegir un papel para que EOS lo lea acá mismo, sin pasar por el chat. */
export default function ElegirArchivo({
  acepta,
  ayuda,
  nota,
  onArchivo,
}: {
  acepta: string;
  /** Qué se puede elegir. */
  ayuda: string;
  /** Qué pasa con el archivo después de leerlo. */
  nota: string;
  onArchivo: (archivo: File) => void;
}) {
  const t = useTranslations("common.archivo");
  const archivoRef = useRef<HTMLInputElement | null>(null);
  const fotoRef = useRef<HTMLInputElement | null>(null);

  function recibir(e: ChangeEvent<HTMLInputElement>) {
    const archivo = e.target.files?.[0];
    // Sin esto, volver a elegir el mismo archivo no dispara `change`.
    e.target.value = "";
    if (archivo) onArchivo(archivo);
  }

  return (
    <>
      <div className="eo-tarjeta">
        <button type="button" className="eo-fila" onClick={() => archivoRef.current?.click()}>
          <span className="eo-icono">
            <FileUp size={22} />
          </span>
          <span className="eo-fila-texto">
            <b>{t("elegir")}</b>
            <small>{ayuda}</small>
          </span>
        </button>
        <button type="button" className="eo-fila" onClick={() => fotoRef.current?.click()}>
          <span className="eo-icono">
            <Camera size={22} />
          </span>
          <span className="eo-fila-texto">
            <b>{t("foto")}</b>
            <small>{t("foto_ayuda")}</small>
          </span>
        </button>
      </div>
      <p className="eo-nota">{nota}</p>
      <input ref={archivoRef} type="file" accept={acepta} hidden onChange={recibir} />
      <input ref={fotoRef} type="file" accept="image/*" capture="environment" hidden onChange={recibir} />
    </>
  );
}

/** Mientras se lee: el lugar de lo que va a aparecer, y cómo cortar. */
export function Leyendo({ titulo, ayuda, onCancelar }: { titulo: string; ayuda: string; onCancelar: () => void }) {
  const t = useTranslations("common.acciones");
  return (
    <div className="ta-leyendo">
      <div role="status">
        <b>{titulo}</b>
        <p>{ayuda}</p>
      </div>
      <span className="ta-hueco grande" aria-hidden="true" />
      <span className="ta-hueco" aria-hidden="true" />
      <span className="ta-hueco" aria-hidden="true" />
      <button type="button" className="eo-ver" onClick={onCancelar}>
        {t("cancelar")}
      </button>
    </div>
  );
}
