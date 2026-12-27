-- «Dejar entrar a quien me ayuda»: esa persona, con su Google, ve mis TAREAS y apunta nuevas. No las cambia ni las
-- borra, y no ve ninguna otra tabla. Antes, la tabla de tareas (procesos/tareas.sql). Se puede lanzar más de una vez.
-- Quién puede entrar lo escribe solo mi ordenador, con la clave secreta (botón «Quién puede entrar»).

create table if not exists public.ayudantes (
  correo text primary key check (correo = lower(correo)),
  nombre text not null default '',
  desde timestamptz not null default now(),
  quitado timestamptz,                          -- quitar el acceso solo marca: aquí no se borra ningún usuario
  solo_ayuda boolean not null default false     -- su usuario se creó para esto: fuera de las tareas no entra, ni ya quitado
);
alter table public.ayudantes enable row level security;   -- sin políticas: ninguna sesión la lee ni la toca
revoke all on public.ayudantes from anon, authenticated;

create or replace function public.es_ayudante() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.ayudantes where correo = lower(coalesce(auth.jwt() ->> 'email', '')) and quitado is null) $$;
-- el cercado: quien tiene un usuario creado solo para ayudar. Quien ya tenía el suyo conserva lo que tuviera.
create or replace function public.solo_ayuda() returns boolean language sql stable security definer set search_path = '' as
$$ select exists (select 1 from public.ayudantes where correo = lower(coalesce(auth.jwt() ->> 'email', '')) and solo_ayuda) $$;
revoke all on function public.es_ayudante() from public;
revoke all on function public.solo_ayuda() from public;
grant execute on function public.es_ayudante() to anon, authenticated;
grant execute on function public.solo_ayuda() to anon, authenticated;

alter table public.tareas enable row level security;
grant select, insert on public.tareas to authenticated;

drop policy if exists "ayuda ve" on public.tareas;
create policy "ayuda ve" on public.tareas for select to authenticated using (public.es_ayudante() and not archivada);
drop policy if exists "ayuda apunta" on public.tareas;
create policy "ayuda apunta" on public.tareas for insert to authenticated
  with check (public.es_ayudante() and not hecha and not archivada and hecha_en is null and delegada_a is null
    and char_length(titulo) <= 400 and char_length(coalesce(notas, '')) <= 2000);
-- Lo que apunta quien ayuda lleva su nombre en el título: la dueña (y su Claude) ven de quién viene.
create or replace function public.firma_ayuda() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if public.es_ayudante() then
    new.titulo := new.titulo || ' · de ' || (select coalesce(nullif(nombre, ''), correo) from public.ayudantes where correo = lower(auth.jwt() ->> 'email'));
  end if;
  return new;
end $$;
drop trigger if exists firma_ayuda on public.tareas;
create trigger firma_ayuda before insert on public.tareas for each row execute function public.firma_ayuda();
-- Aunque otra política fuera generosa, quien ayuda no cambia ni borra.
drop policy if exists "ayuda no cambia" on public.tareas;
create policy "ayuda no cambia" on public.tareas as restrictive for update to authenticated using (not public.solo_ayuda());
drop policy if exists "ayuda no borra" on public.tareas;
create policy "ayuda no borra" on public.tareas as restrictive for delete to authenticated using (not public.solo_ayuda());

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
      execute format('create policy "ayuda fuera" on public.%I as restrictive for all to authenticated using (not public.solo_ayuda()) with check (not public.solo_ayuda())', t.relname);
    elsif has_table_privilege('authenticated', t.oid, 'select') and not coalesce(t.reloptions::text ~ 'security_invoker=(true|on)', false) then
      raise exception 'La vista «%» se salta los permisos: ponle security_invoker o quítale el acceso a authenticated, y vuelve a lanzar esto.', t.relname;
    end if;
  end loop;
end $$;

notify pgrst, 'reload schema';
