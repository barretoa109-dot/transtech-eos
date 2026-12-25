"use client";

import { useState } from "react";
import { ArrowUp, Mic, Search, X } from "lucide-react";
import { useTranslations } from "use-intl";

import { fusionarDictado } from "@/lib/eos/dictado";
import { useDictado } from "../useDictado";

type Props = {
  placeholder: string;
  onEnviar: (texto: string) => void;
  /** En Más la caja no manda nada: filtra las funciones mientras se escribe. */
  busqueda?: { valor: string; onCambiar: (valor: string) => void };
  /** El texto lo guarda quien la usa, para no perderlo si algo falla al mandar. */
  control?: { valor: string; onCambiar: (cambio: (antes: string) => string) => void };
  autoFoco?: boolean;
  ocupada?: boolean;
};

/** La caja redonda de una línea: se escribe o se dicta, y se manda. */
export default function CajaDeTexto({ placeholder, onEnviar, busqueda, control, autoFoco = false, ocupada = false }: Props) {
  const t = useTranslations();
  const [propio, setPropio] = useState("");
  const texto = busqueda?.valor ?? control?.valor ?? propio;
  const actualizar = control?.onCambiar ?? setPropio;
  const cambiar = (valor: string) => (busqueda ? busqueda.onCambiar(valor) : actualizar(() => valor));
  const dictado = useDictado((tramo) => actualizar((antes) => fusionarDictado(antes, tramo)));

  function enviar() {
    const limpio = texto.trim();
    if (!limpio || busqueda || ocupada) return;
    if (dictado.estado !== "inactivo") dictado.alternar();
    onEnviar(limpio);
    if (!control) setPropio("");
  }

  return (
    <div className="eo-caja-zona">
      <form
        className="eo-caja"
        role={busqueda ? "search" : undefined}
        onSubmit={(e) => {
          e.preventDefault();
          enviar();
        }}
      >
        {busqueda ? <Search size={20} className="eo-suave" /> : null}
        <input
          value={texto}
          maxLength={500}
          autoComplete="off"
          autoFocus={autoFoco}
          enterKeyHint={busqueda ? "search" : "send"}
          placeholder={dictado.escuchando ? dictado.provisorio || t("marco.caja.escuchando") : placeholder}
          aria-label={placeholder}
          onChange={(e) => cambiar(e.target.value)}
        />
        {busqueda ? (
          texto ? (
            <button type="button" className="eo-caja-x" aria-label={t("marco.caja.borrar")} onClick={() => cambiar("")}>
              <X size={20} />
            </button>
          ) : null
        ) : texto.trim() || !dictado.soportado ? (
          <button type="submit" className="eo-mandar" aria-label={t("common.acciones.enviar")} disabled={!texto.trim() || ocupada}>
            <ArrowUp size={20} />
          </button>
        ) : (
          <button
            type="button"
            className={`eo-mandar${dictado.escuchando ? " escuchando" : ""}`}
            aria-label={dictado.estado === "inactivo" ? t("marco.caja.dictar") : t("marco.caja.dejar_de_dictar")}
            aria-pressed={dictado.estado !== "inactivo"}
            onClick={dictado.alternar}
          >
            <Mic size={20} />
          </button>
        )}
      </form>
      {dictado.error ? (
        <p className="eo-caja-error" role="alert">
          {t("marco.caja.error", { motivo: dictado.error })}
        </p>
      ) : null}
    </div>
  );
}
