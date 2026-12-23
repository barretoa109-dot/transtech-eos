import type { Metadata, Viewport } from "next";
import Image from "next/image";
import Link from "next/link";

import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";
import Testimonios from "@/components/ventas/Testimonios";
import FormularioContacto from "@/components/web/FormularioContacto";
import InicioDeEjemplo from "@/components/web/InicioDeEjemplo";
import { metadatosDePagina } from "@/lib/seo/metadatos";

import "./web.css";

export const metadata: Metadata = metadatosDePagina({
  titulo: "EOS · Sabé cuánta plata tenés libre",
  descripcion:
    "EOS resta lo que ya tiene destino y te deja un solo número: tu Saldo Libre Real. Para vos y para tu negocio, en guaraníes. Hecho en Paraguay por TransTech.",
  ruta: "/",
});

export const viewport: Viewport = { themeColor: "#f9f9f7", colorScheme: "light" };

type Punto = { titulo: string; texto: string };

/*
 * Lo que está en "hoy" se puede usar entrando a EOS ahora mismo. Lo que no
 * existe todavía va en "proximamente", sin botones que simulen que funciona.
 * Al salir una función nueva, se la pasa de una lista a la otra.
 */
const HOY: { para: string; puntos: Punto[] }[] = [
  {
    para: "Para vos",
    puntos: [
      { titulo: "Saldo Libre Real", texto: "Lo que tenés menos lo que vence antes de cobrar." },
      { titulo: "Anotar en un toque", texto: "Escribís, dictás, sacás una foto o subís el extracto." },
      { titulo: "Vencimientos en orden", texto: "Cada pago con su fecha y su monto." },
      { titulo: "¿Puedo comprarlo?", texto: "Ponés un precio y ves cómo quedás si lo comprás." },
    ],
  },
  {
    para: "Para tu negocio",
    puntos: [
      { titulo: "Ventas y cobros", texto: "Lo que vendiste y quién te debe, del atraso más viejo al más nuevo." },
      { titulo: "Compras y stock", texto: "Anotás una compra y se actualizan el stock y los costos." },
      { titulo: "Clientes", texto: "La ficha de cada uno y a quién te conviene escribirle hoy." },
      {
        titulo: "Comprobantes internos",
        texto: "Con su numeración. La factura electrónica oficial necesita la habilitación y el certificado del contribuyente.",
      },
    ],
  },
];

const PROXIMAMENTE: Punto[] = [
  { titulo: "EOS Pay", texto: "Pagar lo que vence, desde EOS." },
  { titulo: "Escudo Anti-Comisiones", texto: "Un aviso cuando te cobren algo que se puede reclamar." },
  { titulo: "Sin Burocracia", texto: "Tus documentos y tus reclamos, cada uno con su comprobante." },
];

function Lista({ puntos }: { puntos: Punto[] }) {
  return (
    <dl className="ew-lista">
      {puntos.map((p) => (
        <div key={p.titulo}>
          <dt>{p.titulo}</dt>
          <dd>{p.texto}</dd>
        </div>
      ))}
    </dl>
  );
}

export default function Portada() {
  return (
    <div className="eos-web" id="arriba">
      <header className="ew-barra">
        <div className="ew-ancho">
          <a className="ew-marca" href="#arriba">
            <Image src="/transtech-logo.png" alt="" width={28} height={28} />
            EOS
          </a>
          <nav aria-label="Principal">
            <a className="ew-solo-ancho" href="#hoy">
              Disponible hoy
            </a>
            <a className="ew-solo-ancho" href="#proximamente">
              Próximamente
            </a>
            <SoloEnWeb>
              <Link href="/planes">Planes</Link>
            </SoloEnWeb>
            <Link className="ew-entrar" href="/login">
              Entrar
            </Link>
          </nav>
        </div>
      </header>

      <main>
        <section className="ew-ancho ew-portada">
          <div>
            <h1>Sabé cuánta plata tenés libre.</h1>
            <p>
              EOS resta lo que ya tiene destino y te deja un solo número. Para vos y para tu negocio, en guaraníes.
            </p>
            <div className="ew-acciones">
              <Link className="ew-boton" href="/login">
                Usar EOS gratis
              </Link>
              <a className="ew-boton suave" href="#hoy">
                Ver qué hace
              </a>
            </div>
            <small>Tu primer mes es gratis y no pedimos tarjeta.</small>
          </div>
          <InicioDeEjemplo />
        </section>

        <section className="ew-ancho ew-bloque" id="hoy">
          <header>
            <h2>Disponible hoy</h2>
            <p>Creás tu cuenta y ya lo usás.</p>
          </header>
          <div>
            {HOY.map(({ para, puntos }) => (
              <section key={para}>
                <h3>{para}</h3>
                <Lista puntos={puntos} />
              </section>
            ))}
            <div className="ew-acciones">
              <Link className="ew-boton" href="/login">
                Usar EOS gratis
              </Link>
              <SoloEnWeb>
                <Link className="ew-boton suave" href="/planes">
                  Ver planes
                </Link>
              </SoloEnWeb>
            </div>
          </div>
        </section>

        <section className="ew-pronto" id="proximamente">
          <div className="ew-ancho ew-bloque">
            <header>
              <h2>Próximamente</h2>
              <p>Es lo que sigue. Todavía no se puede usar.</p>
            </header>
            <div>
              <Lista puntos={PROXIMAMENTE} />
            </div>
          </div>
        </section>

        <div className="ew-ancho">
          <Testimonios />
        </div>

        <section className="ew-ancho ew-bloque" id="contacto">
          <header>
            <h2>Hecho en Paraguay por TransTech</h2>
            <p>
              Somos una empresa de Asunción. También hacemos automatización e inteligencia artificial a medida para
              negocios. Contanos qué querés mejorar.
            </p>
          </header>
          <FormularioContacto />
        </section>
      </main>

      <footer className="ew-pie">
        <div className="ew-ancho">
          <p>EOS no guarda ni mueve tu plata.</p>
          <nav aria-label="Legal">
            <Link href="/terminos">Términos</Link>
            <Link href="/privacidad">Privacidad</Link>
            <a href="#contacto">Contacto</a>
          </nav>
          <p>© 2026 TRANSTECH E.A.S. · RUC 80174259-5 · Asunción, Paraguay</p>
        </div>
      </footer>
    </div>
  );
}
