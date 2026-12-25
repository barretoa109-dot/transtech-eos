"use client";

import { Suspense, type ReactNode } from "react";
import { useTranslations } from "use-intl";

import type { Archivo } from "@/lib/regional/idiomas";

import { TextosDe } from "./ProveedorRegional";

/** `TextosDe` con el mismo "Cargando…" de las secciones mientras se baja el archivo. */
export default function TextosDeSeccion({ archivo, children }: { archivo: Archivo; children: ReactNode }) {
  const t = useTranslations("common");
  return (
    <Suspense
      fallback={
        <div className="neg-loading" role="status">
          <span /> {t("estados.cargando")}
        </div>
      }
    >
      <TextosDe archivo={archivo}>{children}</TextosDe>
    </Suspense>
  );
}
