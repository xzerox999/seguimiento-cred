-- ============================================================================
-- MIGRACIÓN A 3 NIVELES: SUPER ADMIN -> MICRORED -> ESTABLECIMIENTO (E.E.S.S.)
-- Idempotente y 100% segura: conserva todos tus pacientes, controles y E.E.S.S.
-- ============================================================================
-- INSTRUCCIONES:
-- 1. Abre Supabase -> SQL Editor -> New query
-- 2. Pega todo este archivo y presiona "Run"
-- ============================================================================

-- 1. Crear tabla de Microredes
create table if not exists public.microredes (
  id uuid primary key default gen_random_uuid(),
  codigo text unique not null,
  nombre text not null,
  red_salud text not null default 'RED CUSCO SUR',
  activo boolean not null default true,
  created_at timestamptz not null default now()
);

-- 2. Crear microred inicial "MICRORED CUSCO"
insert into public.microredes (codigo, nombre, red_salud, activo)
values ('MR-CUSCO', 'MICRORED CUSCO', 'RED CUSCO SUR', true)
on conflict (codigo) do nothing;

-- 3. Agregar columna microred_id a establecimientos y perfiles
alter table public.establecimientos
  add column if not exists microred_id uuid references public.microredes(id) on delete restrict;

alter table public.perfiles
  add column if not exists microred_id uuid references public.microredes(id) on delete set null;

create index if not exists idx_eess_microred on public.establecimientos(microred_id);
create index if not exists idx_perfiles_microred on public.perfiles(microred_id);

-- 4. Asignar todos los establecimientos actuales sin microred a MICRORED CUSCO
update public.establecimientos
set microred_id = (select id from public.microredes where codigo = 'MR-CUSCO' limit 1),
    microred = 'MICRORED CUSCO'
where microred_id is null;

-- 5. Ampliar CHECK de roles en perfiles para incluir 'microred'
do $$
declare
  v_cname text;
begin
  select conname into v_cname
  from pg_constraint
  where conrelid = 'public.perfiles'::regclass
    and contype = 'c'
    and pg_get_constraintdef(oid) ilike '%rol%';
  if v_cname is not null then
    execute format('alter table public.perfiles drop constraint %I', v_cname);
  end if;
end $$;

alter table public.perfiles
  add constraint perfiles_rol_check check (rol in ('admin', 'microred', 'eess'));

-- Sincronizar microred_id en perfiles EESS existentes
update public.perfiles p
set microred_id = e.microred_id
from public.establecimientos e
where p.eess_id = e.id and p.microred_id is null;

-- ============================================================================
-- 6. FUNCIONES DE SEGURIDAD (SECURITY DEFINER) PARA 3 NIVELES
-- ============================================================================

create or replace function public.current_user_microred_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    p.microred_id,
    (select e.microred_id from public.establecimientos e where e.id = p.eess_id limit 1)
  )
  from public.perfiles p
  where p.id = auth.uid() and p.activo = true
  limit 1;
$$;

create or replace function public.is_microred_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select coalesce((select rol = 'microred' from public.perfiles where id = auth.uid() and activo = true limit 1), false);
$$;

create or replace function public.can_access_eess(target_eess_id uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select
    public.is_admin()
    or (
      public.is_microred_admin()
      and exists (
        select 1 from public.establecimientos e
        where e.id = target_eess_id
          and e.microred_id = public.current_user_microred_id()
      )
    )
    or (target_eess_id = public.current_user_eess_id());
$$;

-- ============================================================================
-- 7. POLÍTICAS RLS ACTUALIZADAS PARA 3 NIVELES
-- ============================================================================

alter table public.microredes enable row level security;

-- 7.1 Microredes: Admin gestiona todas; microred/eess leen solo la suya
drop policy if exists "microredes_select" on public.microredes;
create policy "microredes_select" on public.microredes
  for select to authenticated
  using (public.is_admin() or id = public.current_user_microred_id());

drop policy if exists "microredes_admin_all" on public.microredes;
create policy "microredes_admin_all" on public.microredes
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 7.2 Establecimientos: Admin ve/edita todos; Microred ve/crea/edita los suyos; EESS ve el suyo
drop policy if exists "eess_select" on public.establecimientos;
create policy "eess_select" on public.establecimientos
  for select to authenticated
  using (public.can_access_eess(id));

drop policy if exists "eess_admin_all" on public.establecimientos;
create policy "eess_admin_all" on public.establecimientos
  for all to authenticated
  using (
    public.is_admin()
    or (public.is_microred_admin() and microred_id = public.current_user_microred_id())
  )
  with check (
    public.is_admin()
    or (public.is_microred_admin() and microred_id = public.current_user_microred_id())
  );

-- 7.3 Perfiles: Admin ve todos; Microred ve su perfil y perfiles EESS de su microred; EESS solo su perfil
drop policy if exists "perfiles_select" on public.perfiles;
create policy "perfiles_select" on public.perfiles
  for select to authenticated
  using (
    public.is_admin()
    or id = auth.uid()
    or (
      public.is_microred_admin()
      and rol = 'eess'
      and public.can_access_eess(eess_id)
    )
  );

drop policy if exists "perfiles_admin_all" on public.perfiles;
create policy "perfiles_admin_all" on public.perfiles
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());

