-- =====================================================================
-- NotarIAs: base de datos (Supabase / Postgres)
-- Cómo usarlo: Supabase > SQL Editor > New query > pega TODO este
-- archivo > Run. Se puede volver a correr sin borrar datos.
--
-- Diseño:
--  * Multi-notaría: cada registro lleva notaria_id y las políticas RLS
--    impiden ver o tocar datos de otra notaría.
--  * Roles por notaría: titular, cumplimiento, abogado, capturista, auditor.
--  * Bitácora y historial solo se agregan: nadie puede editarlos ni
--    borrarlos (ni siquiera el titular) desde la app.
--  * No hay borrado de clientes, escrituras ni avisos desde la app
--    (conservación de información, art. 18 fr. IV LFPIORPI: 5 años).
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------- tablas ----------
create table if not exists public.notarias (
  id          uuid primary key default gen_random_uuid(),
  numero      int  not null,
  entidad     text not null,
  municipio   text not null,
  titular     text,
  rfc         text,
  clave_sujeto text,
  domicilio   text,
  telefono    text,
  config      jsonb not null default '{}'::jsonb,
  creada_por  uuid default auth.uid(),
  created_at  timestamptz not null default now()
);

create table if not exists public.miembros (
  notaria_id uuid not null references public.notarias(id),
  user_id    uuid not null references auth.users(id),
  rol        text not null check (rol in ('titular','cumplimiento','abogado','capturista','auditor')),
  nombre     text,
  correo     text,
  activo     boolean not null default true,
  created_at timestamptz not null default now(),
  primary key (notaria_id, user_id)
);

create table if not exists public.invitaciones (
  id         uuid primary key default gen_random_uuid(),
  notaria_id uuid not null references public.notarias(id),
  correo     text not null,
  rol        text not null check (rol in ('titular','cumplimiento','abogado','capturista','auditor')),
  invitada_por uuid default auth.uid(),
  aceptada   boolean not null default false,
  created_at timestamptz not null default now(),
  unique (notaria_id, correo)
);

-- Expedientes de clientes (persona física, moral o fideicomiso)
create table if not exists public.clientes (
  notaria_id uuid not null references public.notarias(id),
  id         text not null,
  tipo       text,
  nombre     text,
  rfc        text,
  curp       text,
  datos      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (notaria_id, id)
);

-- Escrituras (actos) con su análisis PLD en datos
create table if not exists public.escrituras (
  notaria_id uuid not null references public.notarias(id),
  num        int  not null,
  acto       text,
  fecha_firma date,
  estado     text,
  valor      numeric(16,2),
  datos      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (notaria_id, num)
);

-- Avisos ante el SAT (XML, folio, acuse)
create table if not exists public.avisos (
  notaria_id uuid not null references public.notarias(id),
  id         text not null,
  num        int,
  mes        text,
  estado     text,
  folio      text,
  datos      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (notaria_id, id)
);

-- Otros registros: coincidencias en listas, seguimiento al cliente,
-- capacitación. coleccion = 'coincidencias' | 'seguimiento' | 'capacitacion'
create table if not exists public.registros (
  notaria_id uuid not null references public.notarias(id),
  coleccion  text not null,
  id         text not null,
  datos      jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid(),
  primary key (notaria_id, coleccion, id)
);

-- Bitácora visible en la app (lo que hizo cada persona)
create table if not exists public.bitacora (
  id         bigint generated always as identity primary key,
  notaria_id uuid not null references public.notarias(id),
  user_id    uuid default auth.uid(),
  usuario    text,
  fecha      timestamptz not null default now(),
  accion     text not null,
  modulo     text,
  registro   text,
  antes      text,
  despues    text,
  ip         text
);
create index if not exists bitacora_notaria_fecha on public.bitacora (notaria_id, fecha desc);

-- Historial automático de cada cambio (versión anterior y nueva)
create table if not exists public.historial (
  id         bigint generated always as identity primary key,
  notaria_id uuid not null,
  tabla      text not null,
  registro   text not null,
  operacion  text not null,
  antes      jsonb,
  despues    jsonb,
  user_id    uuid,
  fecha      timestamptz not null default now()
);
create index if not exists historial_notaria_fecha on public.historial (notaria_id, fecha desc);

-- ---------- funciones de apoyo ----------
create or replace function public.mi_rol(nid uuid) returns text
language sql stable security definer set search_path = public as $$
  select rol from public.miembros
  where notaria_id = nid and user_id = auth.uid() and activo
$$;

