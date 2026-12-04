-- v272: el aviso de fin de la prueba de un mes (v264), por correo.
--
-- La prueba de Full vence sola a los 30 días y la cuenta pasa al plan Gratis.
-- Hasta hoy nadie se enteraba: ni antes de que termine, ni el día que termina.
-- Dos correos (lib/email/fin-de-prueba.ts):
--   faltan3  la prueba termina en 1 a 3 días: qué pasa y dónde elegir plan.
--   termino  terminó (hoy o hace pocos días): sigue en Gratis, y cómo volver.
--
-- El enlace lleva a /planes en la web, donde se paga con Polar. Va por correo,
-- FUERA de la app: dentro de la app de iPhone no se menciona otra forma de
-- pago (App Review 3.1.1 y 3.1.3).
--
-- Igual que v216: la fila se inserta ANTES de mandar (reclamo) y la clave
-- primaria impide que dos corridas manden el mismo correo dos veces. Si el
-- envío falla, se borra y el cron de mañana lo reintenta dentro de la ventana.
--
-- Solo el service role toca esta tabla.
--
-- ROLLBACK: drop table if exists public.eos_correos_fin_de_prueba_v272;

create table if not exists public.eos_correos_fin_de_prueba_v272 (
  usuario_id uuid not null references public.usuarios (id) on delete cascade,
  paso text not null check (paso in ('faltan3', 'termino')),
  enviado_en timestamptz not null default now(),
  primary key (usuario_id, paso)
);

alter table public.eos_correos_fin_de_prueba_v272 enable row level security;

revoke all on table public.eos_correos_fin_de_prueba_v272 from public, anon, authenticated;
grant select, insert, delete on table public.eos_correos_fin_de_prueba_v272 to service_role;

comment on table public.eos_correos_fin_de_prueba_v272 is
  'Qué aviso de fin de la prueba de un mes (v264) recibió cada cuenta (faltan3, termino). Lo escribe lib/email/fin-de-prueba.ts. Solo service_role.';
