# Guía Paso a Paso: Poner en Marcha CRED Multi-Red con Supabase

Todo el código y los archivos SQL ya están listos dentro de `seguimiento-cred-supabase/`. Sigue estos **6 pasos sencillos** para activarlo en tiempo real:

## Paso 1: Crear tu Proyecto en Supabase (1 min)
1. Ingresa a [supabase.com](https://supabase.com) y pulsa **New Project**.
2. Ponle un nombre (ej. `cred-microred`), define una contraseña fuerte de base de datos y elige la región más cercana (ej. `South America (São Paulo)`).
3. Espera ~1 minuto a que termine de inicializarse.

## Paso 2: Ejecutar el SQL de Tablas, Seguridad RLS y RPCs (1 min)
1. En el menú izquierdo de Supabase, ve a **SQL Editor** → **New query**.
2. Abre el archivo [supabase_schema.sql](file:///e:/Otros/cred/seguimiento-cred-supabase/supabase_schema.sql), copia **todo** su contenido, pégalo en el editor y pulsa **Run**.
3. Esto creará automáticamente las tablas (`establecimientos`, `perfiles`, `pacientes`, `seguimiento_cred`, `seguimiento_anemia`, `auditoria`), las políticas de seguridad RLS y el primer establecimiento **`IPRESS SAN SEBASTIAN`**.

## Paso 3: Crear tus 2 Usuarios Iniciales (`admin` y `sansebastian`) (1 min)
1. En Supabase ve a **Authentication** → **Users** → **Add user** → **Create new user**.
2. Crea el usuario **Administrador**:
   * **Email**: `admin@cred.local`
   * **Password**: *(elige tu contraseña, mín. 6 caracteres)*
   * Marca **Auto Confirm User** ✅.
3. Crea el usuario de **San Sebastián**:
   * **Email**: `sansebastian@cred.local`
   * **Password**: *(elige tu contraseña, mín. 6 caracteres)*
   * Marca **Auto Confirm User** ✅.
4. Ve a **SQL Editor** → **New query** y ejecuta:
```sql
select public.vincular_perfil_inicial(
  'admin@cred.local', 'admin', 'Administrador Microred', 'admin', null
);

select public.vincular_perfil_inicial(
  'sansebastian@cred.local', 'sansebastian', 'IPRESS San Sebastián', 'eess',
  (select id from public.establecimientos where codigo_renipress = '00002301')
);
```

## Paso 4: Conectar la Web con tus Llaves de Supabase (30 seg)
1. En Supabase ve a **Project Settings** → **API** (o **API Keys**).
2. Copia:
   * **Project URL** (`https://xxxx.supabase.co`)
   * **anon public key** (`eyJ...`)
3. Pégalos en [js/config.js](file:///e:/Otros/cred/seguimiento-cred-supabase/js/config.js).
   > **Seguridad:** la `anon key` SÍ es segura en GitHub porque las políticas RLS protegen los datos. **Nunca** pongas la `service_role key` en `config.js`.

## Paso 5: Migrar tus Datos Reales desde Google Sheets (1 min)
1. Abre [migrar_sheets_a_supabase.py](file:///e:/Otros/cred/seguimiento-cred-supabase/migrar_sheets_a_supabase.py).
2. Pega temporalmente tu `SUPABASE_URL` y tu **`service_role key`** (o pásalas por variables de entorno).
3. Ejecuta:
```powershell
python e:\Otros\cred\seguimiento-cred-supabase\migrar_sheets_a_supabase.py
```
4. **Borra la `service_role key`** del script después de migrar antes de subir a GitHub.

## Paso 6 (Opcional): Desplegar la Edge Function para crear los otros 5 E.E.S.S. en 1 clic
El Panel Administrador ya incluye el formulario **➕ Nuevo Establecimiento**.
* **Si despliegas** [supabase/functions/admin-create-eess/index.ts](file:///e:/Otros/cred/seguimiento-cred-supabase/supabase/functions/admin-create-eess/index.ts) con `supabase functions deploy admin-create-eess`, el botón crea el establecimiento **y** su usuario/contraseña automáticamente en 1 clic.
* **Si no la despliegas aún**, el formulario igual registra el establecimiento y te muestra en pantalla el comando SQL exacto para vincular su usuario en 10 segundos.

## Iniciar Sesión en la Web
Abre [index.html](file:///e:/Otros/cred/seguimiento-cred-supabase/index.html) (o súbela a **GitHub Pages**):
* Como Administrador: usuario **`admin`** + tu contraseña.
* Como San Sebastián: usuario **`sansebastian`** + tu contraseña.
