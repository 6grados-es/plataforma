-- CRM de clientes · base de datos (Supabase). Se puede lanzar las veces que haga falta: no borra nada.
-- Nadie toca las tablas directamente: todo pasa por las funciones de abajo, y solo responden a quien
-- ha entrado con Google y está en crm_permitidos.

create table if not exists public.crm_permitidos (
  correo text primary key check (correo = lower(btrim(correo)))
);

create table if not exists public.crm_clientes (
  id bigint generated always as identity primary key,
  nombre text not null default '',
  telefono text not null default '',
  correo text not null default '',
  datos jsonb not null default '{}'::jsonb,
  estado text not null default 'sin_contactar'
    check (estado in ('sin_contactar', 'no_responde', 'cogida', 'mensaje', 'cliente', 'descartado')),
  seguimiento date,
  ultimo_contacto timestamptz,
  creado timestamptz not null default now()
);

create table if not exists public.crm_historial (
  id bigint generated always as identity primary key,
  cliente bigint not null references public.crm_clientes (id) on delete cascade,
  cuando timestamptz not null default now(),
  quien text not null,
  tipo text not null check (tipo in ('estado', 'seguimiento', 'comentario')),
  texto text not null default ''
);
create index if not exists crm_historial_cliente on public.crm_historial (cliente, cuando desc);

alter table public.crm_permitidos enable row level security;
alter table public.crm_clientes enable row level security;
alter table public.crm_historial enable row level security;
revoke all on public.crm_permitidos, public.crm_clientes, public.crm_historial from public, anon, authenticated;

-- Quién ha entrado, o nada si no está en la lista o no ha entrado con Google.
create or replace function public.crm_quien() returns text
language sql stable security definer set search_path = '' as $$
  select p.correo from public.crm_permitidos p
  where p.correo = lower(coalesce(auth.jwt() ->> 'email', ''))
    and coalesce(auth.jwt() -> 'app_metadata' -> 'providers', '[]'::jsonb) ? 'google'
$$;

create or replace function public.crm_exigir() returns text
language plpgsql stable security definer set search_path = '' as $$
declare q text := public.crm_quien();
begin
  if q is null then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return q;
end $$;

-- Teléfono para comparar: solo cifras y sin el 34 de España.
create or replace function public.crm_tel(t text) returns text
language sql immutable set search_path = '' as $$
  select regexp_replace(regexp_replace(coalesce(t, ''), '\D', '', 'g'), '^(0034|34)(?=\d{9}$)', '')
$$;

create or replace function public.crm_fila(c public.crm_clientes) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', c.id, 'nombre', c.nombre, 'telefono', c.telefono, 'correo', c.correo,
    'estado', c.estado, 'seguimiento', c.seguimiento, 'ultimo_contacto', c.ultimo_contacto,
    'comentario', (select h.texto from public.crm_historial h
                   where h.cliente = c.id and h.tipo = 'comentario' order by h.cuando desc, h.id desc limit 1))
$$;

create or replace function public.crm_lista() returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.crm_exigir();
  return coalesce((select jsonb_agg(public.crm_fila(c) order by lower(c.nombre), c.id)
                   from public.crm_clientes c), '[]'::jsonb);
end $$;

