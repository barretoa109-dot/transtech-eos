import assert from "node:assert/strict";
import { describe, test } from "node:test";

import { baseDePrueba, migracion } from "./base-de-prueba.ts";

/** v278: "Activación real" = % de cuentas que vuelven 3 días distintos en su primera semana. */

const A = "11111111-1111-4111-8111-111111111111"; // 3 días distintos: activa
const B = "22222222-2222-4222-8222-222222222222"; // 2 días: no activa
const C = "33333333-3333-4333-8333-333333333333"; // 5 mensajes el mismo día: no activa
const D = "44444444-4444-4444-8444-444444444444"; // 3 días, pero uno fuera de la semana
const E = "55555555-5555-4555-8555-555555555555"; // semana sin cerrar
const QA = "66666666-6666-4666-8666-666666666666"; // cuenta de prueba: no cuenta

async function base() {
  const db = await baseDePrueba();
  await db.exec(`
    alter table auth.users add column created_at timestamptz default now();
    create table public.usuarios (id uuid primary key, created_at timestamptz);
    create table public.mensajes (usuario_id uuid, rol text, created_at timestamptz);
    create view public.eos_cuentas_v172 as
      select id as usuario_id, case when email like 'qa-%' then 'qa' else 'real' end as tipo from auth.users;
  `);
  const alta = (id: string, email: string, dia: string) =>
    `insert into auth.users (id, email, created_at) values ('${id}', '${email}', '${dia}');
     insert into public.usuarios values ('${id}', '${dia}');`;
  const msg = (id: string, cuando: string, rol = "usuario") =>
    `insert into public.mensajes values ('${id}', '${rol}', '${cuando}');`;
  await db.exec(`
    ${alta(A, "a@x.com", "2026-11-01T12:00:00Z")}
    ${msg(A, "2026-11-01T13:00:00Z")} ${msg(A, "2026-11-03T13:00:00Z")} ${msg(A, "2026-11-06T13:00:00Z")}
    ${alta(B, "b@x.com", "2026-11-01T12:00:00Z")}
    ${msg(B, "2026-11-01T13:00:00Z")} ${msg(B, "2026-11-02T13:00:00Z")} ${msg(B, "2026-11-04T13:00:00Z", "asistente")}
    ${alta(C, "c@x.com", "2026-11-01T12:00:00Z")}
    ${[1, 2, 3, 4, 5].map((h) => msg(C, `2026-11-01T1${h}:00:00Z`)).join("")}
    ${alta(D, "d@x.com", "2026-11-01T12:00:00Z")}
    ${msg(D, "2026-11-01T13:00:00Z")} ${msg(D, "2026-11-02T13:00:00Z")} ${msg(D, "2026-11-09T13:00:00Z")}
    ${alta(E, "e@x.com", "2999-01-01T12:00:00Z")}
    ${alta(QA, "qa-1@x.com", "2026-11-01T12:00:00Z")}
    ${msg(QA, "2026-11-01T13:00:00Z")} ${msg(QA, "2026-11-02T13:00:00Z")} ${msg(QA, "2026-11-03T13:00:00Z")}
  `);
  await db.exec(migracion("20261201100000"));
  return db;
}

describe("v278: activación real", () => {
  test("cuenta días distintos dentro de los 7 días del registro, solo mensajes de la persona", async () => {
    const db = await base();
    const { rows } = await db.query<{ usuario_id: string; dias: string; activa: boolean }>(
      `select usuario_id, dias_activos_semana1::text as dias, activacion_real as activa
       from public.eos_activacion_real_v278 order by usuario_id`,
    );
    const por = Object.fromEntries(rows.map((r) => [r.usuario_id, r]));
    assert.equal(por[A].dias, "3");
    assert.equal(por[A].activa, true);
    assert.equal(por[B].dias, "2"); // el mensaje del asistente no suma
    assert.equal(por[B].activa, false);
    assert.equal(por[C].dias, "1"); // muchos mensajes, un solo día
    assert.equal(por[D].dias, "2"); // el del día 8 queda fuera
    assert.equal(por[QA], undefined); // las cuentas de prueba no cuentan
  });

  test("el porcentaje solo mira cuentas cuya semana ya cerró", async () => {
    const db = await base();
    const { rows } = await db.query<{ cerradas: string; activaron: string; pct: string }>(
      `select sum(cuentas_semana_cerrada)::text as cerradas, sum(activaron)::text as activaron,
              round(100.0 * sum(activaron) / sum(cuentas_semana_cerrada), 1)::text as pct
       from public.eos_activacion_real_semanal_v278 where semana_de_registro < '2900-01-01'`,
    );
    assert.equal(rows[0].cerradas, "4"); // A, B, C, D
    assert.equal(rows[0].activaron, "1"); // solo A
    assert.equal(rows[0].pct, "25.0");

    // La semana de E todavía no cerró: "no se sabe", no 0%.
    const futura = await db.query<{ pct: string | null }>(
      `select pct_activacion_real::text as pct from public.eos_activacion_real_semanal_v278 where semana_de_registro > '2900-01-01'`,
    );
    assert.equal(futura.rows[0].pct, null);
  });

  test("solo service_role puede leerla", async () => {
    const db = await base();
    await db.exec("set session authorization anon");
    await assert.rejects(db.query("select * from public.eos_activacion_real_v278"));
    await db.exec("set session authorization postgres");
  });
});
