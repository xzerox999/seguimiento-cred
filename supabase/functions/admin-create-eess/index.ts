// Edge Function de Supabase: admin-create-eess
// Soporta arquitectura de 3 niveles:
//   - rol 'admin'    : crea Microredes (+ usuario encargado), crea E.E.S.S. en cualquier microred y restablece claves
//   - rol 'microred' : crea E.E.S.S. (+ usuario) y restablece claves SOLO dentro de su propia Microred

import { serve } from "https://deno.land/std@0.177.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const jsonRes = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return jsonRes({ error: "No autorizado" }, 401);

    const callerClient = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: userData, error: userErr } = await callerClient.auth.getUser();
    if (userErr || !userData?.user) return jsonRes({ error: "Sesión inválida" }, 401);

    const adminClient = createClient(supabaseUrl, serviceRoleKey);
    const { data: perfil } = await adminClient
      .from("perfiles")
      .select("rol, usuario, microred_id, activo")
      .eq("id", userData.user.id)
      .single();

    if (!perfil || !perfil.activo || !["admin", "microred"].includes(perfil.rol)) {
      return jsonRes({ error: "Solo el Super Administrador o Encargado de Microred puede realizar esta acción" }, 403);
    }

    const isSuperAdmin = perfil.rol === "admin";
    const body = await req.json();
    const action = body.action || "create_eess";

    // ==================== 1. RESTABLECER CONTRASEÑA ====================
    if (action === "reset_password") {
      const { user_id, password } = body;
      if (!user_id || !password || String(password).length < 6) {
        return jsonRes({ error: "Se requiere user_id y contraseña (mínimo 6 caracteres)" }, 400);
      }
      if (!isSuperAdmin) {
        // Verificar que el usuario objetivo pertenece a la misma microred y es rol 'eess'
        const { data: targetPerf } = await adminClient
          .from("perfiles")
          .select("rol, microred_id, eess_id")
          .eq("id", user_id)
          .single();
        let targetMrId = targetPerf?.microred_id || null;
        if (!targetMrId && targetPerf?.eess_id) {
          const { data: targetEess } = await adminClient
            .from("establecimientos")
            .select("microred_id")
            .eq("id", targetPerf.eess_id)
            .single();
          targetMrId = targetEess?.microred_id || null;
        }
        if (!targetPerf || targetPerf.rol !== "eess" || targetMrId !== perfil.microred_id) {
          return jsonRes({ error: "Solo puedes restablecer contraseñas de establecimientos de tu propia Microred." }, 403);
        }
      }
      const { error: resetErr } = await adminClient.auth.admin.updateUserById(user_id, { password: String(password) });
      if (resetErr) throw resetErr;
      return jsonRes({ ok: true, mensaje: "Contraseña actualizada" });
    }

    // ==================== 2. CREAR MICRORED + ENCARGADO (SOLO SUPER ADMIN) ====================
    if (action === "create_microred") {
      if (!isSuperAdmin) {
        return jsonRes({ error: "Solo el Super Administrador puede crear nuevas Microredes." }, 403);
      }
      const { codigo, nombre, red_salud = "RED CUSCO SUR", usuario, password, nombre_encargado } = body;
      if (!codigo || !nombre || !usuario || !password) {
        return jsonRes({ error: "Completa código, nombre de microred, usuario y contraseña" }, 400);
      }
      if (String(password).length < 6) {
        return jsonRes({ error: "La contraseña debe tener al menos 6 caracteres" }, 400);
      }

      const cleanUser = String(usuario).toLowerCase().trim().replace(/[^a-z0-9._-]/g, "");
      const internalEmail = `${cleanUser}@cred.local`;

      const { data: mr, error: mrErr } = await adminClient
        .from("microredes")
        .insert({
          codigo: String(codigo).toUpperCase().trim(),
          nombre: String(nombre).toUpperCase().trim(),
          red_salud: String(red_salud || "RED CUSCO SUR").toUpperCase().trim(),
          activo: true,
        })
        .select()
        .single();
      if (mrErr) throw mrErr;

      const { data: newAuth, error: authErr } = await adminClient.auth.admin.createUser({
        email: internalEmail,
        password: String(password),
        email_confirm: true,
      });
      if (authErr) {
        await adminClient.from("microredes").delete().eq("id", mr.id);
        throw authErr;
      }

      const { error: perfErr } = await adminClient.from("perfiles").insert({
        id: newAuth.user.id,
        eess_id: null,
        microred_id: mr.id,
        usuario: cleanUser,
        nombre_mostrar: String(nombre_encargado || `ENCARGADO ${mr.nombre}`).trim(),
        rol: "microred",
        activo: true,
      });
      if (perfErr) throw perfErr;

      await adminClient.from("auditoria").insert({
        accion: "CREATE_MICRORED",
        tabla: "microredes",
        registro_id: mr.id,
        eess_id: null,
        usuario: perfil.usuario,
        detalle: { codigo: mr.codigo, nombre: mr.nombre, usuario_creado: cleanUser },
      });

      return jsonRes({ ok: true, microred: mr, usuario: cleanUser });
    }

    // ==================== 3. CREAR E.E.S.S. + USUARIO (ADMIN O MICRORED) ====================
    const {
      codigo_renipress,
      nombre,
      distrito = "SAN SEBASTIAN",
      microred = "MICRORED CUSCO",
      microred_id: requestedMrId,
      clave_borrado = "s123",
      usuario,
      password,
    } = body;

    if (!codigo_renipress || !nombre || !usuario || !password) {
      return jsonRes({ error: "Completa código RENIPRESS, nombre, usuario y contraseña" }, 400);
    }
    if (String(password).length < 6) {
      return jsonRes({ error: "La contraseña debe tener al menos 6 caracteres" }, 400);
    }

    // El servidor decide el microred_id final: si es 'microred', SIEMPRE fuerza el suyo
    let finalMrId = isSuperAdmin ? (requestedMrId || null) : perfil.microred_id;
    let finalMrName = String(microred || "MICRORED CUSCO").toUpperCase().trim();

    if (finalMrId) {
      const { data: mrRow } = await adminClient.from("microredes").select("id, nombre").eq("id", finalMrId).single();
      if (mrRow) finalMrName = mrRow.nombre;
    } else if (isSuperAdmin) {
      const { data: firstMr } = await adminClient.from("microredes").select("id, nombre").order("created_at").limit(1).single();
      if (firstMr) {
        finalMrId = firstMr.id;
        finalMrName = firstMr.nombre;
      }
    }

    const cleanUser = String(usuario).toLowerCase().trim().replace(/[^a-z0-9._-]/g, "");
    const internalEmail = `${cleanUser}@cred.local`;

    const { data: eess, error: eessErr } = await adminClient
      .from("establecimientos")
      .insert({
        codigo_renipress: String(codigo_renipress).trim(),
        nombre: String(nombre).toUpperCase().trim(),
        distrito: String(distrito).toUpperCase().trim(),
        microred: finalMrName,
        microred_id: finalMrId,
        clave_borrado: String(clave_borrado || "s123").trim(),
        activo: true,
      })
      .select()
      .single();
    if (eessErr) throw eessErr;

    const { data: newAuth, error: authErr } = await adminClient.auth.admin.createUser({
      email: internalEmail,
      password: String(password),
      email_confirm: true,
    });
    if (authErr) {
      await adminClient.from("establecimientos").delete().eq("id", eess.id);
      throw authErr;
    }

    const { error: perfErr } = await adminClient.from("perfiles").insert({
      id: newAuth.user.id,
      eess_id: eess.id,
      microred_id: finalMrId,
      usuario: cleanUser,
      nombre_mostrar: eess.nombre,
      rol: "eess",
      activo: true,
    });
    if (perfErr) throw perfErr;

    await adminClient.from("auditoria").insert({
      accion: "CREATE_EESS",
      tabla: "establecimientos",
      registro_id: eess.id,
      eess_id: eess.id,
      usuario: perfil.usuario,
      detalle: {
        nombre: eess.nombre,
        codigo_renipress: eess.codigo_renipress,
        microred: finalMrName,
        usuario_creado: cleanUser,
      },
    });

    return jsonRes({ ok: true, eess, usuario: cleanUser });
  } catch (err) {
    return jsonRes({ error: err?.message || String(err) }, 500);
  }
});
