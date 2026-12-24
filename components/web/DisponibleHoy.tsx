import { Barras, Ficha, Filas } from "./Ficha";
import TodoLoQueIncluye from "./TodoLoQueIncluye";

/*
 * Todo lo de acá se puede usar entrando a EOS ahora mismo. Lo que no existe
 * todavía va en `Automatizacion` o en `EosPay`, dicho como futuro. Los nombres
 * y los montos de las fichas son inventados, y la sección lo dice.
 */
export default function DisponibleHoy() {
  return (
    <section className="ew-hoy" id="hoy">
      <div className="ew-ancho">
        <header data-revelar>
          <h2>Disponible hoy</h2>
          <p>
            Tu plata y la de tu negocio, cada una en su lugar. Pasás de una a la otra con un toque. Los montos de abajo
            son de ejemplo.
          </p>
        </header>

        <h3 id="para-vos">Para vos</h3>
        <ul className="ew-fichas">
          <Ficha titulo="Vencimientos en orden" texto="Cada pago con su fecha y su monto. EOS te avisa tres veces antes de que se te pase.">
            <Filas
              filas={[
                { que: "En 7 días vence: Internet", detalle: "Una semana antes" },
                { que: "En 3 días vence: Internet", detalle: "72 horas antes" },
                { que: "Hoy vence: Internet", detalle: "El mismo día" },
              ]}
            />
          </Ficha>
          <Ficha titulo="Tus próximos 45 días" texto="Ves cuánta plata vas a tener cada día, y si en algún momento quedás por debajo de tu reserva.">
            <Curva />
          </Ficha>
          <Ficha titulo="En qué se fue" texto="EOS clasifica cada gasto. Si lo corregís una vez, lo recuerda.">
            <Barras
              filas={[
                { que: "Mercado", cuanto: "1.240.000", parte: 1 },
                { que: "Comida fuera", cuanto: "610.000", parte: 0.49 },
                { que: "Transporte", cuanto: "480.000", parte: 0.39 },
                { que: "Suscripciones", cuanto: "155.000", parte: 0.125 },
              ]}
            />
          </Ficha>
          <Ficha titulo="Qué deuda pagar primero" texto="Te propone un orden y te dice por qué, para que decidas vos.">
            <Filas
              numeradas
              filas={[
                { que: "Tarjeta", detalle: "Ya está atrasada", cuanto: "450.000" },
                { que: "Impuestos", detalle: "Suma multa e intereses", cuanto: "320.000" },
                { que: "Préstamo familiar", detalle: "Se puede conversar", cuanto: "700.000" },
              ]}
            />
          </Ficha>
          <Ficha titulo="Metas y fondo de emergencia" texto="Ponés cuánto necesitás y para cuándo, y EOS te dice cuánto guardar por mes.">
            <div className="ew-meta">
              <span>Moto</span>
              <b>₲ 6.000.000</b>
              <small>de ₲ 15.000.000</small>
              <i>
                <i style={{ width: "40%" }} />
              </i>
              <small>Con ₲ 750.000 por mes llegás en 12 meses</small>
            </div>
          </Ficha>
          <Ficha titulo="Escudo Anti‑Comisiones" texto="Revisa tus cobros y te muestra los que conviene mirar. Vos decidís si están bien.">
            <Filas
              filas={[
                { que: "Puede ser un cobro doble", detalle: "Farmacia", cuanto: "89.000" },
                { que: "Cargo nuevo del banco", detalle: "Apareció por primera vez", cuanto: "35.000" },
                { que: "Cobro mensual", detalle: "No está en tus pagos fijos", cuanto: "49.000" },
              ]}
            />
          </Ficha>
        </ul>

        <h3 id="para-tu-negocio">Para tu negocio</h3>
        <ul className="ew-fichas">
          <Ficha titulo="Quién te debe" texto="Del atraso más viejo al más nuevo, con el mensaje de cobro ya escrito para mandar por tu WhatsApp.">
            <Filas filas={[{ que: "Carlos", detalle: "Hace 34 días", cuanto: "620.000" }]} />
            <p className="ew-mensaje">
              Hola Carlos, te escribo para recordarte que tenés pendiente ₲ 620.000. ¿Cuándo podés abonarlo? Gracias.
            </p>
          </Ficha>
          <Ficha titulo="Stock que avisa" texto="Cada venta y cada compra mueven el stock. EOS te dice qué se está por acabar al ritmo que vendés.">
            <Filas
              filas={[
                { que: "Yerba 500 g", detalle: "Alcanza para 5 días", cuanto: "21" },
                { que: "Arroz 1 kg", detalle: "Alcanza para 11 días", cuanto: "46" },
                { que: "Gaseosa 2 L", detalle: "Alcanza para 13 días", cuanto: "14" },
              ]}
            />
          </Ficha>
          <Ficha titulo="Cuánto te deja cada producto" texto="Lo que ganás después del costo, y cuáles dejan mucho menos que el resto.">
            <Barras
              filas={[
                { que: "Yerba 500 g", cuanto: "38%", parte: 1 },
                { que: "Gaseosa 2 L", cuanto: "31%", parte: 0.82 },
                { que: "Fideos 400 g", cuanto: "29%", parte: 0.76 },
                { que: "Arroz 1 kg", cuanto: "6%", parte: 0.16, mal: true },
              ]}
            />
          </Ficha>
          <Ficha titulo="Tu caja a 90 días" texto="Suma lo que ya está pactado: cobros, pagos y gastos fijos. No adivina ventas.">
            <div className="ew-columnas">
              {[
                ["Hoy", "9,6 M", 0.8],
                ["30 días", "8,2 M", 0.68],
                ["60 días", "12 M", 1],
                ["90 días", "10,4 M", 0.87],
              ].map(([cuando, cuanto, alto]) => (
                <span key={cuando}>
                  <b>{cuanto}</b>
                  <i style={{ height: `${Number(alto) * 88}px` }} />
                  {cuando}
                </span>
              ))}
            </div>
          </Ficha>
          <Ficha titulo="Clientes y oportunidades" texto="La ficha de cada uno, las ventas que faltan cerrar y a quién te conviene escribirle hoy.">
            <Barras
              filas={[
                { que: "Nueva", cuanto: "8", parte: 1 },
                { que: "Contactado", cuanto: "5", parte: 0.625 },
                { que: "Propuesta", cuanto: "3", parte: 0.375 },
                { que: "Negociación", cuanto: "2", parte: 0.25 },
              ]}
            />
          </Ficha>
          <Ficha titulo="Tu equipo, cada uno en lo suyo" texto="Invitás a tu gente y elegís qué puede hacer cada persona. Tu contador mira sin cambiar nada.">
            <Filas
              filas={[
                { que: "Ventas", detalle: "Carga ventas y clientes" },
                { que: "Depósito", detalle: "Maneja el stock" },
                { que: "Contabilidad", detalle: "Ve los números, no los cambia" },
              ]}
            />
          </Ficha>
        </ul>

        <TodoLoQueIncluye />
      </div>
    </section>
  );
}

/** El saldo que va quedando: baja con cada pago y sube al cobrar. La raya es la reserva. */
function Curva() {
  return (
    <div className="ew-curva">
      <svg viewBox="0 0 300 130" preserveAspectRatio="none">
        <line x1="0" y1="104" x2="300" y2="104" />
        <path d="M0 42H34V54H60V72H84V94H112V22H150V38H182V52H214V80H240V18H300" />
      </svg>
      <i />
      <span>Hoy</span>
      <span>Tu reserva</span>
      <span>45 días</span>
    </div>
  );
}