-- 7.4 Sectores: todos leen los de sus E.E.S.S. permitidos; Admin y Microred gestionan sus E.E.S.S.
drop policy if exists "sectores_select" on public.sectores;
create policy "sectores_select" on public.sectores
  for select to authenticated
  using (public.can_access_eess(eess_id));

drop policy if exists "sectores_admin_all" on public.sectores;
create policy "sectores_admin_all" on public.sectores
  for all to authenticated
  using (
    public.is_admin()
    or (public.is_microred_admin() and public.can_access_eess(eess_id))
  )
  with check (
    public.is_admin()
    or (public.is_microred_admin() and public.can_access_eess(eess_id))
  );

-- 7.5 Pacientes
drop policy if exists "pacientes_select" on public.pacientes;
create policy "pacientes_select" on public.pacientes
  for select to authenticated
  using (public.can_access_eess(eess_id));

drop policy if exists "pacientes_insert" on public.pacientes;
create policy "pacientes_insert" on public.pacientes
  for insert to authenticated
  with check (public.can_access_eess(eess_id));

drop policy if exists "pacientes_update" on public.pacientes;
create policy "pacientes_update" on public.pacientes
  for update to authenticated
  using (public.can_access_eess(eess_id))
  with check (public.can_access_eess(eess_id));

drop policy if exists "pacientes_delete" on public.pacientes;
create policy "pacientes_delete" on public.pacientes
  for delete to authenticated
  using (public.is_admin() or (public.is_microred_admin() and public.can_access_eess(eess_id)));

-- 7.6 Seguimiento CRED
drop policy if exists "seg_cred_select" on public.seguimiento_cred;
create policy "seg_cred_select" on public.seguimiento_cred
  for select to authenticated
  using (exists (select 1 from public.pacientes p where p.id = seguimiento_cred.dni_paciente and public.can_access_eess(p.eess_id)));

drop policy if exists "seg_cred_insert" on public.seguimiento_cred;
create policy "seg_cred_insert" on public.seguimiento_cred
  for insert to authenticated
  with check (exists (select 1 from public.pacientes p where p.id = seguimiento_cred.dni_paciente and public.can_access_eess(p.eess_id)));

drop policy if exists "seg_cred_update" on public.seguimiento_cred;
create policy "seg_cred_update" on public.seguimiento_cred
  for update to authenticated
  using (exists (select 1 from public.pacientes p where p.id = seguimiento_cred.dni_paciente and public.can_access_eess(p.eess_id)));

drop policy if exists "seg_cred_delete" on public.seguimiento_cred;
create policy "seg_cred_delete" on public.seguimiento_cred
  for delete to authenticated
  using (exists (select 1 from public.pacientes p where p.id = seguimiento_cred.dni_paciente and public.can_access_eess(p.eess_id)));

-- 7.7 Seguimiento Anemia
drop policy if exists "seg_anemia_select" on public.seguimiento_anemia;
create policy "seg_anemia_select" on public.seguimiento_anemia
  for select to authenticated
  using (exists (select 1 from public.pacientes p where p.id = seguimiento_anemia.dni_paciente and public.can_access_eess(p.eess_id)));

drop policy if exists "seg_anemia_insert" on public.seguimiento_anemia;
create policy "seg_anemia_insert" on public.seguimiento_anemia
  for insert to authenticated
  with check (exists (select 1 from public.pacientes p where p.id = seguimiento_anemia.dni_paciente and public.can_access_eess(p.eess_id)));

drop policy if exists "seg_anemia_update" on public.seguimiento_anemia;
create policy "seg_anemia_update" on public.seguimiento_anemia
  for update to authenticated
  using (exists (select 1 from public.pacientes p where p.id = seguimiento_anemia.dni_paciente and public.can_access_eess(p.eess_id)));

