-- ============================================================================
-- SISTEMA CRED MULTI-ESTABLECIMIENTO (SUPABASE / POSTGRESQL)
-- Versión: 2.0 (Padrón Único Compartido + RLS + Auditoría + Roles Admin/EESS)
-- ============================================================================
-- INSTRUCCIONES:
-- 1. En tu proyecto de Supabase, ve a "SQL Editor" -> "New query".
-- 2. Pega TODO este archivo y presiona "Run" (Ejecutar).
-- 3. Es idempotente: puedes volver a ejecutarlo sin romper datos existentes.
-- ============================================================================

-- Habilitar extensión para UUIDs
create extension if not exists "pgcrypto";

-- ============================================================================
-- 1. TABLAS PRINCIPALES
-- ============================================================================

-- 1.1 Establecimientos de Salud (E.E.S.S.)
create table if not exists public.establecimientos (
  id uuid primary key default gen_random_uuid(),
  codigo_renipress text unique not null,
  nombre text not null,
  distrito text not null default 'SAN SEBASTIAN',
  microred text not null default 'SAN SEBASTIAN',
  clave_borrado text not null default 's123',
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

-- 1.2 Perfiles de usuario (vinculados a auth.users de Supabase)
create table if not exists public.perfiles (
  id uuid primary key references auth.users(id) on delete cascade,
  eess_id uuid references public.establecimientos(id) on delete set null,
  usuario text unique not null,
  nombre_mostrar text not null,
  rol text not null check (rol in ('admin', 'eess')) default 'eess',
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

-- 1.3 Padrón Único de Pacientes
create table if not exists public.pacientes (
  id text primary key, -- DNI o CNV (o TEMP-...)
  eess_id uuid not null references public.establecimientos(id) on delete restrict,
  hc text not null default '',
  tipo_doc text not null default 'DNI',
  nombres text not null,
  sexo text check (sexo in ('M', 'F', '')) default '',
  peso_nacer numeric(6,3),
  sem_gest int,
  fecha_nacimiento date,
  distrito text default 'SAN SEBASTIAN',
  comunidad text default '',
  referencia text default '',
  latitud double precision,
  longitud double precision,
  dni_madre text default '',
  nombres_madre text default '',
  celular_madre text default '',
  tipo_seguimiento text not null check (tipo_seguimiento in ('termino', 'bpn')) default 'termino',
  fecha_registro timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 1.3b Sectores / Comunidades estandarizados por E.E.S.S. (administrado solo por Admin)
create table if not exists public.sectores (
  id uuid primary key default gen_random_uuid(),
  eess_id uuid not null references public.establecimientos(id) on delete cascade,
  nombre text not null,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  unique (eess_id, nombre)
);
create index if not exists idx_sectores_eess on public.sectores(eess_id);
alter table public.sectores enable row level security;
drop policy if exists sectores_select on public.sectores;
create policy sectores_select on public.sectores for select to authenticated using (true);
drop policy if exists sectores_admin_all on public.sectores;
create policy sectores_admin_all on public.sectores for all to authenticated
  using (exists (select 1 from public.perfiles p where p.id = auth.uid() and p.rol = 'admin'))
  with check (exists (select 1 from public.perfiles p where p.id = auth.uid() and p.rol = 'admin'));
grant select, insert, update, delete on table public.sectores to authenticated;

create index if not exists idx_pacientes_eess on public.pacientes(eess_id);
create index if not exists idx_pacientes_nombres on public.pacientes(nombres);
create index if not exists idx_pacientes_hc on public.pacientes(hc);
create index if not exists idx_pacientes_tipo on public.pacientes(tipo_seguimiento);

-- 1.4 Seguimiento CRED (Controles, Vacunas, Tamizajes, Visitas Domiciliarias)
create table if not exists public.seguimiento_cred (
  id uuid primary key default gen_random_uuid(),
  dni_paciente text not null references public.pacientes(id) on delete cascade,
  eess_atencion_id uuid references public.establecimientos(id) on delete set null,
  mes_control text not null,
  actividad text not null,
  fecha_programada date,
  fecha_realizada date,
  valor text default '',
  observacion text default '',
  registrado_por text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (dni_paciente, mes_control, actividad)
);

create index if not exists idx_seg_cred_paciente on public.seguimiento_cred(dni_paciente);
create index if not exists idx_seg_cred_eess on public.seguimiento_cred(eess_atencion_id);
create index if not exists idx_seg_cred_fecha on public.seguimiento_cred(fecha_realizada);

-- 1.5 Seguimiento Anemia y Suplementación
create table if not exists public.seguimiento_anemia (
  id uuid primary key default gen_random_uuid(),
  dni_paciente text not null references public.pacientes(id) on delete cascade,
  eess_atencion_id uuid references public.establecimientos(id) on delete set null,
  fase text not null,
  ciclo text not null,
  actividad text not null,
  fecha_programada date,
  fecha_realizada date,
  valor text default '',
  observacion text default '',
  registrado_por text default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (dni_paciente, fase, ciclo, actividad)
);

create index if not exists idx_seg_anemia_paciente on public.seguimiento_anemia(dni_paciente);
create index if not exists idx_seg_anemia_eess on public.seguimiento_anemia(eess_atencion_id);

-- 1.6 Auditoría de Eliminaciones y Transferencias
create table if not exists public.auditoria (
  id uuid primary key default gen_random_uuid(),
  accion text not null, -- 'DELETE_CRED' | 'DELETE_ANEMIA' | 'TRANSFER_PACIENTE' | 'CREATE_EESS' | 'UPDATE_EESS'
  tabla text not null,
  registro_id text,
  eess_id uuid references public.establecimientos(id) on delete set null,
  usuario text not null,
  detalle jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_auditoria_created on public.auditoria(created_at desc);

-- Trigger para actualizar updated_at automáticamente
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_pacientes_updated on public.pacientes;
create trigger trg_pacientes_updated before update on public.pacientes
  for each row execute function public.set_updated_at();

drop trigger if exists trg_seg_cred_updated on public.seguimiento_cred;
create trigger trg_seg_cred_updated before update on public.seguimiento_cred
  for each row execute function public.set_updated_at();

drop trigger if exists trg_seg_anemia_updated on public.seguimiento_anemia;
create trigger trg_seg_anemia_updated before update on public.seguimiento_anemia
  for each row execute function public.set_updated_at();

-- ============================================================================
-- 2. DATOS INICIALES (IPRESS SAN SEBASTIÁN)
-- ============================================================================

insert into public.establecimientos (codigo_renipress, nombre, distrito, microred, clave_borrado, activo)
values ('00002301', 'IPRESS SAN SEBASTIAN', 'SAN SEBASTIAN', 'SAN SEBASTIAN', 's123', true)
on conflict (codigo_renipress) do nothing;

-- ============================================================================
-- 3. FUNCIONES AUXILIARES DE SEGURIDAD (SECURITY DEFINER)
-- ============================================================================

create or replace function public.current_user_rol()
returns text
language sql
stable
security definer
set search_path = public
as $$
  select rol from public.perfiles where id = auth.uid() and activo = true limit 1;
$$;

create or replace function public.current_user_eess_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select eess_id from public.perfiles where id = auth.uid() and activo = true limit 1;
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select rol = 'admin' from public.perfiles where id = auth.uid() and activo = true limit 1), false);
$$;

-- ============================================================================
-- 4. POLÍTICAS ROW LEVEL SECURITY (RLS)
-- ============================================================================

alter table public.establecimientos enable row level security;
alter table public.perfiles enable row level security;
alter table public.pacientes enable row level security;
alter table public.seguimiento_cred enable row level security;
alter table public.seguimiento_anemia enable row level security;
alter table public.auditoria enable row level security;

-- Establecimientos: todos los autenticados ven su E.E.S.S.; admin ve y edita todos
drop policy if exists "eess_select" on public.establecimientos;
create policy "eess_select" on public.establecimientos
  for select to authenticated
  using (public.is_admin() or id = public.current_user_eess_id());

drop policy if exists "eess_admin_all" on public.establecimientos;
create policy "eess_admin_all" on public.establecimientos
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Perfiles: cada usuario ve su propio perfil; admin ve y gestiona todos
drop policy if exists "perfiles_select" on public.perfiles;
create policy "perfiles_select" on public.perfiles
  for select to authenticated
  using (public.is_admin() or id = auth.uid());

drop policy if exists "perfiles_admin_all" on public.perfiles;
create policy "perfiles_admin_all" on public.perfiles
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- Pacientes: admin ve y gestiona todos; EESS solo ve/crea/edita los suyos
drop policy if exists "pacientes_select" on public.pacientes;
create policy "pacientes_select" on public.pacientes
  for select to authenticated
  using (public.is_admin() or eess_id = public.current_user_eess_id());

drop policy if exists "pacientes_insert" on public.pacientes;
create policy "pacientes_insert" on public.pacientes
  for insert to authenticated
  with check (public.is_admin() or eess_id = public.current_user_eess_id());

drop policy if exists "pacientes_update" on public.pacientes;
create policy "pacientes_update" on public.pacientes
  for update to authenticated
  using (public.is_admin() or eess_id = public.current_user_eess_id())
  with check (public.is_admin() or eess_id = public.current_user_eess_id());

drop policy if exists "pacientes_delete" on public.pacientes;
create policy "pacientes_delete" on public.pacientes
  for delete to authenticated
  using (public.is_admin());

-- Seguimiento CRED: admin o dueño del paciente
drop policy if exists "seg_cred_select" on public.seguimiento_cred;
create policy "seg_cred_select" on public.seguimiento_cred
  for select to authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.pacientes p
      where p.id = seguimiento_cred.dni_paciente
        and p.eess_id = public.current_user_eess_id()
    )
  );

