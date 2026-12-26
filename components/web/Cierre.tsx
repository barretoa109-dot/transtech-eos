import Link from "next/link";

import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";
import { ENLACE_APP_STORE } from "@/lib/seo/app-store";

import FormularioContacto from "./FormularioContacto";

export function Cierre() {
  return (
    <section className="ew-ancho ew-cierre">
      <h2 data-revelar>Empezá por un número: cuánto tenés libre hoy.</h2>
      <div className="ew-acciones" data-revelar>
        <Link className="ew-boton" href="/login">
          Usar EOS gratis
        </Link>
      </div>
      <details id="contacto">
        <summary>¿Necesitás algo a medida para tu empresa?</summary>
        <p>
          Somos TransTech, de Asunción. También hacemos automatización e inteligencia artificial para negocios. Contanos
          qué querés mejorar.
        </p>
        <FormularioContacto />
      </details>
    </section>
  );
}

export function Pie() {
  return (
    <footer className="ew-pie">
      <div className="ew-ancho">
        <p>EOS no guarda ni mueve tu plata.</p>
        <nav aria-label="Legal">
          <SoloEnWeb>
            <a href={ENLACE_APP_STORE}>App Store</a>
          </SoloEnWeb>
          <Link href="/trabaja-con-nosotros">Trabaja con nosotros</Link>
          <Link href="/terminos">Términos</Link>
          <Link href="/privacidad">Privacidad</Link>
          <a href="mailto:soporte@transtech.com.py">Contacto</a>
        </nav>
        <p>© 2026 TRANSTECH E.A.S. · RUC 80174259-5 · Asunción, Paraguay</p>
      </div>
    </footer>
  );
}
