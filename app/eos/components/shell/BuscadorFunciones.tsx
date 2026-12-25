"use client";

import { ChevronRight } from "lucide-react";
import { useTranslations } from "use-intl";

import type { Espacio, FuncionOcultable, SeccionEOS } from "../espacios";
import CajaDeTexto from "./CajaDeTexto";
import { useShell } from "./ShellContext";
import { useSecciones } from "./useSecciones";

/** La caja que filtra las funciones mientras se escribe. Está en Más y en el Inicio de Negocio. */
export function BuscadorFunciones({ valor, onCambiar }: { valor: string; onCambiar: (valor: string) => void }) {
  const t = useTranslations("marco.buscador");
  return <CajaDeTexto placeholder={t("buscar")} onEnviar={() => undefined} busqueda={{ valor, onCambiar }} />;
}

/** Lo encontrado. Cada fila abre la función en su parte exacta. */
export function FuncionesEncontradas({
  texto,
  espacio,
  ocultas,
}: {
  texto: string;
  espacio: Espacio;
  ocultas: FuncionOcultable[];
}) {
  const t = useTranslations("marco.buscador");
  const { irA } = useShell();
  const encontradas = useSecciones().buscar(texto, espacio, ocultas);

  if (encontradas.length === 0) {
    return <p className="eo-vacio">{t("nada", { texto: texto.trim() })}</p>;
  }

  return encontradas.map(({ seccion, parte }) => (
    <Funcion
      key={`${seccion.id}-${parte.clave}`}
      Icono={seccion.Icono}
      titulo={parte.etiqueta}
      detalle={seccion.partes.length > 1 ? t("dentro_de", { seccion: seccion.etiqueta }) : seccion.detalle}
      onAbrir={() => irA(seccion.id, parte.clave)}
    />
  ));
}

/** Una función: la fila entera se toca. */
export function Funcion({
  Icono,
  titulo,
  detalle,
  avisos,
  onAbrir,
}: {
  Icono: SeccionEOS["Icono"];
  titulo: string;
  detalle: string;
  avisos?: number;
  onAbrir: () => void;
}) {
  const t = useTranslations("marco.buscador");
  return (
    <button type="button" className="eo-fila" onClick={onAbrir}>
      <span className="eo-icono suelto">
        <Icono size={24} />
      </span>
      <span className="eo-fila-texto">
        <b>{titulo}</b>
        <small>
          {avisos ? <span className="eo-atencion">{t("para_atender", { n: avisos })} · </span> : null}
          {detalle}
        </small>
      </span>
      <ChevronRight size={20} className="eo-suave" />
    </button>
  );
}