create or replace function public.es_miembro(nid uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select public.mi_rol(nid) is not null
$$;

create or replace function public.ip_peticion() returns text
language sql stable as $$
  select split_part(coalesce(
    nullif(current_setting('request.headers', true), '')::json->>'x-forwarded-for', ''), ',', 1)
$$;

-- La bitácora no acepta fecha, usuario ni IP del navegador: los pone el servidor.
create or replace function public.bitacora_sellar() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.fecha   := now();
  new.user_id := auth.uid();
  new.ip      := public.ip_peticion();
  select coalesce(m.nombre, m.correo) into new.usuario
    from public.miembros m where m.notaria_id = new.notaria_id and m.user_id = auth.uid();
  return new;
end $$;
drop trigger if exists bitacora_sellar on public.bitacora;
create trigger bitacora_sellar before insert on public.bitacora
  for each row execute function public.bitacora_sellar();

-- Sello de quién y cuándo en cada cambio de expediente
create or replace function public.sellar_cambio() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  return new;
end $$;

create or replace function public.guardar_historial() returns trigger
language plpgsql security definer set search_path = public as $$
declare reg text;
begin
  reg := case tg_table_name
           when 'escrituras' then to_jsonb(new)->>'num'
           when 'registros'  then (to_jsonb(new)->>'coleccion') || ':' || (to_jsonb(new)->>'id')
           else to_jsonb(new)->>'id' end;
  if tg_op = 'UPDATE' and to_jsonb(old) = to_jsonb(new) then return new; end if;
  insert into public.historial (notaria_id, tabla, registro, operacion, antes, despues, user_id)
  values (new.notaria_id, tg_table_name, reg, tg_op,
          case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new), auth.uid());
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['clientes','escrituras','avisos','registros'] loop
    execute format('drop trigger if exists sellar_cambio on public.%I', t);
    execute format('create trigger sellar_cambio before insert or update on public.%I for each row execute function public.sellar_cambio()', t);
    execute format('drop trigger if exists guardar_historial on public.%I', t);
    execute format('create trigger guardar_historial after insert or update on public.%I for each row execute function public.guardar_historial()', t);
  end loop;
end $$;

-- ---------- RPC: alta de notaría e invitaciones ----------
-- Crea una notaría y deja a quien la crea como notario titular.
create or replace function public.crear_notaria(p_numero int, p_entidad text, p_municipio text, p_titular text, p_nombre text)
returns uuid language plpgsql security definer set search_path = public as $$
declare nid uuid;
begin
  if auth.uid() is null then raise exception 'Necesitas iniciar sesión'; end if;
  insert into public.notarias (numero, entidad, municipio, titular)
    values (p_numero, p_entidad, p_municipio, p_titular) returning id into nid;
  insert into public.miembros (notaria_id, user_id, rol, nombre, correo)
    values (nid, auth.uid(), 'titular', p_nombre, auth.jwt()->>'email');
  insert into public.bitacora (notaria_id, accion, modulo, registro)
    values (nid, 'Crear', 'Configuración', 'Alta de la notaría');
  return nid;
end $$;

-- Al entrar, convierte las invitaciones a tu correo en membresías.
create or replace function public.aceptar_invitaciones(p_nombre text default null)
returns int language plpgsql security definer set search_path = public as $$
declare n int := 0; inv record; mail text := lower(auth.jwt()->>'email');
begin
  if auth.uid() is null or mail is null then return 0; end if;
  for inv in select * from public.invitaciones where lower(correo) = mail and not aceptada loop
    insert into public.miembros (notaria_id, user_id, rol, nombre, correo)
      values (inv.notaria_id, auth.uid(), inv.rol, coalesce(p_nombre, mail), mail)
      on conflict (notaria_id, user_id) do update set rol = excluded.rol, activo = true;
    update public.invitaciones set aceptada = true where id = inv.id;
    insert into public.bitacora (notaria_id, accion, modulo, registro)
      values (inv.notaria_id, 'Aceptar invitación', 'Acceso', mail);
    n := n + 1;
  end loop;
  return n;
end $$;

-- ---------- seguridad por renglón (RLS) ----------
alter table public.notarias     enable row level security;
alter table public.miembros     enable row level security;
alter table public.invitaciones enable row level security;
alter table public.clientes     enable row level security;
alter table public.escrituras   enable row level security;
alter table public.avisos       enable row level security;
alter table public.registros    enable row level security;
alter table public.bitacora     enable row level security;
alter table public.historial    enable row level security;

do $$
declare r record;
begin
  for r in select policyname, tablename from pg_policies where schemaname = 'public'
           and tablename in ('notarias','miembros','invitaciones','clientes','escrituras','avisos','registros','bitacora','historial')
  loop
    execute format('drop policy %I on public.%I', r.policyname, r.tablename);
  end loop;
end $$;

-- Notaría: la ven sus miembros; solo el titular la edita.
create policy notaria_ver    on public.notarias for select using (public.es_miembro(id));
create policy notaria_editar on public.notarias for update using (public.mi_rol(id) = 'titular') with check (public.mi_rol(id) = 'titular');

-- Miembros: se ven entre colegas; el titular administra.
create policy miembros_ver    on public.miembros for select using (public.es_miembro(notaria_id));
create policy miembros_editar on public.miembros for update using (public.mi_rol(notaria_id) = 'titular') with check (public.mi_rol(notaria_id) = 'titular');

