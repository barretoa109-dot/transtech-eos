import Image from "next/image";
import Link from "next/link";

import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";

/** Fuera de la portada, los enlaces vuelven a ella. */
export default function Cabecera({ enPortada = true }: { enPortada?: boolean }) {
  const portada = enPortada ? "" : "/";
  return (
    <header className="ew-barra">
      <div className="ew-ancho">
        <a className="ew-marca" href={enPortada ? "#arriba" : "/"}>
          <Image src="/transtech-logo.png" alt="" width={28} height={28} />
          EOS
        </a>
        <nav aria-label="Principal">
          <a className="ew-solo-ancho" href={`${portada}#hoy`}>
            Disponible hoy
          </a>
          <a className="ew-solo-ancho" href={`${portada}#proximamente`}>
            Próximamente
          </a>
          <SoloEnWeb>
            <a href={`${portada}#planes`}>Planes</a>
          </SoloEnWeb>
          <Link className="ew-entrar" href="/login">
            Entrar
          </Link>
        </nav>
      </div>
    </header>
  );
}
