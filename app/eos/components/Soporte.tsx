"use client";

import { useState } from "react";
import { LifeBuoy } from "lucide-react";
import { useTranslations } from "use-intl";

import TextosDeSeccion from "./regional/TextosDeSeccion";
import { useErrores } from "./regional/useErrores";

/**
 * Pedir ayuda sin salir de EOS.
 *
 * ============================================================
 * POR QUÉ UN FORMULARIO Y NO UNA DIRECCIÓN
 * ============================================================
 *
 * Poner "escribinos a soporte@" es más fácil y no sirve igual. Obliga a salir
 * del producto, abrir el correo, acordarse de contar quién sos y desde dónde
 * escribís. En ese camino se pierde la mayoría: se quedan con el problema y se
 * van sin decir nada, que es la peor forma de perder a alguien porque ni
 * siquiera te enterás de que se fue.
 *
 * Acá se escribe en dos líneas y se manda. Quién es, qué plan tiene y qué
 * módulos contrató lo agrega el servidor: el usuario no tiene por qué saber
 * qué datos necesitamos nosotros para ayudarlo.
 *
 * La dirección se sigue mostrando abajo, para quien prefiera su propio correo o
 * necesite adjuntar algo.
 */

const CORREO = "soporte@transtech.com.py";

type Props = {
  pantalla?: string;
  /** Arranca con el formulario abierto (el botón "Ayuda" de la barra de arriba). */
  abiertoInicial?: boolean;
  /** Se llama al cerrar o cancelar, para que quien lo contiene se cierre también. */
  onCerrar?: () => void;
};

export default function Soporte(props: Props) {
  return (
    <TextosDeSeccion archivo="cuenta">
      <Formulario {...props} />
    </TextosDeSeccion>
  );
}

function Formulario({ pantalla, abiertoInicial = false, onCerrar }: Props) {
  const t = useTranslations("cuenta");
  const tc = useTranslations("common");
  const { delServidor } = useErrores();

  const [abierto, setAbierto] = useState(abiertoInicial);
  const [mensaje, setMensaje] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [enviado, setEnviado] = useState(false);
  const [error, setError] = useState("");

  async function enviar() {
    if (mensaje.trim().length < 10) {
      setError(t("soporte.poco"));
      return;
    }

    setEnviando(true);
    setError("");

    try {
      const respuesta = await fetch("/api/soporte", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ mensaje: mensaje.trim(), pantalla }),
      });

      const datos = await respuesta.json().catch(() => null);

      if (!respuesta.ok) {
        // El servidor devuelve la dirección cuando no puede mandar el correo:
        // nadie se queda sin forma de pedir ayuda.
        setError(delServidor(datos?.error, t("soporte.no_envio", { correo: CORREO })));
        return;
      }

      setEnviado(true);
      setMensaje("");
    } catch {
      setError(t("soporte.no_envio", { correo: CORREO }));
    } finally {
      setEnviando(false);
    }
  }

  if (!abierto) {
    return (
      <button type="button" className="soporte-abrir" onClick={() => setAbierto(true)}>
        <LifeBuoy size={15} />
        {t("soporte.abrir")}
      </button>
    );
  }

  return (
    <div className="soporte-caja">
      {enviado ? (
        <>
          <p className="soporte-listo">
            {t.rich("soporte.listo", { correo: CORREO, b: (x) => <strong>{x}</strong> })}
          </p>

          <button
            type="button"
            className="chip"
            onClick={() => {
              setEnviado(false);
              setAbierto(false);
              onCerrar?.();
            }}
          >
            {tc("acciones.cerrar")}
          </button>
        </>
      ) : (
        <>
          <p className="soporte-titulo">{t("soporte.titulo")}</p>
          <p className="soporte-sub">
            {t("soporte.detalle")}
          </p>

          <textarea
            className="neg-input soporte-texto"
            rows={4}
            maxLength={4000}
            autoFocus
            placeholder={t("soporte.ejemplo")}
            value={mensaje}
            onChange={(e) => {
              setMensaje(e.target.value);
              if (error) setError("");
            }}
          />

          {error && <p className="soporte-error" role="alert">{error}</p>}

          <div className="soporte-acciones">
            <button type="button" className="chip active" disabled={enviando} onClick={enviar}>
              {enviando ? t("soporte.enviando") : tc("acciones.enviar")}
            </button>

            <button
              type="button"
              className="chip"
              disabled={enviando}
              onClick={() => {
                setAbierto(false);
                setError("");
                onCerrar?.();
              }}
            >
              {tc("acciones.cancelar")}
            </button>
          </div>

          <p className="soporte-alternativa">
            {t.rich("soporte.directo", { correo: CORREO, a: (x) => <a href={`mailto:${CORREO}`}>{x}</a> })}
          </p>
        </>
      )}
    </div>
  );
}
