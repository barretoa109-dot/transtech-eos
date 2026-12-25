"use client";

import { useTranslations } from "use-intl";

/** Mientras se abre cualquiera de las pantallas de pago. */
export default function Preparando() {
  const t = useTranslations("common.estados");
  return (
    <main
      style={{
        minHeight: "100vh",
        display: "grid",
        placeItems: "center",
        padding: "24px",
        background: "linear-gradient(180deg, #ffffff 0%, #f5f9ff 52%, #edf4ff 100%)",
        color: "#071226",
        fontFamily: "Inter, Arial, Helvetica, sans-serif",
      }}
    >
      <strong>{t("cargando")}</strong>
    </main>
  );
}
