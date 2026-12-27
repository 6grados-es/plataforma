-- La caja de Inicio, también desde la web: una fila por apunte, cifrado. Solo añade: una tabla y tres funciones; no toca lo de base.sql.
-- La base guarda texto cifrado y, en claro, solo de quién es el turno. La función de la web sí lo abre: es quien lo reparte con tu API key.
-- El turno: cada apunte lo tiene uno a la vez, el ordenador o la web, hasta una hora. Si quien lo tenía se apaga, lo coge el otro pasado un
-- minuto de esa hora, y sabe que ya lo tuvo alguien (`tocada`): antes de crear nada, mira si ya está.
create table public.mi_web_capturas (
  id uuid primary key,
  persona text not null references public.mi_web_puentes (persona) on delete cascade,
  llave text not null check (llave ~ '^ap-[a-f0-9]{16}$'),           -- con cuál se cerró, no la llave
  x text not null check (char_length(x) between 20 and 200000),
  plan text check (char_length(plan) <= 400000), hechos text check (char_length(hechos) <= 400000), nota text check (char_length(nota) <= 4000),
  estado text check (estado in ('hecha', 'quitada')),                 -- null: sin acabar
  parada boolean not null default false,                              -- ha fallado: espera a que la persona pulse «Reintentar»
  quitar boolean not null default false, otra int not null default 0,
  toca text not null default 'todos' check (toca in ('todos', 'mac')), -- 'mac': lo que queda solo lo puede hacer el ordenador
  quien text check (quien in ('mac', 'web')), turno uuid, hasta timestamptz,
  desde timestamptz not null default now(), tocada boolean not null default false, en_mac boolean not null default false,
  creada timestamptz not null default now(), cambiada timestamptz not null default now());
create index mi_web_capturas_persona on public.mi_web_capturas (persona, creada desc);
alter table public.mi_web_capturas enable row level security;

create function public.mi_web_captura_fila(f public.mi_web_capturas) returns jsonb language sql stable set search_path = public as $$
  select to_jsonb(f) - 'persona' - 'turno' - 'desde' - 'cambiada'
$$;

