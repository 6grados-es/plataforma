-- Tu plataforma, también en la web: el buzón cifrado entre el navegador y el ordenador de una persona.
-- Aquí solo hay texto cifrado: la llave la tienen el ordenador y la web publicada (que se la da a quien ha entrado), nunca la base.
-- Solo añade: cuatro tablas (mi_web_*) y dos funciones. RLS sin políticas; se entra únicamente por las funciones, cada una con su clave
-- (en la base queda su hash). __CLAVE_WEB_SHA__ y __LLAVE_MAC_SHA__ se rellenan al hacer la migración.
create table public.mi_web_puentes (
  persona text primary key check (persona ~ '^[a-z]{2,20}$'),
  llave_sha text not null unique check (llave_sha ~ '^[0-9a-f]{64}$'),
  visto timestamptz, creado timestamptz not null default now());

create table public.mi_web_ordenes (
  id uuid primary key,
  persona text not null references public.mi_web_puentes (persona) on delete cascade,
  aparato text not null check (aparato ~ '^[a-z0-9-]{6,40}$'),
  cola boolean not null default false,          -- true: espera aunque el ordenador esté apagado (nunca un mensaje)
  x text not null check (char_length(x) between 20 and 400000),
  estado text not null default 'pendiente' check (estado in ('pendiente', 'tomada', 'hecha')),
  creada timestamptz not null default now(), tomada timestamptz);
create index mi_web_ordenes_persona on public.mi_web_ordenes (persona, estado, creada);

create table public.mi_web_respuestas (
  orden uuid not null references public.mi_web_ordenes (id) on delete cascade,
  parte int not null check (parte between 0 and 63),
  de int not null check (de between 1 and 64),
  x text not null check (char_length(x) <= 2800000),
  creada timestamptz not null default now(),
  primary key (orden, parte));

-- La última copia de cada lectura, para verla con el ordenador apagado. `clave` es la huella de su nombre; `x`, texto cifrado.
create table public.mi_web_copias (
  persona text not null references public.mi_web_puentes (persona) on delete cascade,
  clave text not null check (clave ~ '^[0-9a-f]{64}$'),
  x text not null check (char_length(x) between 20 and 2800000),
  puesta timestamptz not null default now(),
  primary key (persona, clave));

alter table public.mi_web_copias enable row level security;
alter table public.mi_web_puentes enable row level security;
alter table public.mi_web_ordenes enable row level security;
alter table public.mi_web_respuestas enable row level security;