drop policy if exists "seg_cred_insert" on public.seguimiento_cred;
create policy "seg_cred_insert" on public.seguimiento_cred
  for insert to authenticated
  with check (
    public.is_admin() or exists (
      select 1 from public.pacientes p
      where p.id = seguimiento_cred.dni_paciente
        and p.eess_id = public.current_user_eess_id()
    )
  );

drop policy if exists "seg_cred_update" on public.seguimiento_cred;
create policy "seg_cred_update" on public.seguimiento_cred
  for update to authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.pacientes p
      where p.id = seguimiento_cred.dni_paciente
        and p.eess_id = public.current_user_eess_id()
    )
  );

drop policy if exists "seg_cred_delete" on public.seguimiento_cred;
create policy "seg_cred_delete" on public.seguimiento_cred
  for delete to authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.pacientes p
      where p.id = seguimiento_cred.dni_paciente
        and p.eess_id = public.current_user_eess_id()
    )
  );

-- Seguimiento Anemia: admin o dueño del paciente
drop policy if exists "seg_anemia_select" on public.seguimiento_anemia;
create policy "seg_anemia_select" on public.seguimiento_anemia
  for select to authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.pacientes p
      where p.id = seguimiento_anemia.dni_paciente
        and p.eess_id = public.current_user_eess_id()
    )
  );