-- Invitaciones: titular y encargado de cumplimiento.
create policy inv_ver   on public.invitaciones for select using (public.mi_rol(notaria_id) in ('titular','cumplimiento'));
create policy inv_crear on public.invitaciones for insert with check (public.mi_rol(notaria_id) = 'titular' and rol <> 'titular');
create policy inv_borrar on public.invitaciones for delete using (public.mi_rol(notaria_id) = 'titular' and not aceptada);

-- Expedientes: todos los miembros leen; todos menos el auditor escriben.
create policy clientes_ver    on public.clientes for select using (public.es_miembro(notaria_id));
create policy clientes_crear  on public.clientes for insert with check (public.mi_rol(notaria_id) in ('titular','cumplimiento','abogado','capturista'));
create policy clientes_editar on public.clientes for update using (public.mi_rol(notaria_id) in ('titular','cumplimiento','abogado','capturista'));

create policy escrituras_ver    on public.escrituras for select using (public.es_miembro(notaria_id));
create policy escrituras_crear  on public.escrituras for insert with check (public.mi_rol(notaria_id) in ('titular','cumplimiento','abogado','capturista'));
create policy escrituras_editar on public.escrituras for update using (public.mi_rol(notaria_id) in ('titular','cumplimiento','abogado','capturista'));

create policy registros_ver    on public.registros for select using (public.es_miembro(notaria_id));
create policy registros_crear  on public.registros for insert with check (public.mi_rol(notaria_id) in ('titular','cumplimiento','abogado','capturista'));
create policy registros_editar on public.registros for update using (public.mi_rol(notaria_id) in ('titular','cumplimiento','abogado','capturista'));

-- Avisos: los ven titular, cumplimiento y auditor; cualquiera que capture
-- una escritura puede dejar uno "por generar", pero solo titular y
-- cumplimiento los generan, aprueban y marcan como presentados.
create policy avisos_ver    on public.avisos for select using (public.mi_rol(notaria_id) in ('titular','cumplimiento','auditor'));
create policy avisos_crear  on public.avisos for insert with check (public.mi_rol(notaria_id) in ('titular','cumplimiento','abogado','capturista'));
create policy avisos_editar on public.avisos for update using (public.mi_rol(notaria_id) in ('titular','cumplimiento'));

-- Bitácora: todos los miembros registran; la consultan titular,
-- cumplimiento y auditor. Sin políticas de update ni delete: no se
-- puede modificar ni borrar.
create policy bitacora_ver   on public.bitacora for select using (public.mi_rol(notaria_id) in ('titular','cumplimiento','auditor'));
create policy bitacora_crear on public.bitacora for insert with check (public.es_miembro(notaria_id));

create policy historial_ver on public.historial for select using (public.mi_rol(notaria_id) in ('titular','cumplimiento','auditor'));

-- Permisos de las funciones
revoke all on function public.crear_notaria(int, text, text, text, text) from public, anon;
revoke all on function public.aceptar_invitaciones(text) from public, anon;
grant execute on function public.crear_notaria(int, text, text, text, text) to authenticated;
grant execute on function public.aceptar_invitaciones(text) to authenticated;
grant execute on function public.mi_rol(uuid), public.es_miembro(uuid) to authenticated;

grant select, insert, update on public.notarias, public.miembros, public.clientes, public.escrituras, public.avisos, public.registros to authenticated;
grant select, insert, delete on public.invitaciones to authenticated;
grant select, insert on public.bitacora to authenticated;
grant select on public.historial to authenticated;
revoke all on public.notarias, public.miembros, public.invitaciones, public.clientes, public.escrituras, public.avisos, public.registros, public.bitacora, public.historial from anon;

-- =====================================================================
-- Archivos (documentos de expedientes y acuses del SAT)
-- Bucket privado "documentos". Ruta: <notaria_id>/clientes/<id>/archivo
-- o <notaria_id>/avisos/<id>/archivo. Solo los miembros de esa notaría
-- pueden ver sus archivos; nadie puede reemplazarlos ni borrarlos.
-- =====================================================================
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('documentos', 'documentos', false, 20971520, array['application/pdf','image/jpeg','image/png'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

create or replace function public.notaria_de_ruta(p text) returns uuid
language plpgsql immutable as $$
begin
  return split_part(p, '/', 1)::uuid;
exception when others then
  return null;
end $$;

drop policy if exists notarias_docs_ver on storage.objects;
drop policy if exists notarias_docs_subir on storage.objects;
create policy notarias_docs_ver on storage.objects for select to authenticated
  using (bucket_id = 'documentos' and public.es_miembro(public.notaria_de_ruta(name)));
create policy notarias_docs_subir on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos'
              and public.mi_rol(public.notaria_de_ruta(name)) in ('titular','cumplimiento','abogado','capturista'));