-- Lo que pide la web (la función de Vercel, que ya ha comprobado quién es). Nunca espera: la espera la hace quien llama.
create or replace function public.mi_web(p_clave text, p_accion text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v_persona text := coalesce(p->>'persona', '');
  v_visto timestamptz; v_vivo boolean; v_cola boolean := coalesce((p->>'cola')::boolean, false);
  v_id uuid; v_estado text; v_x text; v_de int; v_parte int;
begin
  if encode(sha256(convert_to(coalesce(p_clave, ''), 'UTF8')), 'hex') <> '__CLAVE_WEB_SHA__' then raise exception 'clave'; end if;
  select visto into v_visto from mi_web_puentes where persona = v_persona;
  if not found then raise exception 'persona'; end if;
  v_vivo := v_visto is not null and v_visto > now() - interval '25 seconds';

  if p_accion = 'pedir' then
    v_id := (p->>'id')::uuid;
    -- Limpieza en cada petición: nada se queda, ni siquiera cifrado.
    delete from mi_web_ordenes where persona = v_persona and ((not cola and creada < now() - interval '3 minutes') or (estado = 'hecha' and tomada < now() - interval '3 minutes') or creada < now() - interval '24 hours');
    if not v_vivo and not v_cola then return jsonb_build_object('vivo', false, 'visto', v_visto); end if;
    if (select count(*) from mi_web_ordenes where persona = v_persona) >= 150 then raise exception 'tope'; end if;
    insert into mi_web_ordenes (id, persona, aparato, cola, x) values (v_id, v_persona, p->>'aparato', v_cola, p->>'x') on conflict (id) do nothing;
    return jsonb_build_object('vivo', v_vivo, 'visto', v_visto, 'apuntada', true);

  -- Una parte de la respuesta. Al llevarse la última se borra todo.
  elsif p_accion = 'recoger' then
    v_id := (p->>'id')::uuid; v_parte := coalesce((p->>'parte')::int, 0);
    select estado into v_estado from mi_web_ordenes where id = v_id and persona = v_persona;
    if not found then return jsonb_build_object('vivo', v_vivo, 'visto', v_visto, 'estado', 'no'); end if;
    if v_estado <> 'hecha' then return jsonb_build_object('vivo', v_vivo, 'visto', v_visto, 'estado', v_estado); end if;
    select x, de into v_x, v_de from mi_web_respuestas where orden = v_id and parte = v_parte;
    if v_parte = v_de - 1 then delete from mi_web_ordenes where id = v_id; end if;
    return jsonb_build_object('vivo', v_vivo, 'visto', v_visto, 'estado', 'hecha', 'x', v_x, 'de', v_de);

  elsif p_accion = 'copia' then
    select x into v_x from mi_web_copias where persona = v_persona and clave = p->>'clave';
    return jsonb_build_object('vivo', v_vivo, 'visto', v_visto, 'x', v_x);
  end if;
  raise exception 'accion';
end $$;

-- Lo que hace el ordenador, con su propia llave: llevarse lo pendiente y dejar la respuesta.
create or replace function public.mi_web_mac(p_llave text, p_accion text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_persona text; v_visto timestamptz; v_r jsonb; v_id uuid;
begin
  select persona, visto into v_persona, v_visto from mi_web_puentes
    where llave_sha = encode(sha256(convert_to(coalesce(p_llave, ''), 'UTF8')), 'hex');
  if not found then raise exception 'llave'; end if;

  if p_accion = 'tomar' then
    if v_visto is null or v_visto < now() - interval '6 seconds' then update mi_web_puentes set visto = now() where persona = v_persona; end if;
    -- Una de la cola que se quedó a medias (el ordenador se apagó) vuelve a salir; el ordenador sabe si ya la hizo.
    with t as (
      select id from mi_web_ordenes where persona = v_persona
        and (estado = 'pendiente' or (estado = 'tomada' and cola and tomada < now() - interval '3 minutes'))
        and (cola or creada > now() - interval '90 seconds')
      order by creada limit 12 for update skip locked),
    u as (update mi_web_ordenes o set estado = 'tomada', tomada = now() from t where o.id = t.id
      returning o.id, o.aparato, o.x, o.creada, extract(epoch from now() - o.creada)::int as edad)
    select coalesce(jsonb_agg(jsonb_build_object('id', id, 'aparato', aparato, 'x', x, 'edad', edad) order by creada), '[]') into v_r from u;
    return jsonb_build_object('ordenes', v_r);

  elsif p_accion = 'responder' then
    v_id := (p->>'id')::uuid;
    if not exists (select 1 from mi_web_ordenes where id = v_id and persona = v_persona) then return jsonb_build_object('ok', false); end if;
    insert into mi_web_respuestas (orden, parte, de, x) values (v_id, (p->>'parte')::int, (p->>'de')::int, p->>'x') on conflict (orden, parte) do nothing;
    if (select count(*) from mi_web_respuestas where orden = v_id) >= (p->>'de')::int then
      update mi_web_ordenes set estado = 'hecha' where id = v_id;
    end if;
    return jsonb_build_object('ok', true);

  elsif p_accion = 'copiar' then   -- lo que lleva tres días sin tocarse ya no se copia (un día del calendario que pasó)
    insert into mi_web_copias (persona, clave, x) values (v_persona, p->>'clave', p->>'x') on conflict (persona, clave) do update set x = excluded.x, puesta = now();
    delete from mi_web_copias where persona = v_persona and puesta < now() - interval '3 days';
    return jsonb_build_object('ok', true);

  elsif p_accion = 'apagar' then   -- se para el puente: la web lo sabe al momento, y a qué hora fue
    update mi_web_puentes set visto = now() - interval '26 seconds' where persona = v_persona;
    return jsonb_build_object('ok', true);
  end if;
  raise exception 'accion';
end $$;

revoke execute on function public.mi_web(text, text, jsonb) from public, authenticated;
revoke execute on function public.mi_web_mac(text, text, jsonb) from public, authenticated;
grant execute on function public.mi_web(text, text, jsonb) to anon;
grant execute on function public.mi_web_mac(text, text, jsonb) to anon;
insert into public.mi_web_puentes (persona, llave_sha) values ('__PERSONA__', '__LLAVE_MAC_SHA__');
notify pgrst, 'reload schema';