drop policy if exists "seg_anemia_insert" on public.seguimiento_anemia;
create policy "seg_anemia_insert" on public.seguimiento_anemia
  for insert to authenticated
  with check (
    public.is_admin() or exists (
      select 1 from public.pacientes p
      where p.id = seguimiento_anemia.dni_paciente
        and p.eess_id = public.current_user_eess_id()
    )
  );

drop policy if exists "seg_anemia_update" on public.seguimiento_anemia;
create policy "seg_anemia_update" on public.seguimiento_anemia
  for update to authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.pacientes p
      where p.id = seguimiento_anemia.dni_paciente
        and p.eess_id = public.current_user_eess_id()
    )
  );

drop policy if exists "seg_anemia_delete" on public.seguimiento_anemia;
create policy "seg_anemia_delete" on public.seguimiento_anemia
  for delete to authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.pacientes p
      where p.id = seguimiento_anemia.dni_paciente
        and p.eess_id = public.current_user_eess_id()
    )
  );

-- Auditoría: todos pueden insertar sus propias acciones; solo admin lee todo
drop policy if exists "auditoria_insert" on public.auditoria;
create policy "auditoria_insert" on public.auditoria
  for insert to authenticated
  with check (true);

drop policy if exists "auditoria_select" on public.auditoria;
create policy "auditoria_select" on public.auditoria
  for select to authenticated
  using (public.is_admin() or eess_id = public.current_user_eess_id());

