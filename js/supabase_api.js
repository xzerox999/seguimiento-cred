/**
 * CAPA DE DATOS Y AUTENTICACIÓN — SUPABASE (PostgreSQL + Auth + RLS)
 * Reemplaza por completo a Google Apps Script con consultas en tiempo real (<150ms).
 */
const SupaApi = {
  client: null,
  session: null,
  perfil: null,
  eess: null,
  allEess: [],

  isConfigured() {
    const cfg = window.SUPABASE_CONFIG || {};
    return !!(
      cfg.url &&
      cfg.anonKey &&
      !cfg.url.includes("PEGA_AQUI") &&
      !cfg.anonKey.includes("PEGA_AQUI")
    );
  },

  initClient() {
    if (!this.isConfigured()) return false;
    if (!this.client) {
      this.client = window.supabase.createClient(
        window.SUPABASE_CONFIG.url,
        window.SUPABASE_CONFIG.anonKey
      );
    }
    return true;
  },

  toInternalEmail(usuario) {
    const clean = String(usuario || "").toLowerCase().trim();
    if (clean.includes("@")) return clean;
    const domain = window.SUPABASE_CONFIG?.emailDomain || "cred.local";
    return `${clean}@${domain}`;
  },

  // ==================== AUTENTICACIÓN ====================
  async restoreSession() {
    if (!this.initClient()) return null;
    const { data, error } = await this.client.auth.getSession();
    if (error || !data?.session) return null;
    this.session = data.session;
    return await this.loadUserProfile();
  },

  async signIn(usuario, password) {
    if (!this.initClient()) {
      throw new Error("Supabase no está configurado. Revisa js/config.js.");
    }
    const email = this.toInternalEmail(usuario);
    const { data, error } = await this.client.auth.signInWithPassword({ email, password });
    if (error) {
      throw new Error("Usuario o contraseña incorrectos.");
    }
    this.session = data.session;
    return await this.loadUserProfile();
  },

  async signOut() {
    if (this.client) {
      await this.client.auth.signOut();
    }
    this.session = null;
    this.perfil = null;
    this.eess = null;
    this.allEess = [];
    this.allMicroredes = [];
    this.allSectores = [];
  },

  allMicroredes: [],

  async loadUserProfile() {
    const uid = this.session?.user?.id;
    if (!uid) return null;

    let { data: perfil, error } = await this.client
      .from("perfiles")
      .select("id, eess_id, microred_id, usuario, nombre_mostrar, rol, activo")
      .eq("id", uid)
      .single();

    // Respaldo si aún no se ejecutó sql_migracion_microredes.sql
    if (error && /microred_id/i.test(error.message || "")) {
      const legacy = await this.client
        .from("perfiles")
        .select("id, eess_id, usuario, nombre_mostrar, rol, activo")
        .eq("id", uid)
        .single();
      perfil = legacy.data;
      error = legacy.error;
    }

    if (error || !perfil) {
      throw new Error("Tu usuario no tiene un perfil asignado en 'public.perfiles'. Contacta al Administrador.");
    }
    if (!perfil.activo) {
      throw new Error("Tu usuario está desactivado. Contacta al Administrador.");
    }

    this.perfil = perfil;
    await Promise.all([
      this.loadMicroredes(),
      this.loadEstablecimientos(),
      this.loadSectores()
    ]);
    return perfil;
  },

  async loadMicroredes() {
    try {
      const { data, error } = await this.client
        .from("microredes")
        .select("*")
        .order("nombre");
      if (error) {
        if (/microredes/i.test(error.message || "")) {
          this.allMicroredes = [];
          return [];
        }
        throw error;
      }
      this.allMicroredes = data || [];
      return this.allMicroredes;
    } catch (_) {
      this.allMicroredes = [];
      return [];
    }
  },

  getMicroredNameById(id) {
    if (!id) return "";
    const found = (this.allMicroredes || []).find(m => m.id === id);
    return found ? found.nombre : "";
  },

  getCurrentMicrored() {
    const mrId = this.perfil?.microred_id || this.eess?.microred_id;
    return (this.allMicroredes || []).find(m => m.id === mrId) || null;
  },

  allSectores: [],

  async loadSectores() {
    try {
      const { data, error } = await this.client
        .from("sectores")
        .select("*")
        .eq("activo", true)
        .order("nombre");
      if (error) {
        if (/sectores/i.test(error.message || "")) {
          this.allSectores = [];
          return [];
        }
        throw error;
      }
      this.allSectores = data || [];
      return this.allSectores;
    } catch (_) {
      this.allSectores = [];
      return [];
    }
  },

  getSectoresByEess(eessId) {
    if (!eessId) return [];
    return (this.allSectores || []).filter(s => s.eess_id === eessId);
  },

  async addSector(eessId, nombre) {
    const clean = String(nombre || "").toUpperCase().trim();
    if (!eessId || !clean) throw new Error("Selecciona un establecimiento e ingresa un sector.");
    const { data, error } = await this.client
      .from("sectores")
      .insert({ eess_id: eessId, nombre: clean })
      .select()
      .single();
    if (error) throw error;
    await this.loadSectores();
    return data;
  },

  async deleteSector(id) {
    const { error } = await this.client
      .from("sectores")
      .delete()
      .eq("id", id);
    if (error) throw error;
    await this.loadSectores();
  },

  async loadEstablecimientos() {
    const { data, error } = await this.client
      .from("establecimientos")
      .select("*")
      .order("nombre");
    if (!error && data) {
      this.allEess = data;
      this.eess = data.find(e => e.id === this.perfil?.eess_id) || data[0] || null;
    }
    return this.allEess;
  },

  isSuperAdmin() {
    return this.perfil?.rol === "admin";
  },

  isMicroredAdmin() {
    return this.perfil?.rol === "microred";
  },

  canManagePanel() {
    return this.isSuperAdmin() || this.isMicroredAdmin();
  },

  isAdmin() {
    return this.canManagePanel();
  },

  getDeletePassword() {
    return this.eess?.clave_borrado || window.SUPABASE_CONFIG?.defaultDeletePassword || "s123";
  },

  getEessNameById(id) {
    const found = this.allEess.find(e => e.id === id);
    return found ? found.nombre : "Sin E.E.S.S.";
  },

  // ==================== PACIENTES ====================
  async fetchPacientes(eessFilter = "all") {
    let q = this.client.from("pacientes").select("*").order("nombres");
    if (this.isAdmin() && eessFilter && eessFilter !== "all") {
      q = q.eq("eess_id", eessFilter);
    }
    const { data, error } = await q;
    if (error) throw error;
    return data || [];
  },

  async buscarPacienteGlobal(id) {
    const clean = String(id || "").trim();
    if (!clean) return null;
    const { data, error } = await this.client.rpc("buscar_paciente_global", { p_id: clean });
    if (error) {
      console.warn("RPC buscar_paciente_global:", error.message);
      return null;
    }
    return data && data.length > 0 ? data[0] : null;
  },

  async savePaciente(paciente) {
    const payload = {
      id: String(paciente.id).trim(),
      eess_id: paciente.eess_id || this.perfil.eess_id,
      hc: String(paciente.hc || "").trim(),
      tipo_doc: paciente.tipo_doc || "DNI",
      nombres: String(paciente.nombres || "").toUpperCase().trim(),
      sexo: paciente.sexo || "",
      peso_nacer: paciente.peso_nacer !== "" && paciente.peso_nacer != null ? Number(paciente.peso_nacer) : null,
      sem_gest: paciente.sem_gest !== "" && paciente.sem_gest != null ? parseInt(paciente.sem_gest, 10) : null,
      fecha_nacimiento: paciente.fecha_nacimiento || null,
      distrito: String(paciente.distrito || "SAN SEBASTIAN").toUpperCase().trim(),
      comunidad: String(paciente.comunidad || "").trim(),
      referencia: String(paciente.referencia || "").trim(),
      latitud: paciente.latitud !== "" && paciente.latitud != null && !isNaN(Number(paciente.latitud)) ? Number(paciente.latitud) : null,
      longitud: paciente.longitud !== "" && paciente.longitud != null && !isNaN(Number(paciente.longitud)) ? Number(paciente.longitud) : null,
      dni_madre: String(paciente.dni_madre || "").trim(),
      nombres_madre: String(paciente.nombres_madre || "").toUpperCase().trim(),
      celular_madre: String(paciente.celular_madre || "").trim(),
      tipo_seguimiento: paciente.tipo_seguimiento === "bpn" ? "bpn" : "termino"
    };

    let { data, error } = await this.client
      .from("pacientes")
      .upsert(payload, { onConflict: "id" })
      .select()
      .single();

    // Respaldo seguro si aún no se ejecutó el ALTER TABLE en Supabase
    if (error && /referencia|latitud|longitud/i.test(error.message || "")) {
      const legacyPayload = { ...payload };
      delete legacyPayload.referencia;
      delete legacyPayload.latitud;
      delete legacyPayload.longitud;
      const retry = await this.client
        .from("pacientes")
        .upsert(legacyPayload, { onConflict: "id" })
        .select()
        .single();
      if (retry.error) throw retry.error;
      retry.data._missingGeoColumns = true;
      return retry.data;
    }
    if (error) throw error;
    return data;
  },

  // Actualización rápida solo de ubicación/dirección (usada por la vista de campo "Capturar Ubicación")
  async updatePacienteUbicacion(id, { comunidad, referencia, latitud, longitud }) {
    const cleanId = String(id || "").trim();
    if (!cleanId) throw new Error("Paciente inválido.");
    const payload = {
      comunidad: String(comunidad || "").trim(),
      referencia: String(referencia || "").trim(),
      latitud: latitud !== "" && latitud != null && !isNaN(Number(latitud)) ? Number(latitud) : null,
      longitud: longitud !== "" && longitud != null && !isNaN(Number(longitud)) ? Number(longitud) : null
    };
    const { data, error } = await this.client
      .from("pacientes")
      .update(payload)
      .eq("id", cleanId)
      .select()
      .single();
    if (error) {
      if (/referencia|latitud|longitud/i.test(error.message || "")) {
        throw new Error("Faltan las columnas referencia/latitud/longitud en Supabase. Ejecuta el SQL de actualización primero.");
      }
      throw error;
    }
    return data;
  },

  async transferirPaciente(dni, nuevoEessId, motivo = "") {
    const { data, error } = await this.client.rpc("transferir_paciente_admin", {
      p_dni: dni,
      p_nuevo_eess_id: nuevoEessId,
      p_motivo: motivo || "Transferencia aprobada por Administrador"
    });
    if (error) throw error;
    return data;
  },

  // ==================== SEGUIMIENTO CRED (Rápido: columnas mínimas + tandas de 4 en paralelo) ====================
  async fetchAllSeguimientoCred(eessFilter = "all", onProgress = null) {
    const step = 1000;
    const concurrency = 4;
    const cols = "dni_paciente,mes_control,actividad,fecha_realizada,valor";

    let countQ = this.client.from("seguimiento_cred").select("dni_paciente", { count: "exact", head: true });
    if (this.isAdmin() && eessFilter && eessFilter !== "all") {
      countQ = countQ.eq("eess_atencion_id", eessFilter);
    }
    const { count, error: countErr } = await countQ;
    if (countErr) throw countErr;

    const total = count || 0;
    if (total === 0) {
      if (onProgress) onProgress(0, 0);
      return [];
    }

    const totalPages = Math.ceil(total / step);
    const all = [];

    for (let i = 0; i < totalPages; i += concurrency) {
      const batchPromises = [];
      for (let j = i; j < Math.min(i + concurrency, totalPages); j++) {
        const from = j * step;
        const to = from + step - 1;
        let q = this.client.from("seguimiento_cred").select(cols).range(from, to);
        if (this.isAdmin() && eessFilter && eessFilter !== "all") {
          q = q.eq("eess_atencion_id", eessFilter);
        }
        batchPromises.push(q);
      }
      const results = await Promise.all(batchPromises);
      for (const r of results) {
        if (r.error) throw r.error;
        if (r.data && r.data.length > 0) all.push(...r.data);
      }
      if (onProgress) onProgress(all.length, total);
    }
    return all;
  },

  async fetchSeguimientoCredByPaciente(dni) {
    const { data, error } = await this.client
      .from("seguimiento_cred")
      .select("*")
      .eq("dni_paciente", dni);
    if (error) throw error;
    return data || [];
  },

  async upsertSeguimientoCred(items) {
    const arr = Array.isArray(items) ? items : [items];
    if (arr.length === 0) return [];
    const payload = arr.map(s => ({
      dni_paciente: String(s.dni_paciente),
      eess_atencion_id: s.eess_atencion_id || this.perfil.eess_id,
      mes_control: Utils.normalizeMesControl(s.mes_control),
      actividad: Utils.normalizeActName(s.actividad),
      fecha_programada: s.fecha_programada || null,
      fecha_realizada: s.fecha_realizada || null,
      valor: s.valor != null ? String(s.valor) : "",
      observacion: s.observacion != null ? String(s.observacion) : "",
      registrado_por: this.perfil?.usuario || ""
    }));
    const { data, error } = await this.client
      .from("seguimiento_cred")
      .upsert(payload, { onConflict: "dni_paciente,mes_control,actividad" })
      .select();
    if (error) throw error;
    return data || [];
  },

  async deleteSeguimientoCred(dni, mesControl, actividad) {
    const normMes = Utils.normalizeMesControl(mesControl);
    const normAct = Utils.normalizeActName(actividad);
    const { error } = await this.client
      .from("seguimiento_cred")
      .delete()
      .eq("dni_paciente", dni)
      .eq("mes_control", normMes)
      .eq("actividad", normAct);
    if (error) throw error;

    await this.logAuditoria("DELETE_CRED", "seguimiento_cred", dni, {
      mes_control: normMes,
      actividad: normAct
    });
    return true;
  },

  // ==================== SEGUIMIENTO ANEMIA ====================
  async fetchAllSeguimientoAnemia(eessFilter = "all") {
    let all = [];
    let from = 0;
    const step = 1000;
    const cols = "dni_paciente,fase,ciclo,actividad,fecha_realizada,valor";
    while (true) {
      let q = this.client.from("seguimiento_anemia").select(cols).range(from, from + step - 1);
      if (this.isAdmin() && eessFilter && eessFilter !== "all") {
        q = q.eq("eess_atencion_id", eessFilter);
      }
      const { data, error } = await q;
      if (error) throw error;
      if (!data || data.length === 0) break;
      all = all.concat(data);
      if (data.length < step) break;
      from += step;
    }
    return all;
  },

  async fetchSeguimientoAnemiaByPaciente(dni) {
    const { data, error } = await this.client
      .from("seguimiento_anemia")
      .select("*")
      .eq("dni_paciente", dni);
    if (error) throw error;
    return data || [];
  },

  async upsertSeguimientoAnemia(item) {
    const payload = {
      dni_paciente: String(item.dni_paciente),
      eess_atencion_id: item.eess_atencion_id || this.perfil.eess_id,
      fase: String(item.fase),
      ciclo: String(item.ciclo),
      actividad: Utils.normalizeActName(item.actividad),
      fecha_programada: item.fecha_programada || null,
      fecha_realizada: item.fecha_realizada || null,
      valor: item.valor != null ? String(item.valor) : "",
      observacion: item.observacion != null ? String(item.observacion) : "",
      registrado_por: this.perfil?.usuario || ""
    };
    const { data, error } = await this.client
      .from("seguimiento_anemia")
      .upsert(payload, { onConflict: "dni_paciente,fase,ciclo,actividad" })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  async deleteSeguimientoAnemia(dni, fase, ciclo, actividad) {
    const normAct = Utils.normalizeActName(actividad);
    const { error } = await this.client
      .from("seguimiento_anemia")
      .delete()
      .eq("dni_paciente", dni)
      .eq("fase", fase)
      .eq("ciclo", ciclo)
      .eq("actividad", normAct);
    if (error) throw error;

    await this.logAuditoria("DELETE_ANEMIA", "seguimiento_anemia", dni, {
      fase,
      ciclo,
      actividad: normAct
    });
    return true;
  },

  // ==================== ADMINISTRACIÓN Y AUDITORÍA ====================
  async fetchResumenMicrored() {
    const { data, error } = await this.client.rpc("resumen_microred");
    if (error) throw error;
    return data || [];
  },

  async fetchPerfilesAdmin() {
    let { data, error } = await this.client
      .from("perfiles")
      .select("id, usuario, nombre_mostrar, rol, eess_id, microred_id, activo, created_at")
      .order("usuario");
    if (error && /microred_id/i.test(error.message || "")) {
      const legacy = await this.client
        .from("perfiles")
        .select("id, usuario, nombre_mostrar, rol, eess_id, activo, created_at")
        .order("usuario");
      data = legacy.data;
      error = legacy.error;
    }
    if (error) throw error;
    return data || [];
  },

  async toggleMicroredActivo(mrId, activo) {
    const { error } = await this.client
      .from("microredes")
      .update({ activo })
      .eq("id", mrId);
    if (error) throw error;
    await this.logAuditoria("UPDATE_MICRORED", "microredes", mrId, { activo });
    await this.loadMicroredes();
  },

  async createMicroredConUsuario(formData) {
    const { data, error } = await this.client.functions.invoke("admin-create-eess", {
      body: { action: "create_microred", ...formData }
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    await this.loadMicroredes();
    return data;
  },

  async fetchAuditoria() {
    const { data, error } = await this.client
      .from("auditoria")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(200);
    if (error) throw error;
    return data || [];
  },

  async logAuditoria(accion, tabla, registroId, detalle = {}) {
    try {
      await this.client.from("auditoria").insert({
        accion,
        tabla,
        registro_id: registroId ? String(registroId) : null,
        eess_id: this.perfil?.eess_id || null,
        usuario: this.perfil?.usuario || "sistema",
        detalle
      });
    } catch (e) {
      console.warn("No se pudo registrar auditoría:", e);
    }
  },

  async toggleEessActivo(eessId, activo) {
    const { error } = await this.client
      .from("establecimientos")
      .update({ activo })
      .eq("id", eessId);
    if (error) throw error;
    await this.logAuditoria("UPDATE_EESS", "establecimientos", eessId, { activo });
    await this.loadEstablecimientos();
  },

  async updateClaveBorrado(eessId, nuevaClave) {
    const clean = String(nuevaClave || "").trim();
    if (!clean) throw new Error("La clave no puede estar vacía.");
    const { error } = await this.client
      .from("establecimientos")
      .update({ clave_borrado: clean })
      .eq("id", eessId);
    if (error) throw error;
    await this.logAuditoria("UPDATE_CLAVE_BORRADO", "establecimientos", eessId, { cambiado: true });
    await this.loadEstablecimientos();
    return true;
  },

  async resetUserPassword(userId, newPassword) {
    if (!newPassword || String(newPassword).length < 6) {
      throw new Error("La nueva contraseña debe tener al menos 6 caracteres.");
    }
    const { data, error } = await this.client.functions.invoke("admin-create-eess", {
      body: { action: "reset_password", user_id: userId, password: String(newPassword) }
    });
    if (error) throw error;
    if (data?.error) throw new Error(data.error);
    await this.logAuditoria("RESET_PASSWORD", "perfiles", userId, { ok: true });
    return data;
  },

  // ==================== ANTROPOMETRÍA (CURVA DE CRECIMIENTO) ====================
  async fetchAntropometriaByPaciente(dni) {
    const { data, error } = await this.client
      .from("antropometria")
      .select("*")
      .eq("dni_paciente", dni)
      .order("fecha", { ascending: true });
    if (error) {
      if (error.code === "42P01" || String(error.message || "").includes("does not exist")) {
        return { missingTable: true, rows: [] };
      }
      throw error;
    }
    return { missingTable: false, rows: data || [] };
  },

  async upsertAntropometria(item) {
    const payload = {
      dni_paciente: String(item.dni_paciente),
      eess_atencion_id: item.eess_atencion_id || this.perfil?.eess_id || null,
      fecha: item.fecha,
      peso_kg: item.peso_kg !== "" && item.peso_kg != null ? Number(item.peso_kg) : null,
      talla_cm: item.talla_cm !== "" && item.talla_cm != null ? Number(item.talla_cm) : null,
      observacion: String(item.observacion || "").trim(),
      registrado_por: this.perfil?.usuario || ""
    };
    const { data, error } = await this.client
      .from("antropometria")
      .upsert(payload, { onConflict: "dni_paciente,fecha" })
      .select()
      .single();
    if (error) throw error;
    return data;
  },

  // ==================== SUPABASE REALTIME (Actualización entre PCs) ====================
  realtimeChannel: null,

  subscribeRealtime(onEvent, onStatus = null) {
    this.unsubscribeRealtime();
    if (!this.client) return;
    this.realtimeChannel = this.client
      .channel("cred-live-sync")
      .on("postgres_changes", { event: "*", schema: "public", table: "pacientes" }, payload => onEvent("pacientes", payload))
      .on("postgres_changes", { event: "*", schema: "public", table: "seguimiento_cred" }, payload => onEvent("seguimiento_cred", payload))
      .on("postgres_changes", { event: "*", schema: "public", table: "seguimiento_anemia" }, payload => onEvent("seguimiento_anemia", payload))
      .on("postgres_changes", { event: "*", schema: "public", table: "antropometria" }, payload => onEvent("antropometria", payload))
      .on("postgres_changes", { event: "*", schema: "public", table: "sectores" }, payload => onEvent("sectores", payload))
      .subscribe((status) => {
        if (typeof onStatus === "function") onStatus(status);
      });
  },

  unsubscribeRealtime() {
    if (this.realtimeChannel && this.client) {
      this.client.removeChannel(this.realtimeChannel);
      this.realtimeChannel = null;
    }
  },

  async createEessConUsuario(formData) {
    // Intenta usar la Edge Function 'admin-create-eess' (crea EESS + Usuario Auth en 1 paso)
    try {
      const { data, error } = await this.client.functions.invoke("admin-create-eess", {
        body: { action: "create_eess", ...formData }
      });
      if (!error && data?.ok) {
        await this.loadEstablecimientos();
        return { mode: "auto", data };
      }
      if (data?.error) {
        return { mode: "error", error: data.error };
      }
    } catch (fnErr) {
      console.warn("Edge Function no disponible, creando solo registro E.E.S.S.:", fnErr);
    }

    // Fallback: crear el registro de establecimiento directamente en PostgreSQL
    const fallbackMrId = formData.microred_id || this.perfil?.microred_id || null;
    const fallbackMrName = this.getMicroredNameById(fallbackMrId) || window.SUPABASE_CONFIG?.microredName || "MICRORED CUSCO";
    const { data: eess, error: dbErr } = await this.client
      .from("establecimientos")
      .insert({
        codigo_renipress: formData.codigo_renipress,
        nombre: String(formData.nombre).toUpperCase().trim(),
        distrito: String(formData.distrito || "SAN SEBASTIAN").toUpperCase().trim(),
        microred: fallbackMrName,
        microred_id: fallbackMrId,
        clave_borrado: formData.clave_borrado || "s123",
        activo: true
      })
      .select()
      .single();
    if (dbErr) throw dbErr;

    await this.logAuditoria("CREATE_EESS", "establecimientos", eess.id, {
      nombre: eess.nombre,
      usuario_pendiente: formData.usuario
    });
    await this.loadEstablecimientos();
    return { mode: "manual_user", eess, usuario: formData.usuario };
  }
};
