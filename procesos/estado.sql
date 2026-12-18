-- Estado de cada caso de «Mis procesos», en la base de Supabase de la persona.
-- Una fila por caso (un expediente, un pedido, un cliente…) de un proceso. Los pasos se guardan por su id (p1, p2…),
-- el mismo id que en procesos.json. Lo escriben la app de trabajo o las skills (con `node procesos/procesos.mjs caso …`)
-- y lo lee la plataforma con `node procesos/procesos.mjs sincronizar`.
-- RLS activado y SIN políticas: solo entra quien tiene la clave secreta, que vive en el ordenador de la persona.

create table if not exists public.procesos_casos (
  id          uuid primary key default gen_random_uuid(),
  proceso     text not null,                         -- id del proceso en procesos.json
  referencia  text not null,                         -- 395, P-2026-014…
  nombre      text,                                  -- cómo se enseña; si falta, prefijo + referencia
  desde       date not null default current_date,
  pasos       jsonb not null default '{}'::jsonb,    -- { "p1": "hecho", "p2": "en-marcha" }; lo que no está, pendiente; "por-revisar", Claude acabó y falta la persona
  vence       jsonb not null default '{}'::jsonb,    -- { "p2": "2026-12-15T13:00:00+01:00" }
  notas       text,
  cerrado     boolean not null default false,        -- terminado o descartado: deja de salir
  actualizado timestamptz not null default now(),
  unique (proceso, referencia)
);

create or replace function public.procesos_casos_tocar() returns trigger language plpgsql as $$
begin new.actualizado = now(); return new; end $$;

drop trigger if exists procesos_casos_tocar on public.procesos_casos;
create trigger procesos_casos_tocar before update on public.procesos_casos
  for each row execute function public.procesos_casos_tocar();

alter table public.procesos_casos enable row level security;

notify pgrst, 'reload schema';
