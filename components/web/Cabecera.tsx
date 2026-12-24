import Image from "next/image";
import Link from "next/link";

import SoloEnWeb from "@/components/app-nativa/SoloEnWeb";

export default function Cabecera() {
  return (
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
            <a href="#planes">Planes</a>
          </SoloEnWeb>
          <Link className="ew-entrar" href="/login">
            Entrar
          </Link>
        </nav>
      </div>
    </header>
  );
}