drop policy if exists "seg_anemia_delete" on public.seguimiento_anemia;
create policy "seg_anemia_delete" on public.seguimiento_anemia
  for delete to authenticated
  using (exists (select 1 from public.pacientes p where p.id = seguimiento_anemia.dni_paciente and public.can_access_eess(p.eess_id)));

-- 7.8 Antropometría (si existe)
do $$
begin
  if to_regclass('public.antropometria') is not null then
    execute 'drop policy if exists "antropometria_select" on public.antropometria';
    execute 'create policy "antropometria_select" on public.antropometria for select to authenticated using (exists (select 1 from public.pacientes p where p.id = antropometria.dni_paciente and public.can_access_eess(p.eess_id)))';
    execute 'drop policy if exists "antropometria_insert" on public.antropometria';
    execute 'create policy "antropometria_insert" on public.antropometria for insert to authenticated with check (exists (select 1 from public.pacientes p where p.id = antropometria.dni_paciente and public.can_access_eess(p.eess_id)))';
    execute 'drop policy if exists "antropometria_update" on public.antropometria';
    execute 'create policy "antropometria_update" on public.antropometria for update to authenticated using (exists (select 1 from public.pacientes p where p.id = antropometria.dni_paciente and public.can_access_eess(p.eess_id)))';
    execute 'drop policy if exists "antropometria_delete" on public.antropometria';
    execute 'create policy "antropometria_delete" on public.antropometria for delete to authenticated using (exists (select 1 from public.pacientes p where p.id = antropometria.dni_paciente and public.can_access_eess(p.eess_id)))';
  end if;
end $$;

-- 7.9 Auditoría
drop policy if exists "auditoria_select" on public.auditoria;
create policy "auditoria_select" on public.auditoria
  for select to authenticated
  using (public.is_admin() or public.can_access_eess(eess_id));

-- ============================================================================
-- 8. FUNCIONES RPC ACTUALIZADAS (Resumen y Transferencias)
-- ============================================================================

-- 8.1 Resumen comparativo por E.E.S.S. (con nombre de Microred y filtrado automático)
drop function if exists public.resumen_microred();
create or replace function public.resumen_microred()
returns table (
  eess_id uuid,
  microred_id uuid,
  microred_nombre text,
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
    e.microred_id,
    coalesce(m.nombre, e.microred, 'SIN MICRORED') as microred_nombre,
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
  left join public.microredes m on m.id = e.microred_id
  left join public.pacientes p on p.eess_id = e.id
  left join public.seguimiento_cred sc on sc.dni_paciente = p.id
  left join public.seguimiento_anemia sa on sa.dni_paciente = p.id
  where public.can_access_eess(e.id)
  group by e.id, e.microred_id, m.nombre, e.microred, e.codigo_renipress, e.nombre, e.distrito, e.activo
  order by coalesce(m.nombre, e.microred, ''), e.nombre;
$$;

-- 8.2 Transferencia: Super Admin (global) o Encargado de Microred (dentro de su propia microred)
create or replace function public.transferir_paciente_admin(
  p_dni text,
  p_nuevo_eess_id uuid,
  p_motivo text default 'Transferencia aprobada'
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
  if not (public.is_admin() or public.is_microred_admin()) then
    raise exception 'Acceso denegado: solo el Administrador o Encargado de Microred puede transferir pacientes.';
  end if;

  select eess_id, nombres into v_old_eess_id, v_nombres
  from public.pacientes
  where id = p_dni;

  if v_old_eess_id is null then
    raise exception 'Paciente con DNI/CNV % no encontrado.', p_dni;
  end if;

  -- Si es encargado de microred, ambos E.E.S.S. (origen y destino) deben pertenecer a su microred
  if public.is_microred_admin() and not public.is_admin() then
    if not (public.can_access_eess(v_old_eess_id) and public.can_access_eess(p_nuevo_eess_id)) then
      raise exception 'Solo puedes transferir pacientes entre establecimientos de tu propia Microred.';
    end if;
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

-- ============================================================================
-- 9. PERMISOS EXPLÍCITOS (GRANTS)
-- ============================================================================
grant select, insert, update, delete on table public.microredes to authenticated;
grant execute on function public.current_user_microred_id() to authenticated;
grant execute on function public.is_microred_admin() to authenticated;
grant execute on function public.can_access_eess(uuid) to authenticated;
grant execute on function public.resumen_microred() to authenticated;
grant execute on function public.transferir_paciente_admin(text, uuid, text) to authenticated;
