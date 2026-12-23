-- La tabla de la pestaña «Tareas», si las quieres en tu Supabase en vez de en este ordenador.
-- Se puede lanzar más de una vez. Con RLS activado y sin políticas: solo entra la clave secreta, desde tu ordenador.
create table if not exists public.tareas (
  id uuid primary key default gen_random_uuid(),
  titulo text not null,
  fecha date,
  hecha boolean not null default false,
  hecha_en timestamptz,
  archivada boolean not null default false,
  orden int,
  delegada_a text,
  notas text,
  creada timestamptz not null default now()
);
create index if not exists tareas_por_fecha on public.tareas (fecha) where not hecha and not archivada;
alter table public.tareas enable row level security;
notify pgrst, 'reload schema';
