import Link from "next/link";

const PUNTOS = [
  { que: "Tu plata no se mueve", texto: "EOS lee, calcula y te avisa. No guarda tu plata ni hace pagos por vos." },
  { que: "Lo delicado espera tu sí", texto: "Si una acción necesita tu permiso, EOS la deja preparada y no la hace hasta que la apruebes." },
  { que: "Cada cuenta ve solo lo suyo", texto: "Se controla en la base de datos misma, no solo en la pantalla." },
  { que: "Una copia cada noche", texto: "Cifrada, y probamos que se pueda restaurar. Se borra a los 14 días." },
  { que: "Tus datos no se venden", texto: "Ni van a anunciantes, ni se usan para entrenar inteligencia artificial." },
  { que: "Te los llevás o los borrás", texto: "Desde tu perfil, sin pedir permiso ni esperar una respuesta." },
];

const PEDIDO = `curl https://www.transtech.com.py/api/v1/publico/ventas \\
  -H "Authorization: Bearer eos_…"`;

const RESPUESTA = `{
  "horizonte": { "desde": "2026-11-01", "hasta": "2026-11-30" },
  "ventas": [
    {
      "fecha": "2026-11-28",
      "moneda": "PYG",
      "total": 54000,
      "contacto": { "nombre": "María" }
    }
  ]
}`;

/** Cómo se cuidan los datos, y cómo los lee otro sistema del negocio. */
export default function Cuidado() {
  return (
    <section className="ew-ancho ew-cuidado" id="tus-datos">
      <header data-revelar>
        <h2>Tus números son tuyos</h2>
        <p>
          Está todo en la <Link href="/privacidad">política de privacidad</Link>. Esto es lo principal.
        </p>
      </header>
      <dl>
        {PUNTOS.map((p) => (
          <div key={p.que} data-revelar>
            <dt>{p.que}</dt>
            <dd>{p.texto}</dd>
          </div>
        ))}
      </dl>
      <div className="ew-api">
        <div data-revelar>
          <h3>¿Tu negocio ya usa otro sistema?</h3>
          <p>
            Creás una clave desde Mi negocio y tu sistema lee tus ventas, tu caja y quién te debe. Solo lee: con esa clave
            no se puede cambiar nada, y la anulás cuando quieras.
          </p>
        </div>
        <pre tabIndex={0} aria-label="Ejemplo de pedido y respuesta" data-revelar>
          <code>{PEDIDO}</code>
          <code>{RESPUESTA}</code>
        </pre>
      </div>
    </section>
  );
}
