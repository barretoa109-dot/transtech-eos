"use client";

import { useCallback, useEffect, useState } from "react";
import { CreditCard, Loader2, Star, Trash2 } from "lucide-react";
import { useTranslations } from "use-intl";
import { useEscape } from "./useEscape";
import TextosDeSeccion from "./regional/TextosDeSeccion";
import { esExplicado, useErrores } from "./regional/useErrores";

/**
 * Las tarjetas guardadas, y cómo sacarlas.
 *
 * ============================================================
 * POR QUÉ FALTABA Y POR QUÉ IMPORTA
 * ============================================================
 *
 * EOS sabía catastrar una tarjeta y cobrarle, pero no había ninguna pantalla
 * donde verlas ni eliminarlas. La ruta de borrado existía —borra en Bancard y
 * en nuestra base— y no la alcanzaba nadie.
 *
 * Lo detectó la certificación de Bancard: pudieron catastrar y pagar, y al ir a
 * dar de baja la tarjeta no encontraron dónde. Es un requisito para cerrar la
 * certificación, pero antes que eso es lo correcto: alguien que dejó guardado
 * un medio de pago tiene que poder retirarlo sin pedirle permiso a nadie.
 *
 * ============================================================
 * SIN NÚMEROS DE TARJETA, NUNCA
 * ============================================================
 *
 * Lo único que se muestra es lo que Bancard nos devuelve: la marca, los cuatro
 * últimos dígitos y el vencimiento. El número completo no pasa por nuestros
 * servidores ni existe en nuestra base — lo procesa Bancard en su entorno.
 */

type Tarjeta = {
  id: string;
  card_masked_number: string | null;
  card_brand: string | null;
  card_type: string | null;
  expiration_date: string | null;
  es_principal: boolean;
};

export default function MisTarjetas() {
  return (
    <TextosDeSeccion archivo="cuenta">
      <Tarjetas />
    </TextosDeSeccion>
  );
}

function Tarjetas() {
  const t = useTranslations("cuenta");
  const tc = useTranslations("common");
  const { delServidor } = useErrores();
  const [tarjetas, setTarjetas] = useState<Tarjeta[]>([]);
  const [cargando, setCargando] = useState(true);
  const [borrando, setBorrando] = useState("");
  const [confirmando, setConfirmando] = useState("");

  // Escape cierra lo que se abrió en el lugar del botón: con teclado,
  // llegar hasta "Cancelar" son varios Tab en una dirección que la
  // persona no puede prever. Ver `useEscape`.
  useEscape(confirmando !== "", () => setConfirmando(""));
  const [error, setError] = useState("");

  /*
   * No toca `cargando` al empezar: arranca en true para la primera carga, y
   * después de borrar la lista se refresca sola sin parpadear. Poner el estado
   * de forma síncrona acá además dispara renders en cascada desde el efecto.
   */
  const cargar = useCallback(async () => {
    try {
      const respuesta = await fetch("/api/pagos/bancard/tarjetas", { cache: "no-store" });

      if (!respuesta.ok) throw new Error(t("tarjetas.no_cargo"));

      const datos = await respuesta.json();
      setTarjetas(datos.tarjetas ?? []);
      setError("");
    } catch (err) {
      setError(esExplicado(err) ? err.message : t("sin_red"));
    } finally {
      setCargando(false);
    }
  }, [t]);

  useEffect(() => {
    cargar();
  }, [cargar]);

  async function eliminar(id: string) {
    setBorrando(id);
    setError("");

    try {
      const respuesta = await fetch(`/api/pagos/bancard/tarjetas/${id}`, { method: "DELETE" });

      if (!respuesta.ok) {
        const datos = await respuesta.json().catch(() => null);
        throw new Error(delServidor(datos?.error, t("tarjetas.no_elimino")));
      }

      setConfirmando("");
      await cargar();
    } catch (err) {
      setError(esExplicado(err) ? err.message : t("sin_red"));
    } finally {
      setBorrando("");
    }
  }

  return (
    <div className="card">
      <div className="card-title">{t("tarjetas.titulo")}</div>

      {cargando ? (
        <p className="empty-note">{tc("estados.cargando")}</p>
      ) : tarjetas.length === 0 ? (
        <p className="empty-note">
          {t("tarjetas.vacio")}
        </p>
      ) : (
        <div className="neg-lista">
          {tarjetas.map((tarjeta) => (
            <div className="neg-fila" key={tarjeta.id}>
              <div className="neg-fila-texto">
                <strong>
                  <CreditCard size={13} style={{ display: "inline", marginRight: 6, verticalAlign: -2 }} />
                  {tarjeta.card_masked_number ?? t("tarjetas.guardada")}
                </strong>
                <small>
                  {tarjeta.card_brand ?? "—"}
                  {tarjeta.expiration_date ? ` · ${t("tarjetas.vence", { fecha: tarjeta.expiration_date })}` : ""}
                </small>
              </div>

              {/*
                La principal es la que se usa para renovar sola cada mes. Decirlo
                importa: alguien que borra "una tarjeta cualquiera" puede estar
                borrando la que mantiene su EOS andando.
              */}
              {tarjeta.es_principal && (
                <span className="neg-estado is-ok">
                  <Star size={12} /> {t("tarjetas.renueva")}
                </span>
              )}

              {confirmando === tarjeta.id ? (
                <div className="anular-caja">
                  <p className="anular-aviso">
                    {t(tarjeta.es_principal ? "tarjetas.aviso_principal" : "tarjetas.aviso")}
                  </p>

                  <div className="anular-acciones">
                    <button
                      type="button"
                      className="chip is-danger"
                      disabled={borrando === tarjeta.id}
                      onClick={() => eliminar(tarjeta.id)}
                    >
                      {borrando === tarjeta.id ? t("eliminando") : t("tarjetas.si")}
                    </button>

                    <button
                      type="button"
                      className="chip"
                      disabled={borrando === tarjeta.id}
                      onClick={() => setConfirmando("")}
                    >
                      {tc("acciones.cancelar")}
                    </button>
                  </div>
                </div>
              ) : (
                <button
                  type="button"
                  className="chip is-danger"
                  onClick={() => setConfirmando(tarjeta.id)}
                >
                  <Trash2 size={12} style={{ display: "inline", marginRight: 3, verticalAlign: -2 }} />
                  {t("eliminar")}
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {error && <p className="anular-error" role="alert">{error}</p>}

      {borrando && (
        <p className="empty-note">
          <span style={{ display: "inline-flex", verticalAlign: -3, marginRight: 6 }}>
            <Loader2 size={13} />
          </span>
          {t("tarjetas.avisando")}
        </p>
      )}
    </div>
  );
}