-- Lo que pide la web. La clave y la persona las comprueba mi_web (base.sql).
create function public.mi_web_captura(p_clave text, p_accion text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = public as $$
declare
  v jsonb := mi_web(p_clave, 'copia', jsonb_build_object('persona', p->>'persona', 'clave', '-')) - 'x';
  v_persona text := p->>'persona'; v_vivo boolean := (v->>'vivo')::boolean; f mi_web_capturas; v_l jsonb; v_deshecha boolean;
begin
  if p_accion = 'guardar' then
    if (select count(*) from mi_web_capturas where persona = v_persona and estado is null) >= 1000 then raise exception 'tope'; end if;
    insert into mi_web_capturas (id, persona, llave, x) values ((p->>'id')::uuid, v_persona, p->>'llave', p->>'x') on conflict (id) do nothing;
    select * into f from mi_web_capturas where id = (p->>'id')::uuid and persona = v_persona;
    if not found then raise exception 'id'; end if;

  elsif p_accion = 'lista' then
    -- Lo repartido que el ordenador ya guarda se va a los 14 días; lo que él no tiene, nunca.
    delete from mi_web_capturas where persona = v_persona and estado is not null and en_mac and cambiada < now() - interval '14 days';
    select coalesce(jsonb_agg(mi_web_captura_fila(c) order by c.creada desc), '[]') into v_l
      from (select * from mi_web_capturas where persona = v_persona order by (estado is null) desc, creada desc limit 60) c;
    return v || jsonb_build_object('filas', v_l);

  elsif p_accion in ('quitar', 'otra') then
    update mi_web_capturas c set parada = false, nota = null, cambiada = now(), en_mac = case when p_accion = 'quitar' then false else en_mac end,
        estado = case when p_accion = 'quitar' then null else estado end, quitar = quitar or p_accion = 'quitar',
        toca = case when p_accion = 'quitar' then 'todos' else toca end, otra = otra + (case when p_accion = 'otra' then 1 else 0 end)
      where id = (p->>'id')::uuid and persona = v_persona and estado is distinct from 'quitada' returning * into f;
    if not found then select * into f from mi_web_capturas where id = (p->>'id')::uuid and persona = v_persona; end if;
    if f.id is null then return v || jsonb_build_object('fila', null); end if;

  -- Coger una para repartirla. Con el ordenador encendido se le dejan 20 segundos para que la coja él.
  elsif p_accion = 'tomar' then
    select * into f from mi_web_capturas where persona = v_persona and llave = p->>'llave' and estado is null and not parada and toca = 'todos' and desde <= now()
        and (quien is null and (not v_vivo or cambiada < now() - interval '20 seconds') or hasta < now() - interval '60 seconds')
        and (plan is not null or quitar or coalesce((p->>'decide')::boolean, false))
      order by creada limit 1 for update skip locked;
    if not found then return v || jsonb_build_object('fila', null); end if;
    update mi_web_capturas set quien = 'web', turno = (p->>'turno')::uuid, hasta = now() + interval '100 seconds', tocada = true where id = f.id;
    f.tocada := f.tocada or f.quien is not null;   -- si ya la había tenido alguien, pudo crear algo sin llegar a contarlo

  -- Lo que lleva hecho quien tiene el turno. El primer reparto que se guarda es el que vale, y es el que se devuelve.
  elsif p_accion = 'marcar' then
    -- Si la persona la deshace mientras se reparte (quien la tiene aún no lo sabe), no se da por acabada: queda libre para deshacerla.
    v_deshecha := exists (select 1 from mi_web_capturas where id = (p->>'id')::uuid and persona = v_persona and quitar for update) and not coalesce((p->>'quitar')::boolean, false);
    update mi_web_capturas set plan = coalesce(plan, p->>'plan'), hechos = coalesce(p->>'hechos', hechos), nota = p->>'nota', estado = case when not v_deshecha then p->>'estado' end,
        parada = not v_deshecha and coalesce((p->>'parada')::boolean, false), toca = case when v_deshecha then 'todos' else coalesce(p->>'toca', toca) end, cambiada = now(), hasta = now() + interval '100 seconds',
        desde = now() + make_interval(secs => coalesce((p->>'espera')::int, 0))
      where id = (p->>'id')::uuid and persona = v_persona and quien = 'web' and turno = (p->>'turno')::uuid returning * into f;
    if not found then raise exception 'turno'; end if;
    if coalesce((p->>'suelta')::boolean, false) then update mi_web_capturas set quien = null, turno = null, hasta = null where id = f.id; end if;
  else raise exception 'accion';
  end if;
  return v || jsonb_build_object('fila', mi_web_captura_fila(f));
end $$;

-- Lo que hace el ordenador, con su llave: contar lo que lleva, renovar sus turnos, coger lo nuevo y llevarse lo que la web haya acabado.
create function public.mi_web_captura_mac(p_llave text, p_accion text, p jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = public as $$
declare v_persona text; v_turno uuid := (p->>'turno')::uuid; v_plan text; v_l jsonb; k jsonb;
begin
  select persona into v_persona from mi_web_puentes where llave_sha = encode(sha256(convert_to(coalesce(p_llave, ''), 'UTF8')), 'hex');
  if not found then raise exception 'llave'; end if;

  if p_accion = 'plan' then
    update mi_web_capturas set plan = coalesce(plan, p->>'plan'), cambiada = now(), hasta = now() + interval '3 minutes'
      where id = (p->>'id')::uuid and persona = v_persona and quien = 'mac' and turno = v_turno returning plan into v_plan;
    if not found then raise exception 'turno'; end if;
    return jsonb_build_object('plan', v_plan);

  -- La persona la deshace en el ordenador, la tenga quien la tenga.
  elsif p_accion = 'quitar' then
    update mi_web_capturas set quitar = true, estado = null, parada = false, nota = null, toca = 'todos', en_mac = false, cambiada = now()
      where id = (p->>'id')::uuid and persona = v_persona and estado is distinct from 'quitada';
    return jsonb_build_object('esta', found);

  elsif p_accion = 'sincronizar' then
    for k in select * from jsonb_array_elements(coalesce(p->'cambios', '[]')) loop
      update mi_web_capturas set plan = coalesce(plan, k->>'plan'), hechos = coalesce(k->>'hechos', hechos), nota = k->>'nota', parada = coalesce((k->>'parada')::boolean, false), cambiada = now(),
          estado = case when quitar and k->>'estado' = 'hecha' then null else k->>'estado' end,   -- la deshizo mientras se acababa
          quien = case when k->>'estado' is null or quitar and k->>'estado' = 'hecha' then quien end   -- acabada, suelta el turno
        where id = (k->>'id')::uuid and persona = v_persona and quien = 'mac' and turno = v_turno and otra = coalesce((k->>'otra')::int, 0);
    end loop;
    update mi_web_capturas set en_mac = true where persona = v_persona and estado is not null and id in (select t::uuid from jsonb_array_elements_text(coalesce(p->'tengo', '[]')) t);
    -- Renueva las suyas y coge las que no tiene nadie. Una con el turno pasado se deja un minuto, por si quien la tenía llegó a crear algo.
    update mi_web_capturas set tocada = tocada or quien is not null and turno is distinct from v_turno, quien = 'mac', turno = v_turno, hasta = now() + interval '3 minutes'
      where id in (select id from mi_web_capturas where persona = v_persona and estado is null
        and (quien = 'mac' and turno = v_turno or quien is null and (desde <= now() or not tocada) or hasta < now() - interval '60 seconds') for update skip locked);
    select coalesce(jsonb_agg(mi_web_captura_fila(c)), '[]') into v_l from (select * from mi_web_capturas where persona = v_persona
      and (estado is null and quien = 'mac' and turno = v_turno or estado is not null and not en_mac) order by creada limit 100) c;
    return jsonb_build_object('filas', v_l);
  end if;
  raise exception 'accion';
end $$;

revoke execute on function public.mi_web_captura_fila(public.mi_web_capturas) from public, anon, authenticated;
revoke execute on function public.mi_web_captura(text, text, jsonb) from public, authenticated;
revoke execute on function public.mi_web_captura_mac(text, text, jsonb) from public, authenticated;
grant execute on function public.mi_web_captura(text, text, jsonb) to anon;
grant execute on function public.mi_web_captura_mac(text, text, jsonb) to anon;
notify pgrst, 'reload schema';