-- ============================================================================
-- 5. FUNCIONES RPC (Padrón Único, Transferencia solo Admin y Stats Microred)
-- ============================================================================

-- 5.1 Búsqueda Global de Duplicados por DNI/CNV (avisa si está en otro E.E.S.S.)
create or replace function public.buscar_paciente_global(p_id text)
returns table (
  paciente_id text,
  nombres text,
  hc text,
  eess_id uuid,
  eess_nombre text,
  mismo_eess boolean
)
language sql
stable
security definer
set search_path = public
as $$
  select
    p.id as paciente_id,
    p.nombres,
    p.hc,
    e.id as eess_id,
    e.nombre as eess_nombre,
    (p.eess_id = public.current_user_eess_id()) as mismo_eess
  from public.pacientes p
  join public.establecimientos e on e.id = p.eess_id
  where upper(trim(p.id)) = upper(trim(p_id))
  limit 1;
$$;

-- 5.2 Transferir paciente entre E.E.S.S. (SOLO ADMINISTRADOR)
create or replace function public.transferir_paciente_admin(
  p_dni text,
  p_nuevo_eess_id uuid,
  p_motivo text default 'Transferencia aprobada por Administrador'
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_old_eess_id uuid;
  v_nombres text;
  v_usuario text;
begin
  if not public.is_admin() then
    raise exception 'Acceso denegado: solo el Administrador puede transferir pacientes entre establecimientos.';
  end if;

  select eess_id, nombres into v_old_eess_id, v_nombres
  from public.pacientes
  where id = p_dni;

  if v_old_eess_id is null then
    raise exception 'Paciente con DNI/CNV % no encontrado.', p_dni;
  end if;

  if v_old_eess_id = p_nuevo_eess_id then
    return jsonb_build_object('ok', true, 'mensaje', 'El paciente ya pertenece a ese establecimiento.');
  end if;

  update public.pacientes
  set eess_id = p_nuevo_eess_id, updated_at = now()
  where id = p_dni;

  select coalesce(usuario, 'admin') into v_usuario from public.perfiles where id = auth.uid();

  insert into public.auditoria (accion, tabla, registro_id, eess_id, usuario, detalle)
  values (
    'TRANSFER_PACIENTE',
    'pacientes',
    p_dni,
    p_nuevo_eess_id,
    coalesce(v_usuario, 'admin'),
    jsonb_build_object(
      'nombres', v_nombres,
      'eess_origen', v_old_eess_id,
      'eess_destino', p_nuevo_eess_id,
      'motivo', p_motivo
    )
  );

  return jsonb_build_object('ok', true, 'mensaje', 'Paciente transferido correctamente.');
end;
$$;

-- 5.3 Resumen Comparativo por E.E.S.S. (para el Panel Admin)
create or replace function public.resumen_microred()
returns table (
  eess_id uuid,
  codigo_renipress text,
  nombre text,
  distrito text,
  activo boolean,
  total_pacientes bigint,
  total_termino bigint,
  total_bpn bigint,
  total_controles_cred bigint,
  total_anemia_si bigint
)
language sql
stable
security definer
set search_path = public
as $$
  select
    e.id as eess_id,
    e.codigo_renipress,
    e.nombre,
    e.distrito,
    e.activo,
    count(distinct p.id) as total_pacientes,
    count(distinct p.id) filter (where p.tipo_seguimiento = 'termino') as total_termino,
    count(distinct p.id) filter (where p.tipo_seguimiento = 'bpn') as total_bpn,
    count(distinct sc.id) filter (where sc.fecha_realizada is not null) as total_controles_cred,
    count(distinct sa.dni_paciente) filter (where sa.actividad = 'DX ANEMIA DEFINITIVO' and upper(sa.valor) like '%SI%') as total_anemia_si
  from public.establecimientos e
  left join public.pacientes p on p.eess_id = e.id
  left join public.seguimiento_cred sc on sc.dni_paciente = p.id
  left join public.seguimiento_anemia sa on sa.dni_paciente = p.id
  where public.is_admin() or e.id = public.current_user_eess_id()
  group by e.id, e.codigo_renipress, e.nombre, e.distrito, e.activo
  order by e.nombre;
$$;

-- 5.4 Vincular usuarios iniciales (ejecutar DESPUÉS de crear admin y sansebastian en Authentication -> Users)
-- Ejemplo:
-- select public.vincular_perfil_inicial('admin@cred.local', 'admin', 'Administrador Microred', 'admin', null);
-- select public.vincular_perfil_inicial('sansebastian@cred.local', 'sansebastian', 'IPRESS San Sebastián', 'eess', (select id from public.establecimientos where codigo_renipress = '00002649'));
create or replace function public.vincular_perfil_inicial(
  p_email text,
  p_usuario text,
  p_nombre_mostrar text,
  p_rol text,
  p_eess_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid;
begin
  select id into v_uid from auth.users where lower(email) = lower(p_email) limit 1;
  if v_uid is null then
    raise exception 'No se encontró ningún usuario en auth.users con el correo %', p_email;
  end if;

  insert into public.perfiles (id, eess_id, usuario, nombre_mostrar, rol, activo)
  values (v_uid, p_eess_id, lower(trim(p_usuario)), p_nombre_mostrar, p_rol, true)
  on conflict (id) do update
    set eess_id = excluded.eess_id,
        usuario = excluded.usuario,
        nombre_mostrar = excluded.nombre_mostrar,
        rol = excluded.rol,
        activo = true;

  return jsonb_build_object('ok', true, 'uid', v_uid, 'usuario', p_usuario);
end;
$$;

-- ============================================================================
-- 6. TABLA DE ANTROPOMETRÍA (Curva de Crecimiento: Peso y Talla)
-- ============================================================================
create table if not exists public.antropometria (
  id uuid primary key default gen_random_uuid(),
  dni_paciente text not null references public.pacientes(id) on delete cascade,
  eess_atencion_id uuid references public.establecimientos(id) on delete set null,
  fecha date not null,
  peso_kg numeric(6,3),
  talla_cm numeric(6,2),
  observacion text default '',
  registrado_por text default '',
  created_at timestamptz not null default now(),
  unique (dni_paciente, fecha)
);

create index if not exists idx_antropometria_paciente on public.antropometria(dni_paciente);
alter table public.antropometria enable row level security;

drop policy if exists "antropometria_select" on public.antropometria;
create policy "antropometria_select" on public.antropometria
  for select to authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.pacientes p
      where p.id = antropometria.dni_paciente
        and p.eess_id = public.current_user_eess_id()
    )
  );

