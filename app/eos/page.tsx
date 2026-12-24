import { permanentRedirect } from "next/navigation";

/** La presentación de EOS es la portada. Esta dirección sigue sirviendo a los enlaces viejos. */
export default function PaginaEOS() {
  permanentRedirect("/");
}
