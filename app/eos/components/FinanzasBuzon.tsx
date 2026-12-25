"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Mail } from "lucide-react";
import { useTranslations } from "use-intl";

import TextosDeSeccion from "./regional/TextosDeSeccion";

type Direccion =
  | { disponible: false }
  | {
      disponible: true;
      direccion: string;
      activo: boolean;
      correos_recibidos: number;
      ultimo_correo_en: string | null;
    };

/**
 * La dirección a la que el usuario reenvía los avisos de su banco.
 *
 * Doctrina, principio 1: cargar un movimiento a mano tiene que ser la
 * excepción. El usuario configura una regla de reenvío UNA vez y EOS se
 * alimenta solo; por eso el texto insiste en que es una sola configuración y
 * no una tarea recurrente.
 */
type Props = {
  /**
   * En Ajustes el buzón es lo único de la pantalla, y callarse ahí la deja en
   * blanco. Con esto, mientras carga o si la cuenta no lo tiene, lo dice.
   */
  explicarAusencia?: boolean;
};

export default function FinanzasBuzon(props: Props) {
  return (
    <TextosDeSeccion archivo="finanzas">
      <Buzon {...props} />
    </TextosDeSeccion>
  );
}

function Buzon({ explicarAusencia = false }: Props) {
  const t = useTranslations("finanzas.buzon");
  const [buzon, setBuzon] = useState<Direccion | null>(null);
  const [copiado, setCopiado] = useState(false);

  useEffect(() => {
    fetch("/api/finanzas/buzon", { cache: "no-store" })
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error("fallo"))))
      .then(setBuzon)
      .catch(() => setBuzon({ disponible: false }));
  }, []);

  if (!buzon || !buzon.disponible) {
    if (!explicarAusencia) return null;
    return (
      <div className="card fin-card">
        <div className="fin-head">
          <span className="fin-badge fin-badge-neutral">
            <Mail size={14} />
            {t("avisos")}
          </span>
        </div>
        {buzon ? (
          <p className="prose" style={{ marginTop: 10 }}>
            {t("no_disponible")}
          </p>
        ) : (
          <p className="neg-loading" role="status">{t("buscando")}</p>
        )}
      </div>
    );
  }

  async function copiar(direccion: string) {
    try {
      await navigator.clipboard.writeText(direccion);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Sin permiso de portapapeles el usuario todavía puede seleccionar el
      // texto a mano: no vale la pena mostrarle un error por esto.
    }
  }

  return (
    <div className="card fin-card">
      <div className="fin-head">
        <span className="fin-badge fin-badge-neutral">
          <Mail size={14} />
          {t("titulo")}
        </span>
      </div>

      <p className="prose" style={{ marginTop: 10 }}>
        {t("explica")}
      </p>

      <div className="field-row" style={{ marginTop: 12, gap: 8 }}>
        <code style={{ fontSize: 13, wordBreak: "break-all", flex: 1 }}>{buzon.direccion}</code>
        <button
          type="button"
          className="fin-editar"
          onClick={() => void copiar(buzon.direccion)}
          aria-label={t("copiar_direccion")}
          title={t("copiar")}
        >
          {copiado ? <Check size={14} /> : <Copy size={14} />}
        </button>
      </div>

      <div className="fin-sub" style={{ marginTop: 10 }}>
        {t("recibidos", { cantidad: buzon.correos_recibidos })}
      </div>
    </div>
  );
}
