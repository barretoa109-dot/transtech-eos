import { ENLACE_APP_STORE } from "./app-store.ts";
import { SITIO } from "./metadatos.ts";

/**
 * Lo que Google lee para saber qué es EOS y de quién es (schema.org).
 *
 * "EOS" solo es también una cámara, una marca de cosmética y otra empresa
 * paraguaya. Esto ata el nombre a TransTech, al sitio y a la app. Va una sola
 * vez, en la portada, que es donde Google busca el nombre del sitio.
 *
 * Sin calificación ni reseñas: Google exige que se vean en la misma página, y
 * la portada no las muestra.
 */
export function datosEstructurados(descripcion: string) {
  const empresa = `${SITIO}/#empresa`;
  return {
    "@context": "https://schema.org",
    "@graph": [
      {
        "@type": "Organization",
        "@id": empresa,
        name: "TransTech",
        legalName: "TRANSTECH E.A.S.",
        url: `${SITIO}/`,
        logo: `${SITIO}/icon-512.png`,
        email: "soporte@transtech.com.py",
        address: { "@type": "PostalAddress", addressLocality: "Asunción", addressCountry: "PY" },
      },
      {
        "@type": "WebSite",
        "@id": `${SITIO}/#sitio`,
        name: "TransTech EOS",
        alternateName: ["EOS", "EOS Paraguay", "EOS by TransTech"],
        url: `${SITIO}/`,
        inLanguage: "es-PY",
        publisher: { "@id": empresa },
      },
      {
        "@type": "MobileApplication",
        "@id": `${SITIO}/#app`,
        name: "EOS",
        alternateName: "TransTech EOS",
        description: descripcion,
        url: `${SITIO}/`,
        applicationCategory: "FinanceApplication",
        operatingSystem: "iOS",
        installUrl: ENLACE_APP_STORE,
        sameAs: [ENLACE_APP_STORE],
        inLanguage: "es",
        offers: { "@type": "Offer", price: "0", priceCurrency: "PYG" },
        publisher: { "@id": empresa },
      },
    ],
  };
}

/** Listo para un `<script>`: sin `<`, para que ningún texto pueda cerrarlo. */
export function comoScript(datos: object): string {
  return JSON.stringify(datos).replace(/</g, "\\u003c");
}