create or replace function public.crm_ficha(p_id bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  perform public.crm_exigir();
  return (select jsonb_build_object('cliente', public.crm_fila(c), 'datos', c.datos,
    'historial', coalesce((select jsonb_agg(jsonb_build_object('cuando', h.cuando, 'tipo', h.tipo, 'texto', h.texto)
                                            order by h.cuando desc, h.id desc)
                           from public.crm_historial h where h.cliente = c.id), '[]'::jsonb))
    from public.crm_clientes c where c.id = p_id);
end $$;

-- Apunta lo que ha pasado con un cliente: estado, comentario, día de seguimiento, o varias cosas a la vez.
create or replace function public.crm_apuntar(
  p_id bigint, p_estado text default null, p_comentario text default null,
  p_seguimiento date default null, p_quitar_seguimiento boolean default false
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  q text := public.crm_exigir();
  antes public.crm_clientes;
begin
  select * into antes from public.crm_clientes where id = p_id for update;
  if not found then raise exception 'no_existe'; end if;

  if p_estado is not null then
    update public.crm_clientes set estado = p_estado,
      ultimo_contacto = case when p_estado in ('no_responde', 'cogida', 'mensaje') then now() else ultimo_contacto end,
      seguimiento = case when p_estado = 'descartado' then null else seguimiento end
    where id = p_id;
    -- Otro intento de llamada cuenta aunque el estado sea el mismo.
    if p_estado <> antes.estado or p_estado in ('no_responde', 'cogida', 'mensaje') then
      insert into public.crm_historial (cliente, quien, tipo, texto) values (p_id, q, 'estado', p_estado);
    end if;
  end if;

  if p_quitar_seguimiento then
    update public.crm_clientes set seguimiento = null where id = p_id;
    if antes.seguimiento is not null then
      insert into public.crm_historial (cliente, quien, tipo, texto) values (p_id, q, 'seguimiento', '');
    end if;
  elsif p_seguimiento is not null and p_seguimiento is distinct from antes.seguimiento then
    update public.crm_clientes set seguimiento = p_seguimiento where id = p_id;
    insert into public.crm_historial (cliente, quien, tipo, texto) values (p_id, q, 'seguimiento', p_seguimiento::text);
  end if;

  if btrim(coalesce(p_comentario, '')) <> '' then
    insert into public.crm_historial (cliente, quien, tipo, texto) values (p_id, q, 'comentario', btrim(p_comentario));
  end if;

  return public.crm_ficha(p_id);
end $$;

-- Mete clientes: [{"nombre","telefono","correo","datos":{…}}]. El que ya está (mismo nombre y teléfono; si no tiene,
-- mismo nombre y correo; si tampoco, mismo nombre) no se repite ni se cambia.
create or replace function public.crm_meter(p_filas jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  f jsonb; n text; t text; m text; ya boolean;
  nuevos int := 0; repetidos int := 0; vacios int := 0;
begin
  for f in select * from jsonb_array_elements(p_filas) loop
    n := btrim(coalesce(f ->> 'nombre', ''));
    t := btrim(coalesce(f ->> 'telefono', ''));
    m := lower(btrim(coalesce(f ->> 'correo', '')));
    if n = '' and public.crm_tel(t) = '' and m = '' then vacios := vacios + 1; continue; end if;
    -- Dos personas pueden compartir teléfono o correo: solo es repetido si el nombre también coincide o falta.
    if public.crm_tel(t) <> '' then
      ya := exists (select 1 from public.crm_clientes c where public.crm_tel(c.telefono) = public.crm_tel(t)
                    and (n = '' or c.nombre = '' or lower(c.nombre) = lower(n)));
    elsif m <> '' then
      ya := exists (select 1 from public.crm_clientes c where c.correo = m
                    and (n = '' or c.nombre = '' or lower(c.nombre) = lower(n)));
    else
      ya := exists (select 1 from public.crm_clientes c where lower(c.nombre) = lower(n));
    end if;
    if ya then repetidos := repetidos + 1; continue; end if;
    insert into public.crm_clientes (nombre, telefono, correo, datos)
      values (n, t, m, coalesce(f -> 'datos', '{}'::jsonb));
    nuevos := nuevos + 1;
  end loop;
  return jsonb_build_object('nuevos', nuevos, 'repetidos', repetidos, 'vacios', vacios);
end $$;
create index if not exists crm_clientes_tel on public.crm_clientes (public.crm_tel(telefono));
create index if not exists crm_clientes_correo on public.crm_clientes (correo);
create index if not exists crm_clientes_nombre on public.crm_clientes (lower(nombre));

create or replace function public.crm_importar(p_filas jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  perform public.crm_exigir();
  return public.crm_meter(p_filas);
end $$;

revoke all on function public.crm_quien(), public.crm_exigir(), public.crm_tel(text),
  public.crm_fila(public.crm_clientes), public.crm_lista(), public.crm_ficha(bigint),
  public.crm_apuntar(bigint, text, text, date, boolean), public.crm_meter(jsonb), public.crm_importar(jsonb)
  from public, anon, authenticated;
grant execute on function public.crm_lista(), public.crm_ficha(bigint),
  public.crm_apuntar(bigint, text, text, date, boolean), public.crm_importar(jsonb) to authenticated;

notify pgrst, 'reload schema';
