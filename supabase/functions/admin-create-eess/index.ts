// Edge Function de Supabase: admin-create-eess
// Permite al usuario con rol 'admin' crear un nuevo establecimiento (E.E.S.S.)
// y su usuario/contraseña de acceso de forma 100% segura usando SERVICE_ROLE_KEY.
//
// Despliegue (opcional, si usas Supabase CLI):
//   supabase functions deploy admin-create-eess
//
// También puedes crear usuarios manualmente desde el panel de Supabase
// (Authentication -> Users -> Add user) + vincular_perfil_inicial() si prefieres.

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return new Response(JSON.stringify({ error: "No autorizado" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Verificar que quien llama es un usuario autenticado con rol 'admin'
    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await callerClient.auth.getUser();
    if (userErr || !userData?.user) {
      return new Response(JSON.stringify({ error: "Sesión inválida" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: perfil } = await adminClient
      .from("perfiles")
      .select("rol, usuario")
      .eq("id", userData.user.id)
      .single();

    if (!perfil || perfil.rol !== "admin") {
      return new Response(JSON.stringify({ error: "Solo el Administrador puede realizar esta acción" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const body = await req.json();
    const {
      action = "create_eess",
      codigo_renipress,
      nombre,
      distrito = "SAN SEBASTIAN",
      microred = "SAN SEBASTIAN",
      clave_borrado = "s123",
      usuario,
      password,
      user_id,
    } = body;

    if (action === "reset_password") {
      if (!user_id || !password || password.length < 6) {
        return new Response(JSON.stringify({ error: "Se requiere user_id y contraseña (mínimo 6 caracteres)" }), {
          status: 400,
          headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const { error: resetErr } = await adminClient.auth.admin.updateUserById(user_id, { password });
      if (resetErr) throw resetErr;
      return new Response(JSON.stringify({ ok: true, mensaje: "Contraseña actualizada" }), {
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Crear nuevo E.E.S.S. + Usuario Auth + Perfil
    if (!codigo_renipress || !nombre || !usuario || !password) {
      return new Response(JSON.stringify({ error: "Completa código RENIPRESS, nombre, usuario y contraseña" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    if (String(password).length < 6) {
      return new Response(JSON.stringify({ error: "La contraseña debe tener al menos 6 caracteres" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const cleanUser = String(usuario).toLowerCase().trim().replace(/[^a-z0-9._-]/g, "");
    const internalEmail = `${cleanUser}@cred.local`;

    // 1. Insertar establecimiento
    const { data: eess, error: eessErr } = await adminClient
      .from("establecimientos")
      .insert({
        codigo_renipress: String(codigo_renipress).trim(),
        nombre: String(nombre).toUpperCase().trim(),
        distrito: String(distrito).toUpperCase().trim(),
        microred: String(microred).toUpperCase().trim(),
        clave_borrado: String(clave_borrado || "s123").trim(),
        activo: true,
      })
      .select()
      .single();
    if (eessErr) throw eessErr;

    // 2. Crear usuario en Supabase Auth
    const { data: newAuth, error: authErr } = await adminClient.auth.admin.createUser({
      email: internalEmail,
      password: String(password),
      email_confirm: true,
    });
    if (authErr) {
      // Revertir creación de E.E.S.S. si falla el usuario
      await adminClient.from("establecimientos").delete().eq("id", eess.id);
      throw authErr;
    }

    // 3. Crear perfil vinculado
    const { error: perfErr } = await adminClient.from("perfiles").insert({
      id: newAuth.user.id,
      eess_id: eess.id,
      usuario: cleanUser,
      nombre_mostrar: eess.nombre,
      rol: "eess",
      activo: true,
    });
    if (perfErr) throw perfErr;

    // 4. Registrar auditoría
    await adminClient.from("auditoria").insert({
      accion: "CREATE_EESS",
      tabla: "establecimientos",
      registro_id: eess.id,
      eess_id: eess.id,
      usuario: perfil.usuario,
      detalle: { nombre: eess.nombre, codigo_renipress: eess.codigo_renipress, usuario_creado: cleanUser },
    });

    return new Response(JSON.stringify({ ok: true, eess, usuario: cleanUser }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: err?.message || String(err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
