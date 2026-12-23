import { Camera, House, LayoutGrid, MessageCircle, PencilLine, Plus, ShoppingBag } from "lucide-react";

const PAGOS = [
  { dia: "24", nombre: "Internet", monto: "180.000" },
  { dia: "26", nombre: "Tarjeta", monto: "450.000" },
  { dia: "28", nombre: "Colegio", monto: "530.000" },
];

/** El Inicio de la app dibujado para la portada. Los números son inventados y el pie lo dice. */
export default function InicioDeEjemplo() {
  return (
    <figure className="ew-ejemplo">
      <div className="ew-telefono" aria-hidden="true">
        <span className="ew-tel-suave">Saldo Libre Real</span>
        <span className="ew-tel-numero">
          <small>₲</small>1.445.000
        </span>
        <span className="ew-tel-suave">₲ 180.000 por día hasta cobrar el 31</span>

        <div className="ew-tel-acciones">
          <span>
            <i>
              <PencilLine size={22} />
            </i>
            Anotar
          </span>
          <span>
            <i>
              <Camera size={22} />
            </i>
            Foto o extracto
          </span>
          <span>
            <i>
              <ShoppingBag size={22} />
            </i>
            ¿Puedo comprarlo?
          </span>
        </div>

        <span className="ew-tel-suave">Próximos pagos</span>
        <div className="ew-tel-pagos">
          {PAGOS.map((p) => (
            <span key={p.dia}>
              <b>{p.dia}</b>
              <em>{p.nombre}</em>
              {p.monto}
            </span>
          ))}
        </div>

        <div className="ew-tel-barra">
          <span>
            <b>
              <House size={22} />
              Inicio
            </b>
            <b>
              <MessageCircle size={22} />
              Chat
            </b>
            <b>
              <LayoutGrid size={22} />
              Más
            </b>
          </span>
          <i>
            <Plus size={24} />
          </i>
        </div>
      </div>
      <figcaption>El Inicio de EOS, con números de ejemplo.</figcaption>
    </figure>
  );
}
