-- «Dejar entrar a quien me ayuda»: esa persona, con su Google, ve mis TAREAS y apunta nuevas. No las cambia ni las
-- borra, y no ve ninguna otra tabla. Antes, la tabla de tareas (procesos/tareas.sql). Se puede lanzar más de una vez.
-- Quién puede entrar lo escribe solo mi ordenador, con la clave secreta (botón «Quién puede entrar»).

create table if not exists public.ayudantes (
  correo text primary key check (correo = lower(correo)),
  usuario uuid,
  nombre text not null default '',
  desde timestamptz not null default now()
);
alter table public.ayudantes enable row level security;   -- sin políticas: ninguna sesión la lee ni la toca
revoke all on public.ayudantes from anon, authenticated;

create or replace function public.es_ayudante() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.ayudantes where correo = lower(coalesce(auth.jwt() ->> 'email', ''))) $$;
revoke all on function public.es_ayudante() from public;
grant execute on function public.es_ayudante() to anon, authenticated;

alter table public.tareas enable row level security;
grant select, insert on public.tareas to authenticated;

drop policy if exists "ayuda ve" on public.tareas;
create policy "ayuda ve" on public.tareas for select to authenticated using (public.es_ayudante() and not archivada);
drop policy if exists "ayuda apunta" on public.tareas;
create policy "ayuda apunta" on public.tareas for insert to authenticated
  with check (public.es_ayudante() and not hecha and not archivada and hecha_en is null and delegada_a is null);
-- Aunque otra política fuera generosa, quien ayuda no cambia ni borra.
drop policy if exists "ayuda no cambia" on public.tareas;
create policy "ayuda no cambia" on public.tareas as restrictive for update to authenticated using (not public.es_ayudante());
drop policy if exists "ayuda no borra" on public.tareas;
create policy "ayuda no borra" on public.tareas as restrictive for delete to authenticated using (not public.es_ayudante());

-- Y nada más: en el resto de tablas queda fuera. Si hay una tabla o una vista que hoy lee cualquiera, se para aquí.
do $$
declare t record;
begin
  for t in
    select c.relname, c.relkind, c.relrowsecurity, c.reloptions, c.oid from pg_class c
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm') and c.relname not in ('tareas', 'ayudantes')
  loop
    if t.relkind in ('r', 'p') then
      if not t.relrowsecurity then
        raise exception 'La tabla «%» no tiene RLS: ahora la lee cualquiera con la clave pública. Actívala y vuelve a lanzar esto.', t.relname;
      end if;
      execute format('drop policy if exists "ayuda fuera" on public.%I', t.relname);
      execute format('create policy "ayuda fuera" on public.%I as restrictive for all to authenticated using (not public.es_ayudante()) with check (not public.es_ayudante())', t.relname);
    elsif has_table_privilege('authenticated', t.oid, 'select') and not coalesce(t.reloptions::text ~ 'security_invoker=(true|on)', false) then
      raise exception 'La vista «%» se salta los permisos: ponle security_invoker o quítale el acceso a authenticated, y vuelve a lanzar esto.', t.relname;
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
