"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import Link from "next/link";
import { Check } from "lucide-react";
import { useLocale, useTranslations } from "use-intl";

import "../chat/eosApp.css";

import {
  administrarSuscripcion,
  comprar,
  registroDeCompra,
  opcionesDeCompra,
  restaurarCompras,
  usePuedeComprarEnLaTienda,
  type OpcionDeCompra,
} from "@/lib/app-nativa/compras";
import { useEsAppNativa } from "@/lib/app-nativa/cliente";
import { diaConAnio, diaDelMomento } from "@/lib/eos/fecha-corta";
import { esCodigoPlan, PLANES } from "@/lib/modulos/planes";
import { planDelProducto, productoDelPlan, type Periodicidad } from "@/lib/suscripciones/productos";

import TextosDeSeccion from "../components/regional/TextosDeSeccion";

/**
 * La suscripción dentro de la app de iPhone (compra de Apple, vía RevenueCat).
 *
 * Lo que Apple pide en esta pantalla, y está:
 *   · el precio y la duración de cada opción, como los da la App Store;
 *   · que se renueva sola y cómo cancelarla;
 *   · «Restaurar compras»;
 *   · enlaces a Términos y a Privacidad;
 *   · ningún enlace ni botón a pagar por fuera de la app (3.1.1 y 3.1.3).
 *
 * Los planes son los de `lib/modulos/planes.ts`, sin cambios: nombre, para
 * quién y qué incluye. El precio NO sale de ahí (ese es el de la web, en
 * guaraníes): sale de la App Store, en la moneda de cada cliente.
 *
 * El acceso no lo da esta pantalla: después de pagar espera a que la base lo
 * confirme (el webhook de RevenueCat), y recién ahí dice "listo".
 */

type Estado = {
  tienda: {
    plan: string;
    interval: string;
    status: string;
    current_period_ends_at: string | null;
    cancel_at_period_end: boolean;
  } | null;
  tiendaVigente: boolean;
  pagoFueraDeLaTienda: boolean;
};

export default function SuscripcionPage() {
  return (
    <TextosDeSeccion archivo="cuenta">
      <TextosDeSeccion archivo="planes">
        <Suscripcion />
      </TextosDeSeccion>
    </TextosDeSeccion>
  );
}