drop policy if exists "antropometria_insert" on public.antropometria;
create policy "antropometria_insert" on public.antropometria
  for insert to authenticated
  with check (
    public.is_admin() or exists (
      select 1 from public.pacientes p
      where p.id = antropometria.dni_paciente
        and p.eess_id = public.current_user_eess_id()
    )
  );

drop policy if exists "antropometria_update" on public.antropometria;
create policy "antropometria_update" on public.antropometria
  for update to authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.pacientes p
      where p.id = antropometria.dni_paciente
        and p.eess_id = public.current_user_eess_id()
    )
  );

drop policy if exists "antropometria_delete" on public.antropometria;
create policy "antropometria_delete" on public.antropometria
  for delete to authenticated
  using (
    public.is_admin() or exists (
      select 1 from public.pacientes p
      where p.id = antropometria.dni_paciente
        and p.eess_id = public.current_user_eess_id()
    )
  );

-- ============================================================================
-- 7. PERMISOS EXPLÍCITOS DE ESQUEMA Y TABLAS (Requerido en proyectos nuevos)
-- ============================================================================
grant usage on schema public to anon, authenticated, service_role;
grant all privileges on all tables in schema public to service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all privileges on all sequences in schema public to service_role, authenticated;
grant execute on all functions in schema public to authenticated, service_role;

-- ============================================================================
-- 8. SUPABASE REALTIME (Actualización automática entre PCs)
-- ============================================================================
do $$
begin
  begin
    alter publication supabase_realtime add table public.pacientes;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.seguimiento_cred;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.seguimiento_anemia;
  exception when duplicate_object then null;
  end;
  begin
    alter publication supabase_realtime add table public.antropometria;
  exception when duplicate_object then null;
  end;
end $$;