function Suscripcion() {
  const t = useTranslations("cuenta.suscripcion");
  const tm = useTranslations("cuenta.modulos");
  const tp = useTranslations("planes");
  const tc = useTranslations("common");
  const idioma = useLocale();
  const fecha = (iso: string | null | undefined) => (iso ? diaConAnio(diaDelMomento(iso), idioma) : "");
  const enApp = useEsAppNativa();
  const disponible = usePuedeComprarEnLaTienda();
  const [estado, setEstado] = useState<Estado | null>(null);
  const [opciones, setOpciones] = useState<OpcionDeCompra[] | null>(null);
  const [periodicidad, setPeriodicidad] = useState<Periodicidad>("mensual");
  const [ocupado, setOcupado] = useState<string | null>(null);
  const [aviso, setAviso] = useState<string | null>(null);
  const [detalle, setDetalle] = useState<string | null>(null);
  const [sinSesion, setSinSesion] = useState(false);
  const [sinEstado, setSinEstado] = useState(false);
  const esperando = useRef(false);

  const leerEstado = useCallback(async (): Promise<Estado | null> => {
    try {
      const r = await fetch("/api/suscripciones/estado", { cache: "no-store" });
      if (r.status === 401) setSinSesion(true);
      if (!r.ok) return null;
      const e = (await r.json()) as Estado;
      setEstado(e);
      return e;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    if (!disponible) return;
    Promise.resolve()
      .then(leerEstado)
      .then((e) => setSinEstado(e === null));
    opcionesDeCompra()
      .then(setOpciones)
      .catch((error) => {
        console.warn("[compras] no se pudieron leer los planes:", error);
        setOpciones([]);
      });
  }, [disponible, leerEstado]);

  /** Después de pagar: consulta la base hasta que el webhook la actualice (hasta ~1 minuto). */
  const esperarConfirmacion = useCallback(async () => {
    if (esperando.current) return;
    esperando.current = true;
    setAviso(t("recibido"));
    try {
      for (let i = 0; i < 20; i++) {
        const e = await leerEstado();
        if (e?.tiendaVigente) {
          setAviso(t("listo"));
          return;
        }
        await new Promise((r) => setTimeout(r, 3000));
      }
      setAviso(
        t("demora"),
      );
    } finally {
      esperando.current = false;
    }
  }, [leerEstado, t]);

  const porProducto = useMemo(() => new Map((opciones ?? []).map((o) => [o.productId, o])), [opciones]);

  async function alComprar(opcion: OpcionDeCompra) {
    setOcupado(opcion.productId);
    setAviso(null);
    setDetalle(null);
    // La compra no se corta (la persona puede estar en la hoja de Apple), pero
    // si la hoja no aparece, la pantalla no se queda muda en «Abriendo…».
    const reloj = setTimeout(() => {
      setAviso(
        t("sin_respuesta"),
      );
      setDetalle(registroDeCompra());
    }, 25_000);
    const r = await comprar(opcion);
    clearTimeout(reloj);
    setAviso(null);
    setDetalle(null);
    setOcupado(null);
    if (r.ok) await esperarConfirmacion();
    else if (!r.cancelada) setAviso(t("no_compro"));
  }

  async function alRestaurar() {
    setOcupado("restaurar");
    setAviso(null);
    const r = await restaurarCompras();
    setOcupado(null);
    if (!r.ok) {
      setAviso(t("no_restauro"));
      return;
    }
    await esperarConfirmacion();
  }

  // Fuera de la app de iPhone esta pantalla no vende nada.
  if (!enApp || !disponible) {
    return (
      <Marco>
        <p className="prose">{t("solo_iphone")}</p>
      </Marco>
    );
  }

  if (sinSesion) {
    return (
      <Marco>
        <p className="prose">{t("inicia")}</p>
        <Link className="reco-btn" href="/login?next=/eos/suscripcion" style={{ display: "inline-flex", marginTop: 12 }}>
          {t("iniciar")}
        </Link>
      </Marco>
    );
  }

  // Sin el estado de la base no se vende: podría ofrecerle pagar dos veces.
  if (estado === null && sinEstado) {
    return (
      <Marco>
        <p className="prose">{t("sin_planes")}</p>
      </Marco>
    );
  }

  if (estado === null || opciones === null) {
    return (
      <Marco>
        <p className="prose">{tc("estados.cargando")}</p>
      </Marco>
    );
  }

  // Ya tiene un plan pago por la web: tiene acceso y no se le ofrece pagar otra vez.
  if (estado.pagoFueraDeLaTienda && !estado.tiendaVigente) {
    return (
      <Marco>
        <p className="prose">{t("ya_activo")}</p>
      </Marco>
    );
  }

  const actual = estado.tiendaVigente ? estado.tienda : null;
  const productoActual = actual ? productoDelPlan(actual.plan, actual.interval as Periodicidad) : null;

  return (
    <Marco>
      {actual && (
        <div className="card" style={{ marginBottom: 16 }}>
          <div className="card-title">{tm("tu_suscripcion")}</div>
          <p className="prose" style={{ marginTop: 6 }}>
            {[
              esCodigoPlan(actual.plan) ? tp(`${actual.plan}.nombre`) : actual.plan,
              t("periodo", { periodo: actual.interval }),
              t("estado", { estado: actual.status }),
            ].join(" · ")}
            <br />
            {t(actual.cancel_at_period_end ? "hasta" : "se_renueva", { fecha: fecha(actual.current_period_ends_at) })}
          </p>
          <button className="reco-btn" type="button" onClick={() => void administrarSuscripcion()} style={{ marginTop: 10 }}>
            {tm("administrar")}
          </button>
        </div>
      )}

      <div role="tablist" aria-label={t("cada_cuanto")} style={{ display: "flex", gap: 8, marginBottom: 12 }}>
        {(["mensual", "anual"] as const).map((p) => (
          <button
            key={p}
            type="button"
            role="tab"
            aria-selected={periodicidad === p}
            className="reco-btn"
            style={{ opacity: periodicidad === p ? 1 : 0.55 }}
            onClick={() => setPeriodicidad(p)}
          >
            {t(p)}
          </button>
        ))}
      </div>

      {PLANES.map((plan) => {
        const productId = productoDelPlan(plan.codigo, periodicidad);
        const opcion = porProducto.get(productId);
        // Un plan que la App Store no devolvió (todavía no está cargado en
        // App Store Connect) no se muestra: no se puede vender lo que Apple no ofrece.
        if (!opcion || planDelProducto(productId)?.plan !== plan.codigo) return null;
        const esElActual = productoActual === productId;

        return (
          <div className="card" key={plan.codigo} style={{ marginBottom: 12 }}>
            <div className="card-title">{tp(`${plan.codigo}.nombre`)}</div>
            <div className="card-sub">{tp(`${plan.codigo}.para`)}</div>
            <ul style={{ listStyle: "none", padding: 0, margin: "10px 0" }}>
              {plan.incluye.map((item) => (
                <li key={item} className="prose" style={{ display: "flex", gap: 6, alignItems: "flex-start", fontSize: 14 }}>
                  <Check size={14} style={{ marginTop: 3, flexShrink: 0 }} /> {tp(`incluye.${item}`)}
                </li>
              ))}
            </ul>
            <p className="prose" style={{ fontWeight: 600 }}>
              {t("precio", { precio: opcion.precio, periodo: periodicidad })}
            </p>
            <button
              className="reco-btn"
              type="button"
              disabled={esElActual || ocupado !== null}
              onClick={() => void alComprar(opcion)}
              style={{ marginTop: 8 }}
            >
              {esElActual
                ? t("es_tu_plan")
                : ocupado === productId
                  ? tm("abriendo")
                  : t(actual ? "cambiar_a_este" : "suscribirme")}
            </button>
          </div>
        );
      })}

      {opciones.length === 0 && (
        <p className="prose">{t("sin_planes")}</p>
      )}

      {aviso && (
        <p className="prose onb-aviso-fijo" role="status">
          {aviso}
        </p>
      )}
      {detalle && (
        <details className="prose" style={{ marginTop: 12, fontSize: 12 }}>
          <summary>{t("tecnico")}</summary>
          <pre style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{detalle}</pre>
        </details>
      )}

      <button
        className="reco-btn"
        type="button"
        disabled={ocupado !== null}
        onClick={() => void alRestaurar()}
        style={{ marginTop: 16, opacity: 0.8 }}
      >
        {t(ocupado === "restaurar" ? "restaurando" : "restaurar")}
      </button>

      <p className="prose" style={{ marginTop: 16, fontSize: 12, opacity: 0.8 }}>
        {t("condiciones")}
      </p>
      <p className="prose" style={{ fontSize: 12 }}>
        <Link href="/terminos">{t("terminos")}</Link> · <Link href="/privacidad">{t("privacidad")}</Link>
      </p>
    </Marco>
  );
}

function Marco({ children }: { children: React.ReactNode }) {
  const t = useTranslations("cuenta.suscripcion");
  return (
    <div className="eos-app" data-eos-theme="light">
      <main className="onb-pantalla con-scroll">
        <div className="onb-marca">
          <Image src="/transtech-logo.png" alt="TransTech" width={28} height={28} unoptimized />
          <span>EOS</span>
        </div>
        <div style={{ maxWidth: 460, width: "100%", margin: "0 auto" }}>
          {/* El iPhone no tiene botón de volver: sin esto no había salida de esta pantalla. */}
          <Link className="reco-btn" href="/eos/chat" style={{ display: "inline-flex", padding: "10px 14px" }}>
            {t("volver")}
          </Link>
          <h1 style={{ fontSize: 22, margin: "8px 0 16px" }}>{t("titulo")}</h1>
          {children}
        </div>
      </main>
    </div>
  );
}
