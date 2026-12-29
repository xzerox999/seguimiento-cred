/**
 * CRED MULTI-RED — CONTROLADOR PRINCIPAL (SPA + SUPABASE + UI/UX MODERNA)
 */
document.addEventListener('DOMContentLoaded', () => App.init());

const App = {
  // Estado en memoria (sincronizado con Supabase en tiempo real)
  pacientes: [],
  segCred: [],
  segAnemia: [],
  currentRoute: 'dashboard',
  adminEessFilter: 'all',
  selectedPaciente: null,
  selectedPacienteCred: [],
  selectedPacienteAnemia: [],
  activeTimelineTab: 'RN',
  activeAnemiaFase: 'TRATAMIENTO DE ANEMIA',
  openAnemiaCiclos: new Set(),
  pacientesPage: 1,
  pacientesPageSize: 25,
  currentAlerts: [],
  wizardStep: 1,
  charts: {},

  // ==================== INICIALIZACIÓN ====================
  async init() {
    window.App = this;
    this.initTheme();
    this.mountSvgs();
    this.bindStaticEvents();

    if (!SupaApi.isConfigured()) {
      document.getElementById('config-warning-banner').style.display = 'block';
      this.showLogin();
      return;
    }

    try {
      const perfil = await SupaApi.restoreSession();
      if (perfil) {
        await this.enterApp();
      } else {
        this.showLogin();
      }
    } catch (err) {
      console.error('Error restaurando sesión:', err);
      this.showLogin();
    }
  },

  mountSvgs() {
    const put = (id, html) => { const el = document.getElementById(id); if (el) el.innerHTML = html; };
    put('login-svg-slot', Svgs.loginHero());
    put('dash-svg-slot', Svgs.dashboardHero());
    put('reg-svg-slot', Svgs.babyBadge());
    put('reportes-svg-slot', Svgs.reportBadge());
    put('agenda-empty-svg', Svgs.allClear());
  },

  showLogin() {
    document.getElementById('login-screen').style.display = 'flex';
    document.getElementById('app-shell').style.display = 'none';
  },

  async enterApp() {
    document.getElementById('login-screen').style.display = 'none';
    document.getElementById('app-shell').style.display = 'flex';

    const p = SupaApi.perfil;
    const isSuper = SupaApi.isSuperAdmin();
    const isMicrored = SupaApi.isMicroredAdmin();
    const isAdmin = SupaApi.canManagePanel();
    const curMr = SupaApi.getCurrentMicrored();

    // Identidad en sidebar y hero
    document.getElementById('sidebar-user-name').innerText = p.nombre_mostrar || p.usuario;
    document.getElementById('sidebar-avatar').innerText = String(p.nombre_mostrar || p.usuario).charAt(0).toUpperCase();
    const roleBadge = document.getElementById('sidebar-role-badge');
    roleBadge.innerText = isSuper ? 'Super Admin' : (isMicrored ? 'Microred' : 'E.E.S.S.');
    roleBadge.className = `role-badge ${isAdmin ? 'admin' : ''}`;
    document.getElementById('sidebar-eess-name').innerText = isSuper
      ? 'Todas las Microredes'
      : (isMicrored ? (curMr?.nombre || 'Mi Microred') : (SupaApi.eess?.nombre || ''));
    document.getElementById('dash-greeting-name').innerText = p.nombre_mostrar || p.usuario;
    document.getElementById('dash-eess-eyebrow').innerText = isSuper
      ? 'RED DE SALUD — VISTA CONSOLIDADA'
      : (isMicrored ? `${curMr?.nombre || 'MICRORED'} — VISTA CONSOLIDADA` : (SupaApi.eess?.nombre || ''));

    // Mostrar controles exclusivos de Admin/Microred y de Super Admin
    document.querySelectorAll('.admin-only').forEach(el => el.style.display = isAdmin ? '' : 'none');
    document.querySelectorAll('.admin-only-col').forEach(el => el.style.display = isAdmin ? '' : 'none');
    document.querySelectorAll('.super-admin-only').forEach(el => el.style.display = isSuper ? '' : 'none');

    const adminH1 = document.getElementById('admin-panel-h1');
    const adminSub = document.getElementById('admin-panel-sub');
    if (adminH1) adminH1.innerText = isSuper ? '🏥 Panel Super Administrador' : `🏥 Panel de ${curMr?.nombre || 'Microred'}`;
    if (adminSub) adminSub.innerText = isSuper
      ? 'Crea microredes, establecimientos, sectores, gestiona usuarios y compara coberturas globales.'
      : 'Crea establecimientos, sectores y gestiona los usuarios de tu Microred.';

    this.populateEessSelectors();
    await this.reloadData();
    this.initConnectionMonitor();
    this.initKeyboardShortcuts();
    SupaApi.subscribeRealtime(
      (table, payload) => this.handleRealtimeEvent(table, payload),
      (status) => this.updateRealtimeStatus(status)
    );
    this.handleRoute();
  },

  initConnectionMonitor() {
    if (this._connBound) return;
    this._connBound = true;
    const sync = () => {
      if (!navigator.onLine) this.setLiveStatus('offline', 'Sin conexión');
      else this.setLiveStatus('online', 'En vivo');
    };
    window.addEventListener('online', sync);
    window.addEventListener('offline', sync);
    sync();
  },

  updateRealtimeStatus(status) {
    if (!navigator.onLine) {
      this.setLiveStatus('offline', 'Sin conexión');
      return;
    }
    if (status === 'SUBSCRIBED') this.setLiveStatus('online', 'En vivo');
    else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
      this.setLiveStatus('reconnecting', 'Reconectando');
    }
  },

  setLiveStatus(state, label) {
    const pill = document.getElementById('live-status-pill');
    const txt = document.getElementById('live-status-text');
    if (!pill) return;
    pill.classList.remove('reconnecting', 'offline');
    if (state === 'reconnecting') pill.classList.add('reconnecting');
    if (state === 'offline') pill.classList.add('offline');
    if (txt) txt.innerText = label;
    pill.title = state === 'online'
      ? 'Conectado a Supabase en tiempo real'
      : (state === 'offline' ? 'Sin internet — los cambios no se guardarán hasta reconectar' : 'Reconectando canal en vivo...');
  },

  initKeyboardShortcuts() {
    if (this._kbdBound) return;
    this._kbdBound = true;
    document.addEventListener('keydown', (e) => {
      const openModal = document.querySelector('.dialog-overlay.active');
      if (e.key === 'Escape' && openModal) {
        openModal.classList.remove('active');
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key === 'Enter' && openModal) {
        const submitBtn = openModal.querySelector('button[type="submit"], #btn-save-control, #btn-save-anemia, #btn-save-antropo, .dialog-actions .btn-primary');
        if (submitBtn) {
          e.preventDefault();
          submitBtn.click();
        }
      }
    });
  },

  setQuickDate(inputId, offsetDays = 0) {
    const el = document.getElementById(inputId);
    if (!el) return;
    const d = new Date();
    d.setDate(d.getDate() + offsetDays);
    el.value = d.toISOString().split('T')[0];
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
  },

  updateWhoPreview(pesoId, tallaId, fechaId, previewId) {
    const box = document.getElementById(previewId);
    if (!box || typeof WhoStandards === 'undefined') return;
    const p = this.selectedPaciente;
    const pesoRaw = parseFloat(document.getElementById(pesoId)?.value);
    const tallaRaw = parseFloat(document.getElementById(tallaId)?.value);
    const fechaVal = document.getElementById(fechaId)?.value || new Date().toISOString().split('T')[0];

    if (!Number.isFinite(pesoRaw) && !Number.isFinite(tallaRaw)) {
      box.style.display = 'none';
      return;
    }

    // Guardia amigable: detectar si digitaron gramos en lugar de kilos (ej: 6500 en vez de 6.5)
    if (Number.isFinite(pesoRaw) && pesoRaw > 40) {
      const sugerido = (pesoRaw / 1000).toFixed(2);
      box.className = 'who-preview-box warn';
      box.style.display = 'flex';
      box.innerHTML = `⚠️ ¿Ingresaste gramos? <strong>${pesoRaw}</strong> parece muy alto. <button type="button" class="date-chip-btn" onclick="document.getElementById('${pesoId}').value='${sugerido}'; App.updateWhoPreview('${pesoId}','${tallaId}','${fechaId}','${previewId}');">Usar ${sugerido} kg</button>`;
      return;
    }

    if (!p?.fecha_nacimiento) {
      box.style.display = 'none';
      return;
    }

    const ageM = WhoStandards.ageMonthsBetween(p.fecha_nacimiento, fechaVal);
    const chips = [];
    const chipHtml = (lbl, dx) => {
      if (!dx || !dx.label) return '';
      const cls = dx.color === 'green' || dx.color === '#059669' ? 'badge-success' : (dx.color === 'amber' || dx.color === '#d97706' ? 'badge-warning' : 'badge-danger');
      return `<span class="badge ${cls}">${lbl}: ${dx.label}</span>`;
    };
    if (ageM != null && Number.isFinite(pesoRaw)) {
      const z = WhoStandards.calcZ('wfa', p.sexo, ageM, pesoRaw);
      if (z != null) chips.push(chipHtml('P/E', WhoStandards.classifyPE(z)));
    }
    if (ageM != null && Number.isFinite(tallaRaw)) {
      const z = WhoStandards.calcZ('lhfa', p.sexo, ageM, tallaRaw);
      if (z != null) chips.push(chipHtml('T/E', WhoStandards.classifyTE(z)));
    }
    if (Number.isFinite(pesoRaw) && Number.isFinite(tallaRaw)) {
      const ind = (ageM != null && ageM >= 24) ? 'wfh' : 'wfl';
      const z = WhoStandards.calcZ(ind, p.sexo, tallaRaw, pesoRaw);
      if (z != null) chips.push(chipHtml('P/T', WhoStandards.classifyPT(z)));
    }
    if (chips.length === 0) {
      box.style.display = 'none';
      return;
    }
    box.className = 'who-preview-box';
    box.style.display = 'flex';
    box.innerHTML = `<span style="font-weight:700;">OMS:</span> ${chips.join('')}`;
  },

  initTheme() {
    const saved = localStorage.getItem('cred_theme');
    const isDark = saved === 'dark';
    document.body.classList.toggle('dark-mode', isDark);
    const btn = document.getElementById('btn-toggle-theme');
    if (btn) btn.querySelector('span').innerText = isDark ? '☀️' : '🌙';
  },

  toggleTheme() {
    const isDark = document.body.classList.toggle('dark-mode');
    localStorage.setItem('cred_theme', isDark ? 'dark' : 'light');
    const btn = document.getElementById('btn-toggle-theme');
    if (btn) btn.querySelector('span').innerText = isDark ? '☀️' : '🌙';
  },

  handleRealtimeEvent(table, payload) {
    const row = payload.new && Object.keys(payload.new).length ? payload.new : payload.old;
    if (!row) return;
    const isMine = row.registrado_por && row.registrado_por === SupaApi.perfil?.usuario;

    if (table === 'pacientes') {
      if (payload.eventType === 'DELETE') {
        this.pacientes = this.pacientes.filter(p => String(p.id) !== String(row.id));
      } else {
        const idx = this.pacientes.findIndex(p => String(p.id) === String(row.id));
        if (idx !== -1) this.pacientes[idx] = { ...this.pacientes[idx], ...row };
        else this.pacientes.push(row);
      }
      this.populateCommunities();
      this.updateDashboard();
      this.updateNavAlertCount();
    } else if (table === 'seguimiento_cred') {
      const sameKey = s => String(s.dni_paciente) === String(row.dni_paciente) && s.mes_control === row.mes_control && s.actividad === row.actividad;
      if (payload.eventType === 'DELETE') {
        this.segCred = this.segCred.filter(s => !sameKey(s));
      } else {
        const idx = this.segCred.findIndex(sameKey);
        if (idx !== -1) this.segCred[idx] = { ...this.segCred[idx], ...row };
        else this.segCred.push(row);
      }
      this.updateDashboard();
      this.updateNavAlertCount();
      if (this.currentRoute === 'seguimiento-cred' && this.selectedPaciente && String(this.selectedPaciente.id) === String(row.dni_paciente) && !isMine) {
        SupaApi.fetchSeguimientoCredByPaciente(this.selectedPaciente.id).then(fresh => {
          this.selectedPacienteCred = fresh;
          this.renderCredTabs();
          this.renderTimelineCred(this.activeTimelineTab);
          Utils.showToast('Ficha actualizada en vivo por otra PC', 'info');
        });
      }
    } else if (table === 'seguimiento_anemia') {
      const sameKey = s => String(s.dni_paciente) === String(row.dni_paciente) && s.fase === row.fase && s.ciclo === row.ciclo && s.actividad === row.actividad;
      if (payload.eventType === 'DELETE') {
        this.segAnemia = this.segAnemia.filter(s => !sameKey(s));
      } else {
        const idx = this.segAnemia.findIndex(sameKey);
        if (idx !== -1) this.segAnemia[idx] = { ...this.segAnemia[idx], ...row };
        else this.segAnemia.push(row);
      }
      this.updateDashboard();
      if (this.currentRoute === 'seguimiento-anemia' && this.selectedPaciente && String(this.selectedPaciente.id) === String(row.dni_paciente) && !isMine) {
        SupaApi.fetchSeguimientoAnemiaByPaciente(this.selectedPaciente.id).then(fresh => {
          this.selectedPacienteAnemia = fresh;
          this.renderHbChart();
          this.renderTimelineAnemia();
          Utils.showToast('Anemia actualizada en vivo por otra PC', 'info');
        });
      }
    } else if (table === 'sectores') {
      SupaApi.loadSectores().then(() => {
        this.populateCommunities();
        if (this.currentRoute === 'admin') this.renderAdminSectores();
        Utils.showToast('Sectores actualizados en vivo', 'info');
      });
    } else if (table === 'antropometria') {
      if (this.selectedPaciente && String(this.selectedPaciente.id) === String(row.dni_paciente) && !isMine) {
        if (this.currentRoute === 'seguimiento-cred') this.loadGrowthCharts(this.selectedPaciente.id);
        if (this.currentRoute === 'carnet-minsa') this.openCarnetMinsaView(this.selectedPaciente.id);
        Utils.showToast('Peso/Talla actualizado en vivo por otra PC', 'info');
      }
    }
  },

  populateEessSelectors() {
    const filterSel = document.getElementById('admin-eess-filter');
    if (filterSel) {
      filterSel.innerHTML = '<option value="all">🏥 Todos los E.E.S.S.</option>' +
        SupaApi.allEess.map(e => `<option value="${e.id}">${e.nombre}</option>`).join('');
      filterSel.value = this.adminEessFilter;
    }
    const regSel = document.getElementById('reg-eess-select');
    if (regSel) {
      if (SupaApi.isAdmin()) {
        regSel.innerHTML = SupaApi.allEess.map(e => `<option value="${e.id}">${e.nombre}</option>`).join('');
        regSel.disabled = false;
      } else {
        regSel.innerHTML = `<option value="${SupaApi.eess?.id || ''}">${SupaApi.eess?.nombre || ''}</option>`;
        regSel.disabled = true;
      }
    }
    const mrSel = document.getElementById('eess-microred-select');
    if (mrSel && SupaApi.isSuperAdmin()) {
      mrSel.innerHTML = (SupaApi.allMicroredes || []).map(m => `<option value="${m.id}">${m.nombre} (${m.codigo})</option>`).join('');
    }
  },

  showLoading(title = 'Cargando datos...', subtitle = 'Conectando con Supabase', pct = 10) {
    const ov = document.getElementById('loading-overlay');
    if (!ov) return;
    document.getElementById('loading-title').innerText = title;
    document.getElementById('loading-subtitle').innerText = subtitle;
    document.getElementById('loading-bar-fill').style.width = `${Math.max(5, Math.min(100, pct))}%`;
    ov.style.display = 'flex';
  },

  updateLoading(subtitle, pct) {
    const sub = document.getElementById('loading-subtitle');
    const bar = document.getElementById('loading-bar-fill');
    if (sub && subtitle) sub.innerText = subtitle;
    if (bar && pct != null) bar.style.width = `${Math.max(5, Math.min(100, pct))}%`;
  },

  hideLoading() {
    const ov = document.getElementById('loading-overlay');
    if (ov) ov.style.display = 'none';
  },

  syncLocalCredAfterChange(dni, freshList) {
    const target = String(dni);
    this.segCred = this.segCred.filter(s => String(s.dni_paciente) !== target).concat(freshList);
    this.updateDashboard();
    this.updateNavAlertCount();
  },

  syncLocalAnemiaAfterChange(dni, freshList) {
    const target = String(dni);
    this.segAnemia = this.segAnemia.filter(s => String(s.dni_paciente) !== target).concat(freshList);
    this.updateDashboard();
  },

  async reloadData(showToast = false) {
    this.showLoading('Sincronizando padrón y controles...', 'Descargando pacientes y anemia...', 15);
    try {
      const filter = SupaApi.isAdmin() ? this.adminEessFilter : 'all';
      const [pacientes, segCred, segAnemia] = await Promise.all([
        SupaApi.fetchPacientes(filter),
        SupaApi.fetchAllSeguimientoCred(filter, (loaded, total) => {
          const pct = total > 0 ? 20 + Math.round((loaded / total) * 70) : 90;
          this.updateLoading(`Cargando controles CRED (${loaded.toLocaleString('es-PE')} / ${total.toLocaleString('es-PE')})...`, pct);
        }),
        SupaApi.fetchAllSeguimientoAnemia(filter)
      ]);
      this.pacientes = pacientes;
      this.segCred = segCred;
      this.segAnemia = segAnemia;

      this.updateLoading('Calculando gráficos y alertas...', 95);
      this.populateCommunities();
      this.updateDashboard();
      this.updateNavAlertCount();
      if (showToast) Utils.showToast('Datos actualizados en tiempo real', 'success');
    } catch (err) {
      console.error(err);
      Utils.showAlert('Error al cargar datos', err.message || 'Verifica tu conexión a Supabase.', 'error');
    } finally {
      this.hideLoading();
    }
  },

  // ==================== EVENTOS ESTÁTICOS ====================
  bindStaticEvents() {
    // Login
    document.getElementById('toggle-pwd-btn')?.addEventListener('click', () => {
      const inp = document.getElementById('login-password');
      inp.type = inp.type === 'password' ? 'text' : 'password';
    });

    document.getElementById('login-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = document.getElementById('login-submit-btn');
      const usuario = document.getElementById('login-usuario').value.trim();
      const password = document.getElementById('login-password').value;
      btn.disabled = true;
      btn.querySelector('span').innerText = 'Ingresando...';
      try {
        await SupaApi.signIn(usuario, password);
        document.getElementById('login-password').value = '';
        await this.enterApp();
        Utils.showToast(`¡Bienvenido, ${SupaApi.perfil.nombre_mostrar}!`, 'success');
      } catch (err) {
        Utils.showAlert('No se pudo ingresar', err.message, 'error');
      } finally {
        btn.disabled = false;
        btn.querySelector('span').innerText = 'Ingresar al Sistema';
      }
    });

    // Logout
    document.getElementById('logout-btn')?.addEventListener('click', async () => {
      SupaApi.unsubscribeRealtime();
      await SupaApi.signOut();
      this.pacientes = [];
      this.segCred = [];
      this.segAnemia = [];
      this.showLogin();
    });

    // Tema claro / oscuro
    document.getElementById('btn-toggle-theme')?.addEventListener('click', () => this.toggleTheme());

    // Curva de crecimiento (antropometría)
    document.getElementById('btn-open-antropo')?.addEventListener('click', () => this.openAntropoModal());
    document.getElementById('save-antropo-btn')?.addEventListener('click', () => this.saveAntropoModal());

    // Imprimir Tarjeta Madre
    document.getElementById('mother-card-print-btn')?.addEventListener('click', () => {
      document.body.classList.add('printing-mother-card');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-mother-card'), 500);
    });

    // Botones del Carnet MINSA / OMS
    document.getElementById('btn-carnet-add-med')?.addEventListener('click', () => this.openAntropoModal());
    document.getElementById('btn-carnet-back')?.addEventListener('click', () => {
      if (this.selectedPaciente) window.location.hash = `#seguimiento-cred?dni=${encodeURIComponent(this.selectedPaciente.id)}`;
      else window.location.hash = '#dashboard';
    });
    document.getElementById('btn-carnet-print')?.addEventListener('click', () => {
      document.body.classList.add('printing-carnet');
      window.print();
      setTimeout(() => document.body.classList.remove('printing-carnet'), 600);
    });

    // Sidebar móvil
    const sidebar = document.getElementById('sidebar');
    const backdrop = document.getElementById('sidebar-backdrop');
    const closeSidebar = () => { sidebar.classList.remove('open'); backdrop.classList.remove('open'); };
    document.getElementById('hamburger-btn')?.addEventListener('click', () => { sidebar.classList.add('open'); backdrop.classList.add('open'); });
    document.getElementById('sidebar-close-btn')?.addEventListener('click', closeSidebar);
    backdrop?.addEventListener('click', closeSidebar);
    document.querySelectorAll('.menu-item a').forEach(a => a.addEventListener('click', closeSidebar));

    // Router
    window.addEventListener('hashchange', () => this.handleRoute());

    // Admin filtro E.E.S.S.
    document.getElementById('admin-eess-filter')?.addEventListener('change', async (e) => {
      this.adminEessFilter = e.target.value;
      this.pacientesPage = 1;
      await this.reloadData(true);
      if (this.currentRoute === 'agenda') this.renderAgenda();
      if (this.currentRoute === 'reportes') this.renderReportes();
    });

    // Refresh y Tutorial
    document.getElementById('btn-refresh-data')?.addEventListener('click', async () => {
      await this.reloadData(true);
      if (this.currentRoute === 'agenda') this.renderAgenda();
      if (this.currentRoute === 'admin') this.renderAdminPanel();
      if (this.currentRoute === 'auditoria') this.renderAuditoria();
    });
    document.getElementById('btn-open-tutorial')?.addEventListener('click', () => this.openTutorial(this.currentRoute));

    // Búsqueda rápida Ctrl+K
    const openQS = () => {
      document.getElementById('quick-search-dialog').classList.add('active');
      const inp = document.getElementById('quick-search-input');
      inp.value = '';
      inp.focus();
      this.renderQuickSearch('');
    };
    document.getElementById('btn-global-search-shortcut')?.addEventListener('click', openQS);
    document.addEventListener('keydown', (e) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        if (SupaApi.perfil) openQS();
      }
      if (e.key === 'Escape') {
        document.querySelectorAll('.dialog-overlay.active').forEach(d => d.classList.remove('active'));
      }
    });
    document.getElementById('quick-search-input')?.addEventListener('input', (e) => this.renderQuickSearch(e.target.value));

    // Cerrar modales
    document.querySelectorAll('.dialog-close, .dialog-cancel-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        e.target.closest('.dialog-overlay')?.classList.remove('active');
      });
    });

    // Filtros Dashboard
    ['filter-tipo', 'filter-sexo', 'filter-comunidad', 'filter-etapa'].forEach(id => {
      document.getElementById(id)?.addEventListener('change', () => {
        this.pacientesPage = 1;
        this.updateDashboard();
      });
    });
    document.getElementById('global-search')?.addEventListener('input', () => {
      this.pacientesPage = 1;
      this.renderPacientesTable();
    });
    document.getElementById('clear-filters-btn')?.addEventListener('click', () => {
      ['filter-tipo', 'filter-sexo', 'filter-comunidad', 'filter-etapa'].forEach(id => {
        const el = document.getElementById(id);
        if (el) el.value = 'all';
      });
      const gs = document.getElementById('global-search');
      if (gs) gs.value = '';
      this.pacientesPage = 1;
      this.updateDashboard();
    });

    // Filtros Agenda
    ['agenda-search', 'agenda-filter-range', 'agenda-filter-tipo', 'agenda-filter-comunidad'].forEach(id => {
      const ev = id === 'agenda-search' ? 'input' : 'change';
      document.getElementById(id)?.addEventListener(ev, () => this.renderAgenda());
    });
    document.querySelectorAll('.mini-kpi[data-agenda-quick]').forEach(card => {
      card.addEventListener('click', () => {
        const q = card.getAttribute('data-agenda-quick');
        if (q === 'solo_vencidos' || q === 'proximos_7') {
          document.getElementById('agenda-filter-range').value = q;
          document.getElementById('agenda-filter-tipo').value = 'all';
        } else {
          document.getElementById('agenda-filter-range').value = 'vencidos_y_proximos';
          document.getElementById('agenda-filter-tipo').value = q;
        }
        this.renderAgenda();
      });
    });
    document.getElementById('btn-export-agenda')?.addEventListener('click', () => {
      ExcelExporter.exportAgendaExcel(this.currentAlerts, SupaApi.eess?.nombre || 'MICRORED');
    });

    // Wizard Registro Paciente
    document.getElementById('next-step-btn')?.addEventListener('click', () => this.nextWizardStep());
    document.getElementById('prev-step-btn')?.addEventListener('click', () => this.setWizardStep(this.wizardStep - 1));
    ['reg-dni', 'reg-cnv'].forEach(id => {
      document.getElementById(id)?.addEventListener('blur', () => this.checkDuplicateGlobal());
    });
    ['reg-peso', 'reg-sem-gest'].forEach(id => {
      document.getElementById(id)?.addEventListener('input', () => {
        const peso = parseFloat(document.getElementById('reg-peso').value || '99');
        const sem = parseInt(document.getElementById('reg-sem-gest').value || '40', 10);
        if (peso < 2.5 || sem < 37) {
          document.getElementById('reg-tipo-seguimiento').value = 'bpn';
        }
      });
    });

    // CRED controls
    document.getElementById('cred-only-pending')?.addEventListener('change', () => this.renderTimelineCred(this.activeTimelineTab));
    document.getElementById('save-control-btn')?.addEventListener('click', () => this.saveControlCredModal());
    document.getElementById('btn-open-batch-cred')?.addEventListener('click', () => this.openBatchCredModal());
    document.getElementById('batch-mes-select')?.addEventListener('change', () => this.renderBatchItems());
    document.getElementById('save-batch-cred-btn')?.addEventListener('click', () => this.saveBatchCred());

    // Anemia
    document.getElementById('save-anemia-btn')?.addEventListener('click', () => this.saveControlAnemiaModal());

    // Reportes
    document.getElementById('export-excel-btn')?.addEventListener('click', () => {
      try {
        ExcelExporter.exportExcel(this.pacientes, this.segCred, this.segAnemia);
      } catch (err) {
        Utils.showAlert('Error al exportar', err.message, 'error');
      }
    });

    // Admin
    document.getElementById('btn-open-new-eess')?.addEventListener('click', () => {
      document.getElementById('new-eess-form').reset();
      document.getElementById('new-eess-dialog').classList.add('active');
    });
  },

  // ==================== ROUTER ====================
  async handleRoute() {
    const rawHash = window.location.hash || '#dashboard';
    const [routePart, queryPart] = rawHash.substring(1).split('?');
    const route = routePart || 'dashboard';
    const params = new URLSearchParams(queryPart || '');

    // Proteger rutas de admin
    if ((route === 'admin' || route === 'auditoria') && !SupaApi.isAdmin()) {
      window.location.hash = '#dashboard';
      return;
    }

    document.querySelectorAll('.view-section').forEach(s => s.classList.remove('active'));
    const target = document.getElementById(route);
    if (target) target.classList.add('active');
    this.currentRoute = route;

    document.querySelectorAll('.menu-item').forEach(li => {
      li.classList.toggle('active', li.getAttribute('data-route') === route);
    });
    document.querySelectorAll('.mnav-btn[data-mnav]').forEach(btn => {
      btn.classList.toggle('active', btn.getAttribute('data-mnav') === route);
    });

    const titles = {
      dashboard: 'Panel Principal',
      agenda: 'Alertas y Agenda',
      'capturar-gps': 'Capturar Ubicación (GPS)',
      'registro-paciente': 'Registrar Niño',
      'seguimiento-cred': 'Seguimiento CRED',
      'seguimiento-anemia': 'Anemia y Suplementación',
      'carnet-minsa': 'Carnet de Atención Integral (OMS / MINSA)',
      reportes: 'Reportes Excel MINSA',
      admin: 'Panel Administrador',
      auditoria: 'Auditoría del Sistema'
    };
    document.getElementById('topbar-title').innerText = titles[route] || 'CRED Multi-Red';

    if (route === 'dashboard') {
      this.updateDashboard();
    } else if (route === 'agenda') {
      this.renderAgenda();
    } else if (route === 'capturar-gps') {
      this.renderGpsSearchList();
    } else if (route === 'registro-paciente') {
      this.setWizardStep(1);
      document.getElementById('reg-dup-alert-wrap').style.display = 'none';
      this.populateEessSelectors();
    } else if (route === 'seguimiento-cred') {
      const dni = params.get('dni');
      await this.openSeguimientoCredView(dni);
    } else if (route === 'seguimiento-anemia') {
      const dni = params.get('dni');
      await this.openSeguimientoAnemiaView(dni);
    } else if (route === 'carnet-minsa') {
      const dni = params.get('dni');
      await this.openCarnetMinsaView(dni);
    } else if (route === 'reportes') {
      this.renderReportes();
    } else if (route === 'admin') {
      await this.renderAdminPanel();
    } else if (route === 'auditoria') {
      await this.renderAuditoria();
    }
  },

  // ==================== DASHBOARD & GRÁFICOS ====================
  populateCommunities() {
    const activeEess = SupaApi.isAdmin()
      ? (document.getElementById('admin-eess-filter')?.value || 'all')
      : SupaApi.perfil?.eess_id;
    const oficiales = (activeEess && activeEess !== 'all'
      ? SupaApi.getSectoresByEess(activeEess)
      : (SupaApi.allSectores || [])
    ).map(s => (s.nombre || '').trim().toUpperCase()).filter(Boolean);
    const fromPac = this.pacientes.map(p => (p.comunidad || '').trim().toUpperCase()).filter(Boolean);
    const comms = [...new Set([...oficiales, ...fromPac])].sort();
    ['filter-comunidad', 'agenda-filter-comunidad'].forEach(id => {
      const sel = document.getElementById(id);
      if (!sel) return;
      const prev = sel.value || 'all';
      sel.innerHTML = '<option value="all">Todos los Sectores / Comunidades</option>' + comms.map(c => `<option value="${c}">${c}</option>`).join('');
      sel.value = comms.includes(prev) ? prev : 'all';
    });
  },

  populateSectorSelect(selectId, eessId, currentVal = '') {
    const el = document.getElementById(selectId);
    if (!el) return;
    this._tomSelects = this._tomSelects || {};
    const targetEess = eessId || SupaApi.perfil?.eess_id;
    const oficiales = SupaApi.getSectoresByEess(targetEess).map(s => s.nombre);
    const cur = String(currentVal || '').trim().toUpperCase();
    const list = [...new Set([...oficiales, ...(cur ? [cur] : [])])].sort();

    if (this._tomSelects[selectId]) {
      try { this._tomSelects[selectId].destroy(); } catch (_) {}
      delete this._tomSelects[selectId];
    }

    el.innerHTML = '<option value="">Selecciona un sector...</option>' +
      list.map(name => `<option value="${name.replace(/"/g, '&quot;')}">${name}</option>`).join('');
    el.value = cur;

    if (typeof TomSelect !== 'undefined') {
      this._tomSelects[selectId] = new TomSelect(el, {
        create: false,
        allowEmptyOption: true,
        placeholder: oficiales.length > 0 ? 'Buscar sector / comunidad...' : 'Sin sectores (configurar en Panel Admin)',
        noResultsText: 'No se encontró ese sector'
      });
      if (cur) this._tomSelects[selectId].setValue(cur, true);
    }
  },

  getFilteredPacientes() {
    const fTipo = document.getElementById('filter-tipo')?.value || 'all';
    const fSexo = document.getElementById('filter-sexo')?.value || 'all';
    const fCom = document.getElementById('filter-comunidad')?.value || 'all';
    const fEtapa = document.getElementById('filter-etapa')?.value || 'all';

    let anemiaSi = null;
    if (fEtapa === 'anemia_si') {
      anemiaSi = new Set();
      this.segAnemia.forEach(s => { if (s.actividad === 'DX ANEMIA DEFINITIVO' && String(s.valor || '').toUpperCase().includes('SI')) anemiaSi.add(String(s.dni_paciente)); });
      this.segCred.forEach(s => { if (String(s.actividad || '').includes('DX ANEMIA') && String(s.valor || '').toUpperCase().includes('SI')) anemiaSi.add(String(s.dni_paciente)); });
    }

    return this.pacientes.filter(p => {
      if (fTipo !== 'all' && p.tipo_seguimiento !== fTipo) return false;
      if (fSexo !== 'all' && p.sexo !== fSexo) return false;
      if (fCom !== 'all' && (p.comunidad || '').trim().toUpperCase() !== fCom) return false;
      if (fEtapa !== 'all') {
        const age = Utils.calculateExactAge(p.fecha_nacimiento);
        if (fEtapa === 'rn' && age.totalDays > 29) return false;
        if (fEtapa === '1_11m' && (age.years > 0 || age.totalDays <= 29)) return false;
        if (fEtapa === '1_4a' && age.years < 1) return false;
        if (fEtapa === 'anemia_si' && !anemiaSi.has(String(p.id))) return false;
      }
      return true;
    });
  },

  updateDashboard() {
    const filtered = this.getFilteredPacientes();
    const dnis = new Set(filtered.map(p => String(p.id)));
    const fCred = this.segCred.filter(s => dnis.has(String(s.dni_paciente)));
    const fAnemia = this.segAnemia.filter(s => dnis.has(String(s.dni_paciente)));

    document.getElementById('stat-total-pacientes').innerText = filtered.length;
    document.getElementById('stat-termino').innerText = filtered.filter(p => p.tipo_seguimiento === 'termino').length;
    document.getElementById('stat-bpn').innerText = filtered.filter(p => p.tipo_seguimiento === 'bpn').length;

    // 1. Demografía
    this.renderChart('chart-demografia', 'bar', {
      labels: ['A Término', 'BPN / Prematuros'],
      datasets: [
        { label: 'M', data: [filtered.filter(p => p.tipo_seguimiento === 'termino' && p.sexo === 'M').length, filtered.filter(p => p.tipo_seguimiento === 'bpn' && p.sexo === 'M').length], backgroundColor: 'rgba(15,118,110,0.82)', borderRadius: 8 },
        { label: 'F', data: [filtered.filter(p => p.tipo_seguimiento === 'termino' && p.sexo === 'F').length, filtered.filter(p => p.tipo_seguimiento === 'bpn' && p.sexo === 'F').length], backgroundColor: 'rgba(225,29,72,0.75)', borderRadius: 8 }
      ]
    }, { scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } });

    // 2. Anemia
    let no = 0, si = 0, obs = 0;
    const countDx = (val) => {
      const v = String(val || '').toUpperCase().trim();
      if (v.includes('SI')) si++;
      else if (v.includes('NO')) no++;
      else if (v.includes('OBSERVADO')) obs++;
    };
    fAnemia.forEach(s => { if (s.actividad === 'DX ANEMIA DEFINITIVO') countDx(s.valor); });
    fCred.forEach(s => { if (String(s.actividad || '').includes('DX ANEMIA')) countDx(s.valor); });
    this.renderChart('chart-anemia', 'doughnut', {
      labels: ['Sin Anemia', 'Con Anemia', 'Observado'],
      datasets: [{ data: [no, si, obs], backgroundColor: ['#10b981', '#e11d48', '#f59e0b'], borderWidth: 0 }]
    }, { cutout: '66%', plugins: { legend: { position: 'bottom' } } });

    // 3. Vacunas
    const vLabels = ['BCG', 'HVB', 'ROTA 1', 'ROTA 2', 'PENTA 1', 'PENTA 2', 'PENTA 3', 'VARICELA'];
    const vData = vLabels.map(lbl => {
      if (!filtered.length) return 0;
      const norm = Utils.normalizeActName(lbl);
      const count = filtered.filter(p => fCred.some(s => String(s.dni_paciente) === String(p.id) && Utils.normalizeActName(s.actividad).startsWith(norm) && s.fecha_realizada)).length;
      return Math.round((count / filtered.length) * 100);
    });
    this.renderChart('chart-vacunas', 'bar', {
      labels: vLabels,
      datasets: [{ label: '% Cobertura', data: vData, backgroundColor: 'rgba(2,132,199,0.82)', borderRadius: 6 }]
    }, { indexAxis: 'y', scales: { x: { beginAtZero: true, max: 100 } }, plugins: { legend: { display: false } } });

    // 4. CRED por etapa
    const cGroups = [
      { lbl: 'RN', match: m => m === 'RN' },
      { lbl: '1-11m', match: m => /^[0-9]+ MES/.test(m) && !['12 MESES','15 MESES','18 MESES','24 MESES','30 MESES','36 MESES','48 MESES'].includes(m) },
      { lbl: '1 Año', match: m => ['12 MESES','15 MESES','18 MESES','21 MESES'].includes(m) },
      { lbl: '2 Años', match: m => ['24 MESES','30 MESES'].includes(m) },
      { lbl: '3 Años', match: m => ['36 MESES','42 MESES'].includes(m) },
      { lbl: '4 Años', match: m => ['48 MESES','54 MESES'].includes(m) }
    ];
    const cData = cGroups.map(g => {
      const items = fCred.filter(s => g.match(Utils.normalizeMesControl(s.mes_control)) && String(s.actividad || '').includes('CRED'));
      if (!items.length) return 0;
      return Math.round((items.filter(s => s.fecha_realizada).length / items.length) * 100);
    });
    this.renderChart('chart-cred', 'bar', {
      labels: cGroups.map(g => g.lbl),
      datasets: [{ label: '% Avance', data: cData, backgroundColor: 'rgba(13,148,136,0.82)', borderRadius: 8 }]
    }, { scales: { y: { beginAtZero: true, max: 100 } }, plugins: { legend: { display: false } } });

    this.renderPacientesTable();
  },

  renderChart(canvasId, type, data, extraOptions = {}) {
    const canvas = document.getElementById(canvasId);
    if (!canvas) return;
    if (this.charts[canvasId]) this.charts[canvasId].destroy();
    this.charts[canvasId] = new Chart(canvas.getContext('2d'), {
      type,
      data,
      options: { responsive: true, maintainAspectRatio: false, ...extraOptions }
    });
  },

  calcChildProgress(p) {
    if (!p?.fecha_nacimiento) return 0;
    const catalog = p.tipo_seguimiento === 'bpn' ? CredCatalog.bpn : CredCatalog.termino;
    const todayIso = new Date().toISOString().split('T')[0];
    const doneKeys = new Set();
    this.segCred.forEach(s => {
      if (String(s.dni_paciente) === String(p.id) && (s.fecha_realizada || s.valor)) {
        doneKeys.add(`${Utils.normalizeMesControl(s.mes_control)}|${Utils.normalizeActName(s.actividad)}`);
      }
    });
    let totalDue = 0;
    let doneDue = 0;
    Object.values(catalog).forEach(acts => {
      acts.forEach(act => {
        if (act.type === 'auto' || Utils.isAutoDaysActivity(act.name)) return;
        const fSug = Utils.calculateScheduledDate(p.fecha_nacimiento, act.mes || 'RN', act.name);
        if (!fSug || fSug > todayIso) return;
        totalDue++;
        const key = `${Utils.normalizeMesControl(act.mes || 'RN')}|${Utils.normalizeActName(act.name)}`;
        if (doneKeys.has(key)) doneDue++;
      });
    });
    return totalDue > 0 ? Math.round((doneDue / totalDue) * 100) : 100;
  },

  renderPacientesTable() {
    const tbody = document.getElementById('pacientes-table-body');
    const pag = document.getElementById('pacientes-pagination');
    if (!tbody) return;
    const q = (document.getElementById('global-search')?.value || '').toLowerCase().trim();
    const list = this.getFilteredPacientes().filter(p => {
      if (!q) return true;
      return `${p.id} ${p.nombres} ${p.hc} ${p.comunidad || ''}`.toLowerCase().includes(q);
    });

    if (list.length === 0) {
      tbody.innerHTML = `<tr><td colspan="7" style="text-align:center; padding:32px; color:var(--slate-500);">No se encontraron niños con los filtros aplicados.</td></tr>`;
      pag.innerHTML = '';
      return;
    }

    const totalPages = Math.max(1, Math.ceil(list.length / this.pacientesPageSize));
    if (this.pacientesPage > totalPages) this.pacientesPage = totalPages;
    const start = (this.pacientesPage - 1) * this.pacientesPageSize;
    const items = list.slice(start, start + this.pacientesPageSize);
    const isAdmin = SupaApi.isAdmin();

    tbody.innerHTML = items.map(p => {
      const age = Utils.calculateExactAge(p.fecha_nacimiento);
      const badge = p.tipo_seguimiento === 'bpn'
        ? '<span class="badge badge-warning">BPN / Prem.</span>'
        : '<span class="badge badge-success">A Término</span>';
      const prog = this.calcChildProgress(p);
      const progCls = prog >= 80 ? 'high' : (prog >= 50 ? 'mid' : 'low');
      const progHtml = `<div class="mini-progress-wrap" title="Avance de controles y vacunas vencidos hasta hoy"><div class="mini-progress-track"><div class="mini-progress-fill ${progCls}" style="width:${prog}%"></div></div><span class="mini-progress-lbl">${prog}%</span></div>`;
      return `
        <tr>
          <td><strong>${p.hc || '-'}</strong></td>
          <td>${p.id}</td>
          <td><strong>${p.nombres}</strong>${progHtml}</td>
          <td>${age.text}</td>
          <td>${badge}</td>
          ${isAdmin ? `<td class="admin-only-col">${SupaApi.getEessNameById(p.eess_id)}</td>` : ''}
          <td>
            <div class="row-actions">
              <button class="btn btn-soft btn-sm" onclick="window.location.hash='#seguimiento-cred?dni=${encodeURIComponent(p.id)}'">📈 CRED</button>
              <button class="btn btn-danger-soft btn-sm" onclick="window.location.hash='#seguimiento-anemia?dni=${encodeURIComponent(p.id)}'">🩸 Anemia</button>
              <button class="btn btn-outline btn-sm" onclick="App.openEditPacienteModal('${p.id}')">✏️</button>
            </div>
          </td>
        </tr>`;
    }).join('');

    pag.innerHTML = `
      <span>Mostrando <strong>${start + 1}-${Math.min(start + this.pacientesPageSize, list.length)}</strong> de <strong>${list.length}</strong> niños</span>
      ${totalPages > 1 ? `
        <div class="pagination-controls">
          <button class="btn btn-outline btn-sm" ${this.pacientesPage <= 1 ? 'disabled' : ''} onclick="App.pacientesPage--; App.renderPacientesTable();">⬅️ Anterior</button>
          <span>Página <strong>${this.pacientesPage}</strong> / ${totalPages}</span>
          <button class="btn btn-outline btn-sm" ${this.pacientesPage >= totalPages ? 'disabled' : ''} onclick="App.pacientesPage++; App.renderPacientesTable();">Siguiente ➡️</button>
        </div>` : ''}
    `;
  },

  // ==================== ALERTAS Y AGENDA 2.0 ====================
  computeAlerts(range = 'vencidos_y_proximos', tipo = 'all', comunidad = 'all', search = '') {
    const today = new Date(); today.setHours(12, 0, 0, 0);
    const byDni = new Map();
    this.segCred.forEach(s => {
      const k = String(s.dni_paciente);
      if (!byDni.has(k)) byDni.set(k, []);
      byDni.get(k).push(s);
    });

    const out = [];
    this.pacientes.forEach(p => {
      if (!p.fecha_nacimiento) return;
      if (comunidad !== 'all' && (p.comunidad || '').trim().toUpperCase() !== comunidad) return;
      const catalog = p.tipo_seguimiento === 'bpn' ? CredCatalog.bpn : CredCatalog.termino;
      const pSegs = byDni.get(String(p.id)) || [];

      Object.keys(catalog).forEach(tab => {
        (catalog[tab] || []).forEach(act => {
          if (act.type === 'auto' || Utils.isAutoDaysActivity(act.name)) return;
          const up = act.name.toUpperCase();
          const isCred = up.includes('CRED');
          const isVac = up.includes('BCG') || up.includes('HVB') || up.includes('PENTA') || up.includes('IPV') || up.includes('NEUMO') || up.includes('ROTA') || up.includes('SPR') || up.includes('VARICELA') || up.includes('AMA') || up.includes('DPT') || up.includes('INFLUENZA');
          const isVis = up.includes('V.D') || up.includes('V,D') || up.includes('2-7 DIAS');
          const isHierro = up.includes('HIERRO') || up.includes('DOSAJE');
          if (!isCred && !isVac && !isVis && !isHierro) return;

          if (tipo === 'cred' && !isCred) return;
          if (tipo === 'vacunas' && !isVac) return;
          if (tipo === 'visitas' && !isVis) return;
          if (tipo === 'hierro' && !isHierro) return;

          const normAct = Utils.normalizeActName(act.name);
          const normMes = Utils.normalizeMesControl(act.mes || 'RN');
          const done = pSegs.some(s => Utils.normalizeActName(s.actividad) === normAct && Utils.normalizeMesControl(s.mes_control) === normMes && (s.fecha_realizada || s.valor));
          if (done) return;

          const fechaSug = Utils.calculateScheduledDate(p.fecha_nacimiento, act.mes || 'RN', act.name);
          if (!fechaSug) return;
          const parts = fechaSug.split('-');
          const sugDate = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 12, 0, 0);
          const diffDays = Math.round((sugDate - today) / 86400000);

          let ok = false;
          if (range === 'vencidos_y_proximos') ok = diffDays >= -90 && diffDays <= 7;
          else if (range === 'solo_vencidos') ok = diffDays >= -90 && diffDays < 0;
          else if (range === 'proximos_7') ok = diffDays >= 0 && diffDays <= 7;
          else if (range === 'proximos_15') ok = diffDays >= 0 && diffDays <= 15;
          if (!ok) return;

          if (search && !`${p.nombres} ${p.hc} ${p.comunidad || ''} ${act.name}`.toLowerCase().includes(search)) return;
          out.push({ paciente: p, tab, act, fechaSug, diffDays, isVis, isVac });
        });
      });
    });

    out.sort((a, b) => a.diffDays - b.diffDays);
    return out;
  },

  updateNavAlertCount() {
    const all = this.computeAlerts('vencidos_y_proximos', 'all', 'all', '');
    document.getElementById('stat-alertas').innerText = all.length;
    const badge = document.getElementById('nav-alert-count');
    if (badge) {
      badge.innerText = all.length > 99 ? '99+' : all.length;
      badge.style.display = all.length > 0 ? 'inline-block' : 'none';
    }
    document.getElementById('ag-kpi-vencidos').innerText = all.filter(a => a.diffDays < 0).length;
    document.getElementById('ag-kpi-semana').innerText = all.filter(a => a.diffDays >= 0 && a.diffDays <= 7).length;
    document.getElementById('ag-kpi-visitas').innerText = all.filter(a => a.isVis).length;
    document.getElementById('ag-kpi-vacunas').innerText = all.filter(a => a.isVac).length;
  },

  renderAgenda() {
    const range = document.getElementById('agenda-filter-range')?.value || 'vencidos_y_proximos';
    const tipo = document.getElementById('agenda-filter-tipo')?.value || 'all';
    const com = document.getElementById('agenda-filter-comunidad')?.value || 'all';
    const q = (document.getElementById('agenda-search')?.value || '').toLowerCase().trim();

    this.currentAlerts = this.computeAlerts(range, tipo, com, q);
    const tbody = document.getElementById('agenda-table-body');
    const summary = document.getElementById('agenda-summary');
    const emptySvg = document.getElementById('agenda-empty-svg');

    // Chips de Visitas Domiciliarias agrupadas por Comunidad / Sector (compacto y desplegable)
    const chipsWrap = document.getElementById('agenda-com-chips');
    if (chipsWrap) {
      const allVisitas = this.computeAlerts(range, 'visitas', 'all', '');
      const byCom = {};
      allVisitas.forEach(a => {
        const c = (a.paciente.comunidad || 'SIN COMUNIDAD').trim().toUpperCase();
        byCom[c] = (byCom[c] || 0) + 1;
      });
      const sorted = Object.entries(byCom).sort((a, b) => b[1] - a[1]);
      if (sorted.length > 0) {
        const MAX_CHIPS = 6;
        const expanded = !!this.agendaComChipsExpanded;
        const visibleChips = expanded ? sorted : sorted.slice(0, MAX_CHIPS);
        const hiddenCount = Math.max(0, sorted.length - MAX_CHIPS);
        const isFilteredByCom = com && com !== 'all';

        const clearBtn = isFilteredByCom
          ? `<button type="button" class="com-chip-toggle" onclick="App.clearAgendaComFilter()">✕ Quitar filtro</button>`
          : '';
        const toggleBtn = hiddenCount > 0
          ? `<button type="button" class="com-chip-toggle" onclick="App.toggleAgendaComChips()">${expanded ? '🔼 Mostrar menos' : `🔽 Ver todas (${sorted.length})`}</button>`
          : '';

        chipsWrap.style.display = 'block';
        chipsWrap.innerHTML =
          `<div class="com-chips-header">` +
            `<span class="com-chips-title">🏠 Visitas domiciliarias por Comunidad / Sector (${sorted.length} zonas — clic para filtrar):</span>` +
            `<div class="com-chips-actions">${clearBtn}${toggleBtn}</div>` +
          `</div>` +
          `<div class="com-chips-bar ${expanded ? 'expanded' : ''}">` +
          visibleChips.map(([cName, cnt]) => {
            const active = (com === cName && tipo === 'visitas') ? 'active' : '';
            const safeC = cName.replace(/'/g, "\\'");
            const safeTitle = cName.replace(/"/g, '&quot;');
            return `<button type="button" class="com-chip ${active}" title="${safeTitle}" onclick="App.filterAgendaByComunidad('${safeC}')"><span class="com-chip-label">${cName}</span><span class="com-chip-count">${cnt}</span></button>`;
          }).join('') +
          (!expanded && hiddenCount > 0
            ? `<button type="button" class="com-chip-toggle" onclick="App.toggleAgendaComChips()">+${hiddenCount} zonas más…</button>`
            : '') +
          `</div>`;
      } else {
        chipsWrap.style.display = 'none';
      }
    }

    summary.innerHTML = `Mostrando <strong>${this.currentAlerts.length}</strong> alertas en este filtro.`;
    if (this.currentAlerts.length === 0) {
      tbody.innerHTML = '';
      emptySvg.style.display = 'block';
      emptySvg.innerHTML = Svgs.allClear() + '<p style="margin-top:8px; color:var(--green); font-weight:700;">¡Todo al día en este rango!</p>';
      return;
    }
    emptySvg.style.display = 'none';

    const eessName = SupaApi.eess?.nombre || 'Establecimiento de Salud';
    tbody.innerHTML = this.currentAlerts.slice(0, 150).map((a, idx) => {
      const p = a.paciente;
      const age = Utils.calculateExactAge(p.fecha_nacimiento);
      const estado = a.diffDays < 0
        ? `<span class="badge badge-danger">🔴 Vencido ${Math.abs(a.diffDays)}d</span>`
        : (a.diffDays === 0 ? `<span class="badge badge-warning">🟡 HOY</span>` : `<span class="badge badge-info">🟢 En ${a.diffDays}d</span>`);
      const phones = Utils.extractPhoneNumbers(p.celular_madre);
      const msg = encodeURIComponent(`Hola, le escribimos de ${eessName} (CRED) para recordarle "${a.act.name}" de ${p.nombres} programado para el ${Utils.formatDateToShow(a.fechaSug)}.`);
      let telHtml = '';
      if (phones.length === 1) {
        telHtml = `<div class="row-actions"><span class="phone-list-text">${phones[0]}</span><a href="https://wa.me/51${phones[0]}?text=${msg}" target="_blank" class="btn btn-soft btn-sm">📱 WA</a></div>`;
      } else if (phones.length > 1) {
        telHtml = `<div class="phone-cell-stack">
          <span class="phone-list-text">${phones.join('<br>')}</span>
          <button type="button" class="btn btn-soft btn-sm" onclick="App.openWhatsAppPicker(${idx})">📱 WA <span class="phone-count-badge">${phones.length}</span></button>
        </div>`;
      } else {
        telHtml = `<span style="color:var(--slate-400);">${p.celular_madre || 'Sin cel.'}</span>`;
      }
      const mapsUrl = Utils.getGoogleMapsUrl(p);
      const hasExactGps = Utils.hasExactCoords(p);
      const mapsBtn = hasExactGps
        ? `<a href="visitas.html?dni=${encodeURIComponent(p.id)}" target="_blank" rel="noopener" class="btn btn-soft btn-sm" title="Abrir ruta paso a paso en CRED Visitas">🧭 Cómo llegar</a>`
        : `<a href="${mapsUrl}" target="_blank" rel="noopener" class="btn btn-outline btn-sm" title="Buscar dirección aproximada en Google Maps (sin GPS exacto aún)">🗺️ Buscar</a>`;
      const refLine = p.referencia ? `<br><span style="font-size:11px; color:var(--slate-400);">📍 ${p.referencia}</span>` : '';
      return `
        <tr>
          <td><strong>${p.nombres}</strong><br><span style="font-size:11.5px; color:var(--slate-500);">HC: ${p.hc || '-'} ${p.comunidad ? `| ${p.comunidad}` : ''}</span>${refLine}</td>
          <td>${age.text}</td>
          <td><strong>${a.act.name}</strong><br><span style="font-size:11.5px; color:var(--slate-500);">${a.act.mes}</span></td>
          <td>${Utils.formatDateToShow(a.fechaSug)}</td>
          <td>${estado}</td>
          <td>${telHtml}</td>
          <td><div class="row-actions">${mapsBtn}<button class="btn btn-primary btn-sm" onclick="App.activeTimelineTab='${a.tab}'; window.location.hash='#seguimiento-cred?dni=${encodeURIComponent(p.id)}'">📈 Ir</button></div></td>
        </tr>`;
    }).join('');
    if (this.agendaMapOpen) {
      this.renderAgendaMap();
    }
  },

  // ==================== MAPAS LEAFLET (UBICACIÓN Y SECTORIZACIÓN) ====================
  DEFAULT_MAP_CENTER: [-13.5290, -71.9380], // Cusco / San Sebastián

  createBaseLayers() {
    const streets = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: 'Calles &copy; Esri'
    });
    const sat = L.tileLayer('https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}', {
      maxZoom: 19,
      attribution: 'Satélite &copy; Esri'
    });
    const osmHot = L.tileLayer('https://{s}.tile.openstreetmap.fr/hot/{z}/{x}/{y}.png', {
      maxZoom: 19,
      attribution: '&copy; OpenStreetMap HOT'
    });
    return { streets, sat, osmHot };
  },

  initPickerMap(prefix, latVal = null, lngVal = null) {
    if (typeof L === 'undefined') return;
    const container = document.getElementById(`${prefix}-map`);
    if (!container) return;

    this._pickerMaps = this._pickerMaps || {};
    const lat = (latVal !== null && latVal !== '' && Number.isFinite(Number(latVal))) ? Number(latVal) : null;
    const lng = (lngVal !== null && lngVal !== '' && Number.isFinite(Number(lngVal))) ? Number(lngVal) : null;
    const hasCoords = lat !== null && lng !== null;
    const startCenter = hasCoords ? [lat, lng] : this.DEFAULT_MAP_CENTER;
    const startZoom = hasCoords ? 17 : 14;

    if (!this._pickerMaps[prefix]) {
      const { streets, sat, osmHot } = this.createBaseLayers();
      const map = L.map(container, { layers: [streets] }).setView(startCenter, startZoom);
      L.control.layers({ '🗺️ Calles (Esri)': streets, '🛰️ Satélite': sat, '🌍 OSM HOT': osmHot }, null, { position: 'topright' }).addTo(map);
      map.on('click', (ev) => {
        this.setPickerCoords(prefix, ev.latlng.lat, ev.latlng.lng, false);
      });
      this._pickerMaps[prefix] = { map, marker: null };

      // Sincronizar edición manual en inputs lat/lng
      ['lat', 'lng'].forEach(axis => {
        const el = document.getElementById(`${prefix}-${axis}`);
        el?.addEventListener('change', () => {
          const la = parseFloat(document.getElementById(`${prefix}-lat`)?.value);
          const ln = parseFloat(document.getElementById(`${prefix}-lng`)?.value);
          if (Number.isFinite(la) && Number.isFinite(ln)) {
            this.setPickerCoords(prefix, la, ln, true);
          }
        });
      });
      // Pegar link de Google Maps / coordenadas automáticamente
      document.getElementById(`${prefix}-map-link`)?.addEventListener('paste', () => {
        setTimeout(() => this.applyMapLink(prefix), 60);
      });
    }

    const state = this._pickerMaps[prefix];
    if (hasCoords) {
      this.setPickerCoords(prefix, lat, lng, true);
    } else {
      if (state.marker) {
        state.map.removeLayer(state.marker);
        state.marker = null;
      }
      state.map.setView(startCenter, startZoom);
      const latEl = document.getElementById(`${prefix}-lat`);
      const lngEl = document.getElementById(`${prefix}-lng`);
      if (latEl) latEl.value = '';
      if (lngEl) lngEl.value = '';
    }
    setTimeout(() => state.map.invalidateSize(), 180);
  },

  setPickerCoords(prefix, lat, lng, pan = true) {
    const la = Number(Number(lat).toFixed(6));
    const ln = Number(Number(lng).toFixed(6));
    const latEl = document.getElementById(`${prefix}-lat`);
    const lngEl = document.getElementById(`${prefix}-lng`);
    if (latEl) latEl.value = la;
    if (lngEl) lngEl.value = ln;

    const state = this._pickerMaps && this._pickerMaps[prefix];
    if (!state) return;
    if (!state.marker) {
      state.marker = L.marker([la, ln], { draggable: true }).addTo(state.map);
      state.marker.on('dragend', () => {
        const pos = state.marker.getLatLng();
        this.setPickerCoords(prefix, pos.lat, pos.lng, false);
      });
    } else {
      state.marker.setLatLng([la, ln]);
    }
    if (pan) {
      state.map.setView([la, ln], Math.max(state.map.getZoom(), 17));
    }
  },

  clearPickerCoords(prefix) {
    const latEl = document.getElementById(`${prefix}-lat`);
    const lngEl = document.getElementById(`${prefix}-lng`);
    const linkEl = document.getElementById(`${prefix}-map-link`);
    if (latEl) latEl.value = '';
    if (lngEl) lngEl.value = '';
    if (linkEl) linkEl.value = '';
    const state = this._pickerMaps && this._pickerMaps[prefix];
    if (state && state.marker) {
      state.map.removeLayer(state.marker);
      state.marker = null;
    }
  },

  applyMapLink(prefix) {
    const raw = document.getElementById(`${prefix}-map-link`)?.value || '';
    const coords = Utils.parseGoogleMapsCoords(raw);
    if (!coords) {
      if (raw.trim()) {
        Utils.showToast('No se detectaron coordenadas válidas. Pega un link de Google Maps o "-13.5321, -71.9084".', 'warning');
      }
      return;
    }
    this.setPickerCoords(prefix, coords.lat, coords.lng, true);
    Utils.showToast(`Ubicación fijada: ${coords.lat}, ${coords.lng}`, 'success');
  },

  // ==================== CAPTURAR UBICACIÓN GPS (VISTA DE CAMPO) ====================
  captureDeviceGps(prefix = 'gps') {
    if (!navigator.geolocation) {
      Utils.showAlert('GPS no disponible', 'Tu navegador o dispositivo no soporta geolocalización.', 'warning');
      return;
    }
    const msgEl = prefix === 'gps' ? document.getElementById('gps-accuracy-msg') : null;
    const btnEl = prefix === 'gps' ? document.getElementById('btn-gps-capture') : null;
    if (btnEl) {
      btnEl.disabled = true;
      btnEl.innerText = '📡 Obteniendo ubicación GPS…';
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.innerText = '📍 Capturar mi ubicación GPS actual';
        }
        const lat = Number(pos.coords.latitude.toFixed(6));
        const lng = Number(pos.coords.longitude.toFixed(6));
        const acc = Math.round(pos.coords.accuracy || 0);
        this.setPickerCoords(prefix, lat, lng, true);
        if (msgEl) {
          msgEl.style.display = 'block';
          if (acc > 50) {
            msgEl.className = 'gps-accuracy-msg weak';
            msgEl.innerHTML = `⚠️ Ubicación tomada con señal débil (precisión: <strong>±${acc} m</strong>). Acércate a la puerta o arrastra el pin sobre la casa.`;
          } else {
            msgEl.className = 'gps-accuracy-msg good';
            msgEl.innerHTML = `✅ Ubicación exacta capturada (precisión: <strong>±${acc} m</strong>). Ahora presiona <strong>Guardar Ubicación</strong>.`;
          }
        } else {
          Utils.showToast(`GPS capturado (±${acc} m)`, acc > 50 ? 'warning' : 'success');
        }
      },
      (err) => {
        if (btnEl) {
          btnEl.disabled = false;
          btnEl.innerText = '📍 Capturar mi ubicación GPS actual';
        }
        const reason = err.code === 1
          ? 'Permiso de ubicación denegado. Activa el GPS en los permisos del navegador.'
          : err.code === 2
            ? 'No se pudo obtener la señal GPS. Intenta salir al exterior.'
            : 'Se agotó el tiempo de espera del GPS. Intenta nuevamente.';
        Utils.showAlert('No se pudo capturar GPS', reason, 'warning');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  },

  renderGpsSearchList() {
    const q = (document.getElementById('gps-search')?.value || '').toLowerCase().trim();
    const onlyMissing = !!document.getElementById('gps-only-missing')?.checked;
    const listWrap = document.getElementById('gps-results-list');
    const statsEl = document.getElementById('gps-stats-badge');
    if (!listWrap) return;

    const total = this.pacientes.length;
    const withGps = this.pacientes.filter(p => Utils.hasExactCoords(p)).length;
    if (statsEl) {
      statsEl.innerText = `${withGps} / ${total} con GPS`;
    }

    const filtered = this.pacientes.filter(p => {
      if (onlyMissing && Utils.hasExactCoords(p)) return false;
      if (!q) return true;
      return `${p.id} ${p.hc || ''} ${p.nombres || ''} ${p.comunidad || ''} ${p.referencia || ''}`.toLowerCase().includes(q);
    });

    if (filtered.length === 0) {
      listWrap.innerHTML = `<div style="padding:18px; text-align:center; color:var(--slate-500); font-size:13.5px;">No se encontraron niños con ese filtro.</div>`;
      return;
    }

    const selectedId = this._gpsPacienteId ? String(this._gpsPacienteId) : '';
    listWrap.innerHTML = filtered.slice(0, 60).map(p => {
      const hasGps = Utils.hasExactCoords(p);
      const sel = String(p.id) === selectedId ? 'selected' : '';
      const safeId = String(p.id).replace(/'/g, "\\'");
      return `
        <div class="gps-result-item ${sel}" onclick="App.selectPacienteForGps('${safeId}')">
          <div class="gps-result-main">
            <div class="gps-result-title">${p.nombres}</div>
            <div class="gps-result-sub">DNI/CNV: ${p.id} · HC: ${p.hc || '-'}${p.comunidad ? ` · ${p.comunidad}` : ''}${p.referencia ? ` — ${p.referencia}` : ''}</div>
          </div>
          <span class="badge ${hasGps ? 'badge-success' : 'badge-warning'}">${hasGps ? '🟢 Con GPS' : '🟡 Sin GPS'}</span>
        </div>`;
    }).join('');
  },

  selectPacienteForGps(dni) {
    const p = this.pacientes.find(x => String(x.id) === String(dni));
    if (!p) return;
    this._gpsPacienteId = p.id;
    const card = document.getElementById('gps-selected-card');
    if (card) card.style.display = 'block';

    const age = Utils.calculateExactAge(p.fecha_nacimiento);
    const hasGps = Utils.hasExactCoords(p);
    document.getElementById('gps-p-name').innerText = p.nombres;
    document.getElementById('gps-p-meta').innerText = `DNI/CNV: ${p.id} • HC: ${p.hc || '-'} • Edad: ${age.text}`;
    const st = document.getElementById('gps-p-status');
    st.className = `badge ${hasGps ? 'badge-success' : 'badge-warning'}`;
    st.innerText = hasGps ? '🟢 Con GPS guardado' : '🟡 Sin ubicación GPS';

    const mapsBtn = document.getElementById('gps-p-open-maps');
    if (hasGps) {
      mapsBtn.href = Utils.getGoogleMapsUrl(p);
      mapsBtn.style.display = 'inline-flex';
    } else {
      mapsBtn.style.display = 'none';
    }

    const msgEl = document.getElementById('gps-accuracy-msg');
    if (msgEl) msgEl.style.display = 'none';

    document.getElementById('gps-referencia').value = p.referencia || '';
    this.populateSectorSelect('gps-comunidad', p.eess_id || SupaApi.perfil?.eess_id, p.comunidad || '');
    this.renderGpsSearchList();

    setTimeout(() => {
      this.initPickerMap('gps', hasGps ? p.latitud : null, hasGps ? p.longitud : null);
      card?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  },

  clearGpsSelection() {
    this._gpsPacienteId = null;
    const card = document.getElementById('gps-selected-card');
    if (card) card.style.display = 'none';
    this.renderGpsSearchList();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  async saveGpsUbicacion() {
    const id = this._gpsPacienteId;
    if (!id) return;
    const lat = document.getElementById('gps-lat')?.value;
    const lng = document.getElementById('gps-lng')?.value;
    const comunidad = document.getElementById('gps-comunidad')?.value || '';
    const referencia = document.getElementById('gps-referencia')?.value || '';
    try {
      const updated = await SupaApi.updatePacienteUbicacion(id, {
        comunidad,
        referencia,
        latitud: lat !== '' ? lat : null,
        longitud: lng !== '' ? lng : null
      });
      const idx = this.pacientes.findIndex(x => String(x.id) === String(id));
      if (idx >= 0) this.pacientes[idx] = { ...this.pacientes[idx], ...updated };
      this.populateCommunities();
      this.selectPacienteForGps(id);
      Utils.showToast('Ubicación del niño guardada correctamente', 'success');
    } catch (err) {
      Utils.showAlert('Error al guardar ubicación', err.message, 'error');
    }
  },

  toggleAgendaMap() {
    this.agendaMapOpen = !this.agendaMapOpen;
    const wrap = document.getElementById('agenda-map-wrap');
    const btn = document.getElementById('btn-toggle-agenda-map');
    if (wrap) wrap.style.display = this.agendaMapOpen ? 'block' : 'none';
    if (btn) btn.innerText = this.agendaMapOpen ? '🙈 Ocultar Mapa' : '🗺️ Ver Mapa de Visitas';
    if (this.agendaMapOpen) {
      setTimeout(() => this.renderAgendaMap(), 120);
    }
  },

  renderAgendaMap() {
    if (typeof L === 'undefined') return;
    const container = document.getElementById('agenda-map');
    const infoEl = document.getElementById('agenda-map-info');
    if (!container) return;

    if (!this._agendaMap) {
      const { streets, sat, osmHot } = this.createBaseLayers();
      this._agendaMap = L.map(container, { layers: [streets] }).setView(this.DEFAULT_MAP_CENTER, 14);
      L.control.layers({ '🗺️ Calles (Esri)': streets, '🛰️ Satélite': sat, '🌍 OSM HOT': osmHot }, null, { position: 'topright' }).addTo(this._agendaMap);
      this._agendaMapLayer = L.layerGroup().addTo(this._agendaMap);
    }
    this._agendaMapLayer.clearLayers();

    // Agrupar alertas por paciente (para no superponer pines del mismo niño)
    const byPaciente = new Map();
    (this.currentAlerts || []).forEach(a => {
      if (!Utils.hasExactCoords(a.paciente)) return;
      const pid = String(a.paciente.id);
      if (!byPaciente.has(pid)) {
        byPaciente.set(pid, { paciente: a.paciente, alerts: [] });
      }
      byPaciente.get(pid).alerts.push(a);
    });

    const totalPacientes = new Set((this.currentAlerts || []).map(a => String(a.paciente.id))).size;
    const eessName = SupaApi.eess?.nombre || 'Establecimiento de Salud';
    const bounds = [];

    byPaciente.forEach(({ paciente: p, alerts }) => {
      const lat = Number(p.latitud);
      const lng = Number(p.longitud);
      bounds.push([lat, lng]);

      const minDiff = Math.min(...alerts.map(x => x.diffDays));
      const color = minDiff < 0 ? '#e11d48' : (minDiff <= 7 ? '#d97706' : '#059669');
      const age = Utils.calculateExactAge(p.fecha_nacimiento);
      const firstAlert = alerts[0];
      const phones = Utils.extractPhoneNumbers(p.celular_madre);
      const mapsUrl = Utils.getGoogleMapsUrl(p);
      const waMsg = encodeURIComponent(`Hola, le escribimos de ${eessName} (CRED) para recordarle "${firstAlert.act.name}" de ${p.nombres}.`);
      const waHtml = phones.length > 0
        ? `<a href="https://wa.me/51${phones[0]}?text=${waMsg}" target="_blank" rel="noopener" class="btn btn-soft btn-sm">📱 WA</a>`
        : '';

      const actList = alerts.slice(0, 3).map(x => `• ${x.act.name} (${Utils.formatDateToShow(x.fechaSug)})`).join('<br>');
      const extraTxt = alerts.length > 3 ? `<br><em>+${alerts.length - 3} más…</em>` : '';

      const popupHtml = `
        <div class="map-popup-box">
          <strong>${p.nombres}</strong><br>
          <span style="color:#64748b;">HC: ${p.hc || '-'} · ${age.text}</span><br>
          ${p.comunidad ? `<span>📍 ${p.comunidad}${p.referencia ? ' — ' + p.referencia : ''}</span><br>` : (p.referencia ? `<span>📍 ${p.referencia}</span><br>` : '')}
          <div style="margin-top:4px;">${actList}${extraTxt}</div>
          <div class="map-popup-actions">
            <a href="${mapsUrl}" target="_blank" rel="noopener" class="btn btn-secondary btn-sm">🗺️ Google Maps</a>
            ${waHtml}
            <button type="button" class="btn btn-primary btn-sm" onclick="App.activeTimelineTab='${firstAlert.tab}'; window.location.hash='#seguimiento-cred?dni=${encodeURIComponent(p.id)}'">📈 Ir</button>
          </div>
        </div>`;

      L.circleMarker([lat, lng], {
        radius: 9,
        color: '#ffffff',
        weight: 2,
        fillColor: color,
        fillOpacity: 0.92
      }).bindPopup(popupHtml).addTo(this._agendaMapLayer);
    });

    if (infoEl) {
      infoEl.innerHTML = byPaciente.size > 0
        ? `Mostrando <strong>${byPaciente.size}</strong> de <strong>${totalPacientes}</strong> niños con ubicación GPS exacta.`
        : `Aún no hay niños con ubicación GPS exacta en este filtro. Edita un niño y marca su casa en el mapa.`;
    }

    setTimeout(() => {
      this._agendaMap.invalidateSize();
      if (bounds.length === 1) {
        this._agendaMap.setView(bounds[0], 17);
      } else if (bounds.length > 1) {
        this._agendaMap.fitBounds(bounds, { padding: [30, 30], maxZoom: 17 });
      } else {
        this._agendaMap.setView(this.DEFAULT_MAP_CENTER, 14);
      }
    }, 150);
  },

  toggleAgendaComChips() {
    this.agendaComChipsExpanded = !this.agendaComChipsExpanded;
    this.renderAgenda();
  },

  clearAgendaComFilter() {
    const comSel = document.getElementById('agenda-filter-comunidad');
    if (comSel) comSel.value = 'all';
    this.renderAgenda();
  },

  filterAgendaByComunidad(comunidad) {
    const tipoSel = document.getElementById('agenda-filter-tipo');
    const comSel = document.getElementById('agenda-filter-comunidad');
    if (comSel && comSel.value === comunidad) {
      comSel.value = 'all';
    } else {
      if (tipoSel) tipoSel.value = 'visitas';
      if (comSel) {
        const exists = [...comSel.options].some(o => o.value === comunidad);
        if (exists) comSel.value = comunidad;
        else comSel.value = 'all';
      }
    }
    this.renderAgenda();
  },

  showMultiWhatsAppModal(title, subtitle, phones, encodedMsg) {
    const itemsHtml = phones.map((num, i) => `
      <div class="wa-picker-item">
        <div>
          <div class="wa-picker-num">📱 ${num}</div>
          <div style="font-size:11.5px; color:var(--slate-500);">Celular #${i + 1}</div>
        </div>
        <a href="https://wa.me/51${num}?text=${encodedMsg}" target="_blank" rel="noopener" class="btn btn-primary btn-sm">Enviar</a>
      </div>
    `).join('');

    Swal.fire({
      title,
      html: `
        <div style="text-align:left; font-size:13px;">
          <p style="color:var(--slate-600); margin:0 0 8px 0;">${subtitle}</p>
          <div class="wa-picker-list">${itemsHtml}</div>
          <p style="font-size:11px; color:var(--slate-500); margin:12px 0 0 0;">
            💡 Si usas <strong>Enviar a todos</strong>, permite las ventanas emergentes en tu navegador para que se abran todos los chats.
          </p>
        </div>
      `,
      showCancelButton: true,
      showConfirmButton: true,
      confirmButtonText: `📤 Enviar a todos (${phones.length})`,
      cancelButtonText: 'Cerrar',
      confirmButtonColor: '#0f766e',
      width: 460
    }).then(res => {
      if (res.isConfirmed) {
        phones.forEach((num, i) => {
          setTimeout(() => {
            window.open(`https://wa.me/51${num}?text=${encodedMsg}`, '_blank', 'noopener');
          }, i * 350);
        });
      }
    });
  },

  openWhatsAppPicker(idx) {
    const a = (this.currentAlerts || [])[idx];
    if (!a) return;
    const p = a.paciente;
    const phones = Utils.extractPhoneNumbers(p.celular_madre);
    if (phones.length === 0) return;
    const eessName = SupaApi.eess?.nombre || 'Establecimiento de Salud';
    const msg = encodeURIComponent(`Hola, le escribimos de ${eessName} (CRED) para recordarle "${a.act.name}" de ${p.nombres} programado para el ${Utils.formatDateToShow(a.fechaSug)}.`);
    this.showMultiWhatsAppModal(
      `Enviar WhatsApp (${phones.length} números)`,
      `Paciente: <strong>${p.nombres}</strong><br>Actividad: <strong>${a.act.name}</strong> (${Utils.formatDateToShow(a.fechaSug)})`,
      phones,
      msg
    );
  },

  // ==================== REGISTRO PACIENTE & DUPLICADOS ====================
  setWizardStep(step) {
    this.wizardStep = Math.max(1, Math.min(3, step));
    document.querySelectorAll('.wizard-panel').forEach((el, i) => el.classList.toggle('active', i + 1 === this.wizardStep));
    document.querySelectorAll('.step-item').forEach((el, i) => {
      el.classList.remove('active', 'completed');
      if (i + 1 < this.wizardStep) el.classList.add('completed');
      if (i + 1 === this.wizardStep) el.classList.add('active');
    });
    document.getElementById('wizard-line').style.width = `${((this.wizardStep - 1) / 2) * 76}%`;
    document.getElementById('prev-step-btn').style.display = this.wizardStep === 1 ? 'none' : '';
    document.getElementById('next-step-btn').innerText = this.wizardStep === 3 ? '✅ Registrar Niño' : 'Siguiente ➡️';
    if (this.wizardStep === 1) {
      const eessSel = document.getElementById('reg-eess-select');
      if (eessSel && !eessSel._sectorBound) {
        eessSel._sectorBound = true;
        eessSel.addEventListener('change', () => this.populateSectorSelect('reg-comunidad', eessSel.value, ''));
      }
      this.populateSectorSelect('reg-comunidad', eessSel?.value || SupaApi.perfil?.eess_id, document.getElementById('reg-comunidad')?.value || '');
      setTimeout(() => this.initPickerMap('reg', document.getElementById('reg-lat')?.value, document.getElementById('reg-lng')?.value), 120);
    }
  },

  async checkDuplicateGlobal() {
    const id = document.getElementById('reg-dni').value.trim() || document.getElementById('reg-cnv').value.trim();
    const wrap = document.getElementById('reg-dup-alert-wrap');
    if (!id || id.length < 7) { wrap.style.display = 'none'; return null; }

    const found = await SupaApi.buscarPacienteGlobal(id);
    if (!found) { wrap.style.display = 'none'; return null; }

    wrap.style.display = 'block';
    if (found.mismo_eess) {
      wrap.innerHTML = `<div class="dup-alert">⚠️ El documento <strong>${found.paciente_id}</strong> ya está registrado en tu establecimiento: <strong>${found.nombres}</strong> (HC: ${found.hc}). <button type="button" class="btn btn-soft btn-sm" onclick="window.location.hash='#seguimiento-cred?dni=${encodeURIComponent(found.paciente_id)}'">Abrir Ficha</button></div>`;
    } else {
      wrap.innerHTML = `<div class="dup-alert">🏥 <strong>¡Padrón Único!</strong> Este niño (<strong>${found.nombres}</strong>) ya está registrado en <strong>${found.eess_nombre}</strong>. Solo el <strong>Administrador</strong> puede transferirlo a tu establecimiento para evitar duplicados.</div>`;
    }
    return found;
  },

  async nextWizardStep() {
    if (this.wizardStep === 1) {
      const hc = document.getElementById('reg-hc').value.trim();
      const nombres = document.getElementById('reg-nombres').value.trim();
      const fnac = document.getElementById('reg-fecha-nac').value;
      if (!hc || !nombres || !fnac) {
        Utils.showAlert('Campos Obligatorios', 'Completa Historia Clínica, Nombres y Fecha de Nacimiento.', 'warning');
        return;
      }
      const pesoEl = document.getElementById('reg-peso');
      const pesoVal = pesoEl && pesoEl.value !== '' ? parseFloat(pesoEl.value) : null;
      if (pesoVal !== null && Number.isFinite(pesoVal) && pesoVal > 20) {
        const kgSug = pesoVal >= 300 ? (pesoVal / 1000).toFixed(3) : null;
        if (kgSug) {
          const ask = await Swal.fire({
            title: '⚖️ Revisa el campo "Peso al nacer (kg)"',
            html: `Ingresaste <strong>${pesoVal}</strong> (parece estar en <strong>gramos</strong>).<br>Este campo debe ir en <strong>kilogramos</strong>: <strong>${kgSug} kg</strong>.<br><br>¿Deseas convertirlo automáticamente a <strong>${kgSug} kg</strong>?`,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonText: `Sí, usar ${kgSug} kg`,
            cancelButtonText: 'Corregir manualmente',
            confirmButtonColor: '#0f766e'
          });
          if (ask.isConfirmed) {
            pesoEl.value = kgSug;
            pesoEl.dispatchEvent(new Event('input', { bubbles: true }));
          } else {
            pesoEl.focus();
            return;
          }
        } else {
          Utils.showAlert('Revisa "Peso al nacer (kg)"', `El valor <strong>${pesoVal}</strong> no es válido para un recién nacido. Ingresa el peso en kilogramos (ej: <strong>3.420</strong>).`, 'warning');
          pesoEl.focus();
          return;
        }
      }
      const dup = await this.checkDuplicateGlobal();
      if (dup && !SupaApi.isAdmin()) {
        Utils.showAlert('Paciente Existente en la Red', `Este DNI/CNV ya pertenece a ${dup.nombres} en ${dup.eess_nombre}. No se puede duplicar; solicita al Administrador la transferencia.`, 'warning');
        return;
      }
      this.setWizardStep(2);
    } else if (this.wizardStep === 2) {
      this.setWizardStep(3);
    } else {
      const id = document.getElementById('reg-dni').value.trim() || document.getElementById('reg-cnv').value.trim() || Utils.generateTempId();
      try {
        const saved = await SupaApi.savePaciente({
          id,
          eess_id: document.getElementById('reg-eess-select').value || SupaApi.perfil.eess_id,
          hc: document.getElementById('reg-hc').value.trim(),
          tipo_doc: document.getElementById('reg-dni').value.trim() ? 'DNI' : 'CNV',
          nombres: document.getElementById('reg-nombres').value,
          sexo: document.getElementById('reg-sexo').value,
          peso_nacer: document.getElementById('reg-peso').value,
          sem_gest: document.getElementById('reg-sem-gest').value,
          fecha_nacimiento: document.getElementById('reg-fecha-nac').value,
          distrito: document.getElementById('reg-distrito').value,
          comunidad: document.getElementById('reg-comunidad').value,
          referencia: document.getElementById('reg-referencia')?.value || '',
          latitud: document.getElementById('reg-lat')?.value || null,
          longitud: document.getElementById('reg-lng')?.value || null,
          dni_madre: document.getElementById('reg-dni-madre').value,
          nombres_madre: document.getElementById('reg-nombre-madre').value,
          celular_madre: document.getElementById('reg-celular-madre').value,
          tipo_seguimiento: document.getElementById('reg-tipo-seguimiento').value
        });
        document.getElementById('registro-paciente-form').reset();
        this.clearPickerCoords('reg');
        await this.reloadData();
        if (saved._missingGeoColumns) {
          Utils.showToast('Guardado (falta ejecutar ALTER TABLE para guardar GPS/referencia)', 'warning');
        } else {
          Utils.showToast(`Paciente ${saved.nombres} guardado en tiempo real`, 'success');
        }
        window.location.hash = `#seguimiento-cred?dni=${encodeURIComponent(saved.id)}`;
      } catch (err) {
        const msg = /numeric field overflow/i.test(err.message || '')
          ? 'Revisa el campo <strong>Peso al nacer (kg)</strong>: debes ingresarlo en kilogramos (ej: <strong>3.420</strong>) y no en gramos (ej: 3420).'
          : err.message;
        Utils.showAlert('Error al registrar', msg, 'error');
      }
    }
  },

  // ==================== SEGUIMIENTO CRED ====================
  async openSeguimientoCredView(dni) {
    if (dni) {
      this.selectedPaciente = this.pacientes.find(p => String(p.id) === String(dni)) || null;
    }
    if (!this.selectedPaciente) { window.location.hash = '#dashboard'; return; }

    this.selectedPacienteCred = await SupaApi.fetchSeguimientoCredByPaciente(this.selectedPaciente.id);
    const p = this.selectedPaciente;
    const age = Utils.calculateExactAge(p.fecha_nacimiento);

    document.getElementById('cred-paciente-info').innerHTML = `
      <div class="patient-banner">
        <div>
          <h2>👶 ${p.nombres}</h2>
          <div class="patient-meta">
            <span><strong>DNI/CNV:</strong> ${p.id}</span>
            <span><strong>HC:</strong> ${p.hc}</span>
            <span><strong>Nac.:</strong> ${Utils.formatDateToShow(p.fecha_nacimiento)}</span>
            <span><strong>Edad:</strong> ${age.text}</span>
            <span><strong>Sede:</strong> ${SupaApi.getEessNameById(p.eess_id)}</span>
          </div>
        </div>
        <div class="header-btn-group">
          ${SupaApi.isAdmin() ? `<button class="btn btn-soft btn-sm" onclick="App.openTransferModal('${p.id}')">🔄 Transferir E.E.S.S.</button>` : ''}
          <button class="btn btn-soft btn-sm" onclick="window.location.hash='#carnet-minsa?dni=${encodeURIComponent(p.id)}'">📘 Carnet MINSA</button>
          <button class="btn btn-soft btn-sm" onclick="App.openMotherCard('${p.id}')">🪪 Tarjeta Madre</button>
          <button class="btn btn-danger-soft btn-sm" onclick="window.location.hash='#seguimiento-anemia?dni=${encodeURIComponent(p.id)}'">🩸 Anemia</button>
          <button class="btn btn-outline btn-sm" onclick="window.print()">🖨️ Imprimir</button>
          <button class="btn btn-outline btn-sm" onclick="App.openEditPacienteModal('${p.id}')">✏️ Editar</button>
        </div>
      </div>`;

    this.renderCredTabs();
    this.renderTimelineCred(this.activeTimelineTab);
    this.loadGrowthCharts(p.id);
  },

  // ==================== CURVA DE CRECIMIENTO (PESO Y TALLA) ====================
  async loadGrowthCharts(dni) {
    const hint = document.getElementById('growth-empty-hint');
    const wrap = document.getElementById('growth-charts-wrap');
    if (!hint || !wrap) return;
    try {
      const { missingTable, rows } = await SupaApi.fetchAntropometriaByPaciente(dni);
      if (missingTable) {
        hint.style.display = 'block';
        wrap.style.display = 'none';
        hint.innerHTML = '⚠️ Ejecuta la sección <strong>6. TABLA DE ANTROPOMETRÍA</strong> de <code>supabase_schema.sql</code> en el SQL Editor de Supabase para activar la curva de crecimiento.';
        return;
      }
      if (!rows || rows.length === 0) {
        hint.style.display = 'block';
        wrap.style.display = 'none';
        hint.innerHTML = 'Aún no hay mediciones registradas para este niño. Pulsa <strong>➕ Registrar Peso / Talla</strong> para ver su evolución.';
        return;
      }
      hint.style.display = 'none';
      wrap.style.display = 'grid';

      const labels = rows.map(r => Utils.formatDateToShow(r.fecha));
      this.renderChart('chart-peso-paciente', 'line', {
        labels,
        datasets: [{ label: 'Peso (kg)', data: rows.map(r => r.peso_kg), borderColor: '#0f766e', backgroundColor: 'rgba(15,118,110,0.14)', fill: true, tension: 0.35, pointRadius: 5, spanGaps: true }]
      }, { scales: { y: { beginAtZero: false } } });

      this.renderChart('chart-talla-paciente', 'line', {
        labels,
        datasets: [{ label: 'Talla (cm)', data: rows.map(r => r.talla_cm), borderColor: '#0284c7', backgroundColor: 'rgba(2,132,199,0.14)', fill: true, tension: 0.35, pointRadius: 5, spanGaps: true }]
      }, { scales: { y: { beginAtZero: false } } });
    } catch (err) {
      console.warn('Error cargando antropometría:', err);
    }
  },

  openAntropoModal(prefill = null) {
    const fecha = (prefill && prefill.fecha) ? Utils.formatDateToInput(prefill.fecha) : Utils.formatDateToInput(new Date().toISOString());
    document.getElementById('antropo-fecha').value = fecha;
    document.getElementById('antropo-peso').value = (prefill && prefill.peso != null && prefill.peso !== '') ? prefill.peso : '';
    document.getElementById('antropo-talla').value = (prefill && prefill.talla != null && prefill.talla !== '') ? prefill.talla : '';
    document.getElementById('antropo-obs').value = (prefill && prefill.obs) ? prefill.obs : '';
    this.updateWhoPreview('antropo-peso', 'antropo-talla', 'antropo-fecha', 'antropo-who-preview');
    document.getElementById('antropo-dialog').classList.add('active');
  },

  openAntropoForControl(fechaIso, peso = '', talla = '', obs = '') {
    this.openAntropoModal({ fecha: fechaIso, peso, talla, obs });
  },

  async saveAntropoModal() {
    const fecha = document.getElementById('antropo-fecha').value;
    const peso = document.getElementById('antropo-peso').value;
    const talla = document.getElementById('antropo-talla').value;
    const obs = document.getElementById('antropo-obs').value;
    if (!fecha || (!peso && !talla)) {
      Utils.showAlert('Datos requeridos', 'Ingresa la fecha y al menos Peso o Talla.', 'warning');
      return;
    }
    try {
      await SupaApi.upsertAntropometria({
        dni_paciente: this.selectedPaciente.id,
        fecha,
        peso_kg: peso,
        talla_cm: talla,
        observacion: obs
      });
      document.getElementById('antropo-dialog').classList.remove('active');
      await this.loadGrowthCharts(this.selectedPaciente.id);
      if (this.currentRoute === 'carnet-minsa') {
        await this.openCarnetMinsaView(this.selectedPaciente.id);
      }
      Utils.showToast('Medición guardada en la curva', 'success');
    } catch (err) {
      Utils.showAlert('Error al guardar', err.message, 'error');
    }
  },

  // ==================== TARJETA RESUMEN PARA LA MADRE ====================
  openMotherCard(dni) {
    const p = this.pacientes.find(x => String(x.id) === String(dni)) || this.selectedPaciente;
    if (!p) return;
    const age = Utils.calculateExactAge(p.fecha_nacimiento);
    const eessName = SupaApi.getEessNameById(p.eess_id);
    const vaxList = ['BCG', 'HVB', 'PENTA 1', 'PENTA 2', 'PENTA 3', 'ROTA 1', 'ROTA 2', 'NEUMO 1', 'NEUMO 2', 'NEUMO 3', 'SPR 1', 'SPR 2', 'VARICELA'];

    const vaxHtml = vaxList.map(v => {
      const norm = Utils.normalizeActName(v);
      const done = this.selectedPacienteCred.some(s => Utils.normalizeActName(s.actividad).startsWith(norm) && s.fecha_realizada);
      return `<div class="vax-pill ${done ? 'done' : 'pend'}">${done ? '✅' : '⏳'} ${v}</div>`;
    }).join('');

    const nextAlerts = this.computeAlerts('proximos_15', 'all', 'all', '').filter(a => String(a.paciente.id) === String(p.id));
    const nextAlert = nextAlerts[0] || this.computeAlerts('solo_vencidos', 'all', 'all', '').find(a => String(a.paciente.id) === String(p.id));
    const nextTxt = nextAlert
      ? `<strong>${nextAlert.act.name}</strong> — Programado para el <strong>${Utils.formatDateToShow(nextAlert.fechaSug)}</strong>`
      : '🎉 ¡Sin controles urgentes pendientes en los próximos 15 días!';

    document.getElementById('mother-card-printable').innerHTML = `
      <div class="mother-card">
        <div class="mother-card-head">
          <div>
            <h3>👶 ${p.nombres}</h3>
            <p>${eessName}  •  ${p.tipo_seguimiento === 'bpn' ? 'BPN / Prematuro' : 'Niño a Término'}</p>
          </div>
          <div style="text-align:right; font-size:12px;">
            <div><strong>HC:</strong> ${p.hc || '-'}</div>
            <div><strong>Edad:</strong> ${age.text}</div>
          </div>
        </div>
        <div class="mother-card-body">
          <div class="mother-next-box">📅 <strong>Próximo control:</strong> ${nextTxt}</div>
          <div style="font-size:13px; font-weight:700; color:var(--slate-700); margin-bottom:8px;">💉 Estado de Vacunas Clave</div>
          <div class="vax-grid">${vaxHtml}</div>
          <p style="font-size:11.5px; color:var(--slate-500); margin-top:14px; text-align:center;">
            Mamá: ${p.nombres_madre || '-'}  •  Recuerda asistir puntualmente a tu establecimiento de salud.
          </p>
        </div>
      </div>`;

    const waBtn = document.getElementById('mother-card-wa-btn');
    const phones = Utils.extractPhoneNumbers(p.celular_madre);
    if (phones.length >= 1) {
      const doneVax = vaxList.filter(v => this.selectedPacienteCred.some(s => Utils.normalizeActName(s.actividad).startsWith(Utils.normalizeActName(v)) && s.fecha_realizada));
      const waMsg = encodeURIComponent(
        `Hola ${p.nombres_madre || ''}, resumen CRED de *${p.nombres}* (${eessName}):\n` +
        `• Edad: ${age.text}\n` +
        `• Vacunas aplicadas (${doneVax.length}/${vaxList.length}): ${doneVax.join(', ') || 'Ninguna aún'}\n` +
        `• Próximo control: ${nextAlert ? `${nextAlert.act.name} (${Utils.formatDateToShow(nextAlert.fechaSug)})` : 'Al día'}`
      );
      if (phones.length === 1) {
        waBtn.href = `https://wa.me/51${phones[0]}?text=${waMsg}`;
        waBtn.onclick = null;
        waBtn.textContent = '📱 Enviar por WhatsApp';
      } else {
        waBtn.href = '#';
        waBtn.textContent = `📱 Enviar por WhatsApp (${phones.length})`;
        waBtn.onclick = (ev) => {
          ev.preventDefault();
          this.showMultiWhatsAppModal(
            `Enviar Tarjeta Madre (${phones.length} números)`,
            `Paciente: <strong>${p.nombres}</strong>`,
            phones,
            waMsg
          );
        };
      }
      waBtn.style.display = 'inline-flex';
    } else {
      waBtn.style.display = 'none';
    }

    document.getElementById('mother-card-dialog').classList.add('active');
  },

  renderCredTabs() {
    const p = this.selectedPaciente;
    const catalog = p.tipo_seguimiento === 'bpn' ? CredCatalog.bpn : CredCatalog.termino;
    const tabs = ['RN', '1-11 MESES', '1 AÑO', '2 AÑOS', '3 AÑOS', '4 AÑOS'];
    const wrap = document.getElementById('cred-tabs');
    wrap.innerHTML = tabs.map(tab => {
      const manual = (catalog[tab] || []).filter(a => a.type !== 'auto' && !Utils.isAutoDaysActivity(a.name));
      const done = manual.filter(a => this.selectedPacienteCred.some(s =>
        Utils.normalizeActName(s.actividad) === Utils.normalizeActName(a.name) &&
        Utils.normalizeMesControl(s.mes_control) === Utils.normalizeMesControl(a.mes || 'RN') &&
        (s.fecha_realizada || s.valor)
      )).length;
      return `<button class="tab-btn ${this.activeTimelineTab === tab ? 'active' : ''}" onclick="App.activeTimelineTab='${tab}'; App.renderCredTabs(); App.renderTimelineCred('${tab}');">${tab}<span class="tab-count">${done}/${manual.length}</span></button>`;
    }).join('');
  },

  renderTimelineCred(tab) {
    const container = document.getElementById('cred-timeline-container');
    const p = this.selectedPaciente;
    const catalog = p.tipo_seguimiento === 'bpn' ? CredCatalog.bpn : CredCatalog.termino;
    const acts = catalog[tab] || [];
    const onlyPending = document.getElementById('cred-only-pending')?.checked;

    const listEl = document.createElement('div');
    listEl.className = 'timeline';
    let shown = 0;

    acts.forEach(act => {
      const normAct = Utils.normalizeActName(act.name);
      const normMes = Utils.normalizeMesControl(act.mes || 'RN');
      let seg = this.selectedPacienteCred.find(s => Utils.normalizeActName(s.actividad) === normAct && Utils.normalizeMesControl(s.mes_control) === normMes);
      const isAuto = act.type === 'auto';
      let hasCompleted = !!(seg && (seg.fecha_realizada || seg.valor));
      let displayVal = seg ? seg.valor : '';

      if (isAuto) {
        displayVal = this.calculateAutoDias(p, act.mes || 'RN', act.name, this.selectedPacienteCred);
        hasCompleted = displayVal !== '';
      }
      if (onlyPending && hasCompleted) return;
      shown++;

      const fechaSug = Utils.calculateScheduledDate(p.fecha_nacimiento, act.mes || 'RN', act.name);
      const safeName = String(act.name).replace(/'/g, "\\'");
      const safeMes = String(act.mes || '').replace(/'/g, "\\'");
      const ev = document.createElement('div');
      ev.className = `timeline-event ${hasCompleted ? 'completed' : 'pending'}`;
      ev.innerHTML = `
        <div class="timeline-badge"></div>
        <div class="timeline-card">
          <div class="event-details">
            <h4>${act.name}</h4>
            <p><strong>${act.mes || 'RN'}</strong> | Programada: ${Utils.formatDateToShow(fechaSug)}</p>
            ${hasCompleted ? (isAuto
              ? `<p style="margin-top:4px;">📊 Calculado: <span class="${Utils.getDaysStatusColor(displayVal, act.mes || 'RN', act.name) === 'green' ? 'text-green' : 'text-red'}">${displayVal} días</span></p>`
              : `<p style="margin-top:4px; color:var(--green); font-weight:600;">✅ ${seg.fecha_realizada ? Utils.formatDateToShow(seg.fecha_realizada) : 'Registrado'} ${seg.valor ? `| Valor: <strong>${seg.valor}</strong>` : ''}</p>${seg.observacion ? `<p style="font-style:italic;">"${seg.observacion}"</p>` : ''}`
            ) : `<p style="margin-top:4px; color:var(--amber); font-weight:600;">⏳ Pendiente ${isAuto ? '(Automático)' : ''}</p>`}
          </div>
          <div class="event-actions">
            ${isAuto ? `<span class="badge badge-muted">Automático</span>` : `
              <button class="btn btn-primary btn-sm" onclick="App.openControlModal('${safeName}', '${safeMes}', '${fechaSug}')">${hasCompleted ? '✏️ Editar' : '➕ Registrar'}</button>
              ${hasCompleted ? `<button class="btn btn-danger-soft btn-sm" onclick="App.confirmDeleteCred('${safeName}', '${safeMes}')">🗑️ Eliminar</button>` : ''}
            `}
          </div>
        </div>`;
      listEl.appendChild(ev);
    });

    container.innerHTML = shown === 0
      ? `<div style="text-align:center; padding:26px;">${Svgs.allClear()}<p style="color:var(--green); font-weight:700; margin-top:6px;">¡Todos los controles de ${tab} están completos!</p></div>`
      : '';
    if (shown > 0) container.appendChild(listEl);
  },

  calculateAutoDias(paciente, mesControl, actName, allSegs) {
    const rawMes = String(mesControl || '').toUpperCase().trim();
    const cleanMes = Utils.normalizeMesControl(mesControl);
    const cleanAct = Utils.normalizeActName(actName);
    let pair = null;

    if (cleanMes === 'RN') {
      if (cleanAct === 'DIAS' && rawMes.includes('VACUNA')) pair = ['HVB', 'RN', 'FECHA_NACIMIENTO', ''];
      else if (cleanAct === 'DIAS') pair = ['1 CRED', 'RN', 'FECHA_NACIMIENTO', ''];
      else if (cleanAct === 'DIAS 2') pair = ['2 CRED', 'RN', 'FECHA_NACIMIENTO', ''];
      else if (cleanAct === 'DIAS 3') pair = ['3 CRED', 'RN', 'FECHA_NACIMIENTO', ''];
      else if (cleanAct === 'DIAS 5') pair = ['TAMIZAJE NEONATAL', 'RN', 'FECHA_NACIMIENTO', ''];
    } else if (cleanMes === '1 MES' && cleanAct === 'DIAS') pair = ['CRED 1', '1 MES', 'FECHA_NACIMIENTO', ''];
    else if (cleanMes === '2 MESES' && cleanAct === 'DIAS 2') pair = ['CRED 2', '2 MESES', 'CRED 1', '1 MES'];
    else if (cleanMes === '3 MESES' && cleanAct === 'DIAS 3') pair = ['CRED 3', '3 MESES', 'CRED 2', '2 MESES'];
    else if (cleanMes === '4 MESES' && cleanAct === 'DIAS 4') pair = ['CRED 4', '4 MESES', 'CRED 3', '3 MESES'];
    else if (cleanMes === '5 MESES' && cleanAct === 'DIAS 5') pair = ['REAJUSTE DE DOSIS PO', '5 MESES', 'CRED 4', '4 MESES'];
    else if (cleanMes === '6 MESES' && cleanAct === 'DIAS 6') pair = ['CRED 5', '6 MESES', 'REAJUSTE DE DOSIS PO', '5 MESES'];
    else if (cleanMes === '7 MESES' && cleanAct === 'DIAS 7') pair = ['CRED 6', '7 MESES', 'CRED 5', '6 MESES'];
    else if (cleanMes === '8 MESES' && cleanAct === 'DIAS 8') pair = ['HIERRO SF 2', '8 MESES', 'CRED 6', '7 MESES'];
    else if (cleanMes === '9 MESES' && cleanAct === 'DIAS 9') pair = ['CRED 7', '9 MESES', 'HIERRO SF 2', '8 MESES'];
    else if (cleanMes === '10 MESES' && cleanAct === 'DIAS 10') pair = ['HIERRO SF 3', '10 MESES', 'CRED 7', '9 MESES'];
    else if (cleanMes === '11 MESES' && cleanAct === 'DIAS 11') pair = ['REAJUSTE DE DOSIS SF3', '11 MESES', 'HIERRO SF 3', '10 MESES'];
    else if (cleanMes === '12 MESES' && cleanAct === 'DIAS 1') pair = ['CRED 1', '12 MESES', 'REAJUSTE DE DOSIS SF3', '11 MESES'];
    else if (cleanMes === '15 MESES' && cleanAct === 'DIAS 2') pair = ['CRED 2', '15 MESES', 'CRED 1', '12 MESES'];
    else if (cleanMes === '16 MESES' && cleanAct === 'DIAS 3') pair = ['HIERRO SF 2', '16 MESES', 'CRED 2', '15 MESES'];
    else if (cleanMes === '17 MESES' && cleanAct === 'DIAS 4') pair = ['HIERRO SF 3', '17 MESES', 'HIERRO SF 2', '16 MESES'];
    else if (cleanMes === '18 MESES' && cleanAct === 'DIAS 5') pair = ['CRED 3', '18 MESES', 'HIERRO SF 3', '17 MESES'];
    else if (cleanMes === '19 MESES' && cleanAct === 'DIAS 6') pair = ['HIERRO SF 5', '19 MESES', 'CRED 3', '18 MESES'];
    else if (cleanMes === '20 MESES' && cleanAct === 'DIAS 7') pair = ['4TA SESION ESTIMULACION TEMPRANA', '20 MESES', 'HIERRO SF 5', '19 MESES'];
    else if (cleanMes === '21 MESES' && cleanAct === 'DIAS 8') pair = ['CRED 4', '21 MESES', '4TA SESION ESTIMULACION TEMPRANA', '20 MESES'];
    else if (cleanMes === '24 MESES' && cleanAct === 'DIAS 1') pair = ['CRED 1', '24 MESES', 'CRED 4', '21 MESES'];
    else if (cleanMes === '25 MESES' && cleanAct === 'DIAS 2') pair = ['HIERRO SF 2', '25 MESES', 'CRED 1', '24 MESES'];
    else if (cleanMes === '26 MESES' && cleanAct === 'DIAS 3') pair = ['HIERRO SF 3', '26 MESES', 'HIERRO SF 2', '25 MESES'];
    else if (cleanMes === '27 MESES' && cleanAct === 'DIAS 4') pair = ['HIERRO SF4', '27 MESES', 'HIERRO SF 3', '26 MESES'];
    else if (cleanMes === '28 MESES' && cleanAct === 'DIAS 5') pair = ['HIERRO SF5', '28 MESES', 'HIERRO SF4', '27 MESES'];
    else if (cleanMes === '29 MESES' && cleanAct === 'DIAS 6') pair = ['HIERRO SF6', '29 MESES', 'HIERRO SF5', '28 MESES'];
    else if (cleanMes === '30 MESES' && cleanAct === 'DIAS 7') pair = ['CRED 2', '30 MESES', 'HIERRO SF6', '29 MESES'];
    else if (cleanMes === '36 MESES' && cleanAct === 'DIAS 1') pair = ['CRED 1', '36 MESES', 'CRED 2', '30 MESES'];
    else if (cleanMes === '37 MESES' && cleanAct === 'DIAS 2') pair = ['HIERRO SF2', '37 MESES', 'CRED 1', '36 MESES'];
    else if (cleanMes === '38 MESES' && cleanAct === 'DIAS 3') pair = ['HIERRO SF3', '38 MESES', 'HIERRO SF2', '37 MESES'];
    else if (cleanMes === '39 MESES' && cleanAct === 'DIAS 4') pair = ['DOSAJE HB C1', '39 MESES', 'HIERRO SF3', '38 MESES'];
    else if (cleanMes === '42 MESES' && cleanAct === 'DIAS 5') pair = ['CRED 2', '42 MESES', 'DOSAJE HB C1', '39 MESES'];
    else if (cleanMes === '48 MESES' && cleanAct === 'DIAS 1') pair = ['CRED 1', '48 MESES', 'CRED 2', '42 MESES'];
    else if (cleanMes === '49 MESES' && cleanAct === 'DIAS 2') pair = ['HIERRO SF2', '49 MESES', 'CRED 1', '48 MESES'];
    else if (cleanMes === '50 MESES' && cleanAct === 'DIAS 3') pair = ['HIERRO SF3', '50 MESES', 'HIERRO SF2', '49 MESES'];
    else if (cleanMes === '51 MESES' && cleanAct === 'DIAS 4') pair = ['DOSAJE HB C1', '51 MESES', 'HIERRO SF3', '50 MESES'];
    else if (cleanMes === '54 MESES' && cleanAct === 'DIAS 5') pair = ['CRED 2', '54 MESES', 'DOSAJE HB C1', '51 MESES'];

    if (!pair) return '';
    const [a1, m1, a2, m2] = pair;
    let s1 = allSegs.find(s => Utils.normalizeActName(s.actividad) === Utils.normalizeActName(a1) && Utils.normalizeMesControl(s.mes_control) === Utils.normalizeMesControl(m1));
    if (!s1 && Utils.normalizeActName(a1) === 'TAMIZAJE NEONATAL') {
      s1 = allSegs.find(s => Utils.normalizeActName(s.actividad) === 'TAMIZAJE NEONATAL PRIMERA' && Utils.normalizeMesControl(s.mes_control) === 'RN');
    }
    const d1 = s1?.fecha_realizada || '';
    const d2 = a2 === 'FECHA_NACIMIENTO'
      ? paciente.fecha_nacimiento
      : (allSegs.find(s => Utils.normalizeActName(s.actividad) === Utils.normalizeActName(a2) && Utils.normalizeMesControl(s.mes_control) === Utils.normalizeMesControl(m2))?.fecha_realizada || '');
    return d1 && d2 ? Utils.daysBetween(d2, d1) : '';
  },

  getActivityDef(mesControl, actName) {
    const cat = this.selectedPaciente.tipo_seguimiento === 'bpn' ? CredCatalog.bpn : CredCatalog.termino;
    const nAct = Utils.normalizeActName(actName);
    const nMes = Utils.normalizeMesControl(mesControl || 'RN');
    for (const tab of Object.keys(cat)) {
      const found = (cat[tab] || []).find(a => Utils.normalizeActName(a.name) === nAct && Utils.normalizeMesControl(a.mes || 'RN') === nMes);
      if (found) return found;
    }
    return { name: actName, type: 'date', mes: mesControl };
  },

  isCredControlActivity(actName) {
    return Utils.normalizeActName(actName).includes('CRED');
  },

  async openControlModal(actName, mes, fechaProg) {
    const def = this.getActivityDef(mes, actName);
    const seg = this.selectedPacienteCred.find(s => Utils.normalizeActName(s.actividad) === Utils.normalizeActName(actName) && Utils.normalizeMesControl(s.mes_control) === Utils.normalizeMesControl(mes));
    const isCredCtrl = this.isCredControlActivity(actName);

    document.getElementById('modal-actividad-title').innerText = actName;
    document.getElementById('modal-mes-control').value = mes;
    document.getElementById('modal-fecha-prog').value = fechaProg || '';
    document.getElementById('modal-act-type').value = def.type || 'date';
    document.getElementById('modal-obs').value = seg?.observacion || '';

    const fLbl = document.getElementById('modal-fecha-real-label');
    const fInp = document.getElementById('modal-fecha-real');
    const antGrp = document.getElementById('modal-antropo-group');
    const pesoInp = document.getElementById('modal-peso');
    const tallaInp = document.getElementById('modal-talla');
    const selGrp = document.getElementById('modal-valor-select-group');
    const selInp = document.getElementById('modal-valor-select');
    const txtGrp = document.getElementById('modal-valor-text-group');
    const txtLbl = document.getElementById('modal-valor-label');
    const txtInp = document.getElementById('modal-valor');

    if (def.type === 'select') {
      fLbl.innerText = 'Fecha (Opcional)';
      fInp.value = seg?.fecha_realizada ? Utils.formatDateToInput(seg.fecha_realizada) : '';
      selGrp.style.display = 'flex';
      txtGrp.style.display = 'none';
      const opts = def.options || ['NO', 'SI', 'OBSERVADO'];
      selInp.innerHTML = '<option value="">Seleccione...</option>' + opts.map(o => `<option value="${o}">${o}</option>`).join('');
      selInp.value = seg?.valor ? String(seg.valor).toUpperCase().trim() : '';
    } else if (def.type === 'text') {
      fLbl.innerText = 'Fecha (Opcional)';
      fInp.value = seg?.fecha_realizada ? Utils.formatDateToInput(seg.fecha_realizada) : '';
      selGrp.style.display = 'none';
      txtGrp.style.display = 'flex';
      txtLbl.innerText = 'Lugar / Descripción *';
      txtInp.value = seg?.valor || '';
    } else {
      fLbl.innerText = 'Fecha de Realización *';
      fInp.value = seg?.fecha_realizada ? Utils.formatDateToInput(seg.fecha_realizada) : Utils.formatDateToInput(new Date().toISOString());
      selGrp.style.display = 'none';
      txtGrp.style.display = 'flex';
      txtLbl.innerText = 'Valor / Nota (Opcional)';
      txtInp.value = seg?.valor || '';
    }

    // Mostrar Peso y Talla OBLIGATORIOS en todos los controles CRED
    if (antGrp) {
      antGrp.style.display = isCredCtrl ? 'flex' : 'none';
      pesoInp.value = '';
      tallaInp.value = '';
      if (isCredCtrl && fInp.value) {
        try {
          const ant = await SupaApi.fetchAntropometriaByPaciente(this.selectedPaciente.id);
          const match = (ant.rows || []).find(r => String(r.fecha).split('T')[0] === fInp.value);
          if (match) {
            pesoInp.value = match.peso_kg ?? '';
            tallaInp.value = match.talla_cm ?? '';
          }
        } catch (e) { /* ignore */ }
      }
    }
    this._activeHbContext = Utils.normalizeActName(actName).includes('DOSAJE');
    this.updateHbPreview('modal-valor', 'modal-hb-preview');
    this.updateWhoPreview('modal-peso', 'modal-talla', 'modal-fecha-real', 'modal-who-preview');

    document.getElementById('control-dialog').classList.add('active');
  },

  async saveControlCredModal() {
    const actName = document.getElementById('modal-actividad-title').innerText;
    const mes = document.getElementById('modal-mes-control').value;
    const fechaProg = document.getElementById('modal-fecha-prog').value;
    const actType = document.getElementById('modal-act-type').value;
    const fechaReal = document.getElementById('modal-fecha-real').value;
    const valor = actType === 'select' ? document.getElementById('modal-valor-select').value : document.getElementById('modal-valor').value.trim();
    const obs = document.getElementById('modal-obs').value;
    const isCredCtrl = this.isCredControlActivity(actName);
    const peso = document.getElementById('modal-peso')?.value.trim();
    const talla = document.getElementById('modal-talla')?.value.trim();

    if (actType === 'date' && !fechaReal) { Utils.showAlert('Fecha requerida', 'Indica la fecha de realización.', 'warning'); return; }
    if (actType === 'select' && !valor) { Utils.showAlert('Resultado requerido', 'Selecciona una opción.', 'warning'); return; }
    if (actType === 'text' && !valor && !fechaReal) { Utils.showAlert('Dato requerido', 'Ingresa un lugar o fecha.', 'warning'); return; }
    if (isCredCtrl && (!peso || !talla || Number(peso) <= 0 || Number(talla) <= 0)) {
      Utils.showAlert('Peso y Talla obligatorios', 'Para registrar un control CRED debes ingresar el Peso (kg) y la Talla (cm) del niño.', 'warning');
      return;
    }

    try {
      await SupaApi.upsertSeguimientoCred({
        dni_paciente: this.selectedPaciente.id,
        mes_control: mes,
        actividad: actName,
        fecha_programada: fechaProg,
        fecha_realizada: fechaReal,
        valor,
        observacion: obs
      });

      if (isCredCtrl && fechaReal && peso && talla) {
        await SupaApi.upsertAntropometria({
          dni_paciente: this.selectedPaciente.id,
          fecha: fechaReal,
          peso_kg: Number(peso),
          talla_cm: Number(talla),
          observacion: `${mes} - ${actName}`
        });
        await this.loadGrowthCharts(this.selectedPaciente.id);
      }

      document.getElementById('control-dialog').classList.remove('active');
      this.selectedPacienteCred = await SupaApi.fetchSeguimientoCredByPaciente(this.selectedPaciente.id);
      this.syncLocalCredAfterChange(this.selectedPaciente.id, this.selectedPacienteCred);
      this.renderCredTabs();
      this.renderTimelineCred(this.activeTimelineTab);
      Utils.showToast(isCredCtrl ? 'Control CRED, Peso y Talla guardados' : 'Guardado en Supabase (<200ms)', 'success');
    } catch (err) {
      Utils.showAlert('Error al guardar', err.message, 'error');
    }
  },

  // ==================== REGISTRO RÁPIDO EN LOTE ====================
  openBatchCredModal() {
    const p = this.selectedPaciente;
    if (!p) return;
    const cat = p.tipo_seguimiento === 'bpn' ? CredCatalog.bpn : CredCatalog.termino;
    const acts = (cat[this.activeTimelineTab] || []).filter(a => a.type !== 'auto' && !Utils.isAutoDaysActivity(a.name));
    const meses = [...new Set(acts.map(a => a.mes || 'RN'))];

    document.getElementById('batch-tab-title').innerText = this.activeTimelineTab;
    document.getElementById('batch-fecha-input').value = Utils.formatDateToInput(new Date().toISOString());
    document.getElementById('batch-mes-select').innerHTML = meses.map(m => `<option value="${m}">${m}</option>`).join('');
    this.renderBatchItems();
    document.getElementById('batch-cred-dialog').classList.add('active');
  },

  renderBatchItems() {
    const p = this.selectedPaciente;
    const mesSel = document.getElementById('batch-mes-select').value;
    const cat = p.tipo_seguimiento === 'bpn' ? CredCatalog.bpn : CredCatalog.termino;
    const acts = (cat[this.activeTimelineTab] || []).filter(a => a.type !== 'auto' && !Utils.isAutoDaysActivity(a.name) && (a.mes || 'RN') === mesSel);

    const wrap = document.getElementById('batch-items-list');
    wrap.innerHTML = acts.map((act, idx) => {
      const done = this.selectedPacienteCred.some(s =>
        Utils.normalizeActName(s.actividad) === Utils.normalizeActName(act.name) &&
        Utils.normalizeMesControl(s.mes_control) === Utils.normalizeMesControl(act.mes || 'RN') &&
        (s.fecha_realizada || s.valor)
      );
      let extra = '';
      if (act.type === 'select') {
        const opts = act.options || ['NO', 'SI', 'OBSERVADO'];
        extra = `<select data-batch-val="${idx}">${opts.map(o => `<option value="${o}">${o}</option>`).join('')}</select>`;
      } else if (act.type === 'text') {
        extra = `<input type="text" data-batch-val="${idx}" placeholder="Lugar / Descripción">`;
      }
      return `
        <div class="batch-item ${!done ? 'checked' : ''}" data-batch-row="${idx}">
          <label class="batch-item-left">
            <input type="checkbox" data-batch-chk="${idx}" data-act="${act.name.replace(/"/g, '&quot;')}" data-mes="${act.mes || 'RN'}" data-type="${act.type || 'date'}" ${!done ? 'checked' : ''} onchange="this.closest('.batch-item').classList.toggle('checked', this.checked)">
            <div>
              <div class="batch-item-title">${act.name}</div>
              <div class="batch-item-sub">${done ? '✅ Ya registrado (marcar para actualizar)' : '⏳ Pendiente'}</div>
            </div>
          </label>
          ${extra ? `<div class="batch-item-extra">${extra}</div>` : ''}
        </div>`;
    }).join('');
  },

  async saveBatchCred() {
    const fecha = document.getElementById('batch-fecha-input').value;
    if (!fecha) { Utils.showAlert('Fecha requerida', 'Selecciona la fecha de atención.', 'warning'); return; }

    const checks = document.querySelectorAll('#batch-items-list input[data-batch-chk]:checked');
    if (checks.length === 0) { Utils.showAlert('Sin selección', 'Marca al menos una actividad.', 'info'); return; }

    const items = [];
    checks.forEach(chk => {
      const idx = chk.getAttribute('data-batch-chk');
      const valEl = document.querySelector(`#batch-items-list [data-batch-val="${idx}"]`);
      const type = chk.getAttribute('data-type');
      items.push({
        dni_paciente: this.selectedPaciente.id,
        mes_control: chk.getAttribute('data-mes'),
        actividad: chk.getAttribute('data-act'),
        fecha_realizada: fecha,
        valor: valEl ? valEl.value.trim() : '',
        observacion: 'Registro rápido en lote'
      });
    });

    try {
      await SupaApi.upsertSeguimientoCred(items);
      document.getElementById('batch-cred-dialog').classList.remove('active');
      this.selectedPacienteCred = await SupaApi.fetchSeguimientoCredByPaciente(this.selectedPaciente.id);
      this.syncLocalCredAfterChange(this.selectedPaciente.id, this.selectedPacienteCred);
      this.renderCredTabs();
      this.renderTimelineCred(this.activeTimelineTab);
      Utils.showToast(`⚡ ${items.length} controles guardados en 1 clic`, 'success');
    } catch (err) {
      Utils.showAlert('Error en lote', err.message, 'error');
    }
  },

  // ==================== ELIMINACIÓN CON CONTRASEÑA ====================
  async askDeletePassword(label) {
    const expected = SupaApi.getDeletePassword();
    const { value: pwd, isConfirmed } = await Swal.fire({
      title: 'Eliminar Atención',
      html: `Vas a borrar: <strong>${label}</strong><br><br>Ingresa la contraseña de tu establecimiento:`,
      input: 'password',
      inputPlaceholder: 'Contraseña',
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: '🗑️ Eliminar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#e11d48'
    });
    if (!isConfirmed) return false;
    if (pwd !== expected) {
      Utils.showAlert('Contraseña Incorrecta', 'No se eliminó la atención.', 'error');
      return false;
    }
    return true;
  },

  async confirmDeleteCred(actName, mes) {
    if (!await this.askDeletePassword(actName)) return;
    try {
      await SupaApi.deleteSeguimientoCred(this.selectedPaciente.id, mes, actName);
      this.selectedPacienteCred = await SupaApi.fetchSeguimientoCredByPaciente(this.selectedPaciente.id);
      this.syncLocalCredAfterChange(this.selectedPaciente.id, this.selectedPacienteCred);
      this.renderCredTabs();
      this.renderTimelineCred(this.activeTimelineTab);
      Utils.showToast('Atención eliminada y registrada en Auditoría', 'success');
    } catch (err) {
      Utils.showAlert('Error al eliminar', err.message, 'error');
    }
  },

  // ==================== SEGUIMIENTO ANEMIA + GRÁFICO Hb ====================
  async openSeguimientoAnemiaView(dni) {
    if (dni) {
      this.selectedPaciente = this.pacientes.find(p => String(p.id) === String(dni)) || null;
    }
    if (!this.selectedPaciente) { window.location.hash = '#dashboard'; return; }

    this.selectedPacienteAnemia = await SupaApi.fetchSeguimientoAnemiaByPaciente(this.selectedPaciente.id);
    this.openAnemiaCiclos.clear();
    const p = this.selectedPaciente;
    const age = Utils.calculateExactAge(p.fecha_nacimiento);

    document.getElementById('anemia-paciente-info').innerHTML = `
      <div class="patient-banner anemia">
        <div>
          <h2>🩸 ${p.nombres}</h2>
          <div class="patient-meta">
            <span><strong>DNI/CNV:</strong> ${p.id}</span>
            <span><strong>HC:</strong> ${p.hc}</span>
            <span><strong>Edad:</strong> ${age.text}</span>
          </div>
        </div>
        <div class="header-btn-group">
          <button class="btn btn-soft btn-sm" onclick="window.location.hash='#seguimiento-cred?dni=${encodeURIComponent(p.id)}'">📈 CRED</button>
          <button class="btn btn-outline btn-sm" onclick="window.print()">🖨️ Imprimir</button>
        </div>
      </div>`;

    document.getElementById('anemia-tabs').innerHTML = `
      <button class="tab-btn active" onclick="App.activeAnemiaFase='TRATAMIENTO DE ANEMIA'; App.syncAnemiaTabs(); App.renderTimelineAnemia();">Tratamiento de Anemia</button>
      <button class="tab-btn" onclick="App.activeAnemiaFase='SUPLEMENTACION PREVENTIVA'; App.syncAnemiaTabs(); App.renderTimelineAnemia();">Suplementación Preventiva</button>`;
    this.activeAnemiaFase = 'TRATAMIENTO DE ANEMIA';
    this.renderHbChart();
    this.renderTimelineAnemia();
  },

  syncAnemiaTabs() {
    document.querySelectorAll('#anemia-tabs .tab-btn').forEach(b => {
      b.classList.toggle('active', b.innerText.toUpperCase().includes(this.activeAnemiaFase.split(' ')[0]));
    });
  },

  renderHbChart() {
    const card = document.getElementById('hb-chart-card');
    const hbPoints = this.selectedPacienteAnemia
      .filter(s => String(s.actividad || '').includes('DOSAJE HB') && s.valor)
      .map(s => {
        const m = String(s.valor).replace(',', '.').match(/(\d+(?:\.\d+)?)/);
        return m ? { lbl: `${s.ciclo.split(' ')[0]} ${s.fecha_realizada ? '(' + Utils.formatDateToShow(s.fecha_realizada) + ')' : ''}`, val: parseFloat(m[1]), fecha: s.fecha_realizada || '' } : null;
      })
      .filter(Boolean)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));

    if (hbPoints.length === 0) { card.style.display = 'none'; return; }
    card.style.display = 'block';
    this.renderChart('chart-hb-paciente', 'line', {
      labels: hbPoints.map(x => x.lbl),
      datasets: [
        { label: 'Hb (g/dL)', data: hbPoints.map(x => x.val), borderColor: '#e11d48', backgroundColor: 'rgba(225,29,72,0.12)', fill: true, tension: 0.35, pointRadius: 5 },
        { label: 'Meta 11.0', data: hbPoints.map(() => 11.0), borderColor: '#059669', borderDash: [6, 4], pointRadius: 0 }
      ]
    }, { scales: { y: { suggestedMin: 8, suggestedMax: 13 } } });
  },

  renderTimelineAnemia() {
    const container = document.getElementById('anemia-timeline-container');
    container.innerHTML = '';
    const fase = this.activeAnemiaFase;
    const isTto = fase === 'TRATAMIENTO DE ANEMIA';
    const ciclos = isTto
      ? ['PRIMER TRATAMIENTO', 'SEGUNDO TRATAMIENTO', 'TERCER TRATAMIENTO', 'CUARTO TRATAMIENTO', 'QUINTO TRATAMIENTO', 'SEXTO TRATAMIENTO', 'TERMINO DE TRATAMIENTO', 'ANEMIA REPETITIVO']
      : ['PRIMER MES', 'SEGUNDO MES', 'TERCER MES', 'CUARTO MES', 'QUINTO MES', 'SEXTO MES', 'SETIMO MES'];
    const baseActs = isTto
      ? ['EVALUACION / CONSULTA MEDICA', 'CONSULTA NUTRICIONAL SINCRONA / ASINCRONA', 'DX ANEMIA DEFINITIVO', 'DOSAJE HB', 'HIERRO SF', 'VISITA DOMICIL']
      : ['DOSAJE HB', 'HIERRO SF', 'CONSEJERIA / ORIENTACION NUTRICIONAL', 'VISITA DOMICIL'];

    const grupos = ciclos.map(ciclo => {
      const items = [];
      baseActs.forEach(raw => {
        let act = raw;
        if (ciclo === 'TERMINO DE TRATAMIENTO' && !['DOSAJE HB', 'PACIENTE RECUPERADO', 'TA / PR', 'OBSERV'].includes(act)) {
          if (act === 'DX ANEMIA DEFINITIVO') act = 'TA / PR';
          else if (act === 'EVALUACION / CONSULTA MEDICA') act = 'PACIENTE RECUPERADO';
          else return;
        }
        if (ciclo === 'ANEMIA REPETITIVO') {
          if (act === 'DX ANEMIA DEFINITIVO') act = 'PACIENTE RECUPERADO';
          else if (act !== 'EVALUACION / CONSULTA MEDICA') return;
        }
        const seg = this.selectedPacienteAnemia.find(s => s.fase === fase && s.ciclo === ciclo && Utils.normalizeActName(s.actividad).startsWith(Utils.normalizeActName(act)));
        items.push({ act, seg, done: !!(seg && (seg.fecha_realizada || seg.valor)) });
      });
      return { ciclo, items, doneCount: items.filter(i => i.done).length, total: items.length };
    });

    if (!grupos.some(g => this.openAnemiaCiclos.has(`${fase}::${g.ciclo}`)) && grupos.length) {
      const pick = grupos.find(g => g.doneCount > 0 && g.doneCount < g.total) || grupos.find(g => g.doneCount === 0) || grupos[0];
      this.openAnemiaCiclos.add(`${fase}::${pick.ciclo}`);
    }

    grupos.forEach(({ ciclo, items, doneCount, total }) => {
      const key = `${fase}::${ciclo}`;
      const isOpen = this.openAnemiaCiclos.has(key);
      const badgeCls = doneCount === total && total > 0 ? 'badge-success' : (doneCount > 0 ? 'badge-warning' : 'badge-muted');
      const badgeTxt = doneCount === total && total > 0 ? `✅ ${doneCount}/${total}` : (doneCount > 0 ? `⏳ ${doneCount}/${total}` : `0/${total}`);

      const acc = document.createElement('div');
      acc.className = 'anemia-accordion';
      const hdr = document.createElement('button');
      hdr.type = 'button';
      hdr.className = 'anemia-accordion-header';
      hdr.innerHTML = `<div style="display:flex;align-items:center;gap:10px;"><span class="acc-arrow" style="font-size:12px;color:var(--primary);">${isOpen ? '▼' : '▶'}</span><strong style="font-size:14.5px;color:var(--slate-900);">${ciclo}</strong></div><span class="badge ${badgeCls}">${badgeTxt}</span>`;

      const body = document.createElement('div');
      body.className = 'anemia-accordion-body';
      body.style.display = isOpen ? 'block' : 'none';
      hdr.addEventListener('click', () => {
        const open = body.style.display === 'block';
        body.style.display = open ? 'none' : 'block';
        hdr.querySelector('.acc-arrow').innerText = open ? '▶' : '▼';
        open ? this.openAnemiaCiclos.delete(key) : this.openAnemiaCiclos.add(key);
      });

      const tl = document.createElement('div');
      tl.className = 'timeline';
      items.forEach(({ act, seg, done }) => {
        const safeA = act.replace(/'/g, "\\'");
        const ev = document.createElement('div');
        ev.className = `timeline-event ${done ? 'completed' : 'pending'}`;
        ev.innerHTML = `
          <div class="timeline-badge"></div>
          <div class="timeline-card">
            <div class="event-details">
              <h4>${act}</h4>
              ${done ? `<p style="color:var(--green);font-weight:600;">✅ ${seg.fecha_realizada ? Utils.formatDateToShow(seg.fecha_realizada) : 'Registrado'} ${seg.valor ? `| <strong>${seg.valor}</strong>` : ''}</p>${seg.observacion ? `<p style="font-style:italic;">"${seg.observacion}"</p>` : ''}` : `<p style="color:var(--amber);font-weight:600;">⏳ Pendiente</p>`}
            </div>
            <div class="event-actions">
              <button class="btn btn-primary btn-sm" onclick="App.openAnemiaModal('${fase}','${ciclo}','${safeA}')">${done ? '✏️ Editar' : '➕ Registrar'}</button>
              ${done ? `<button class="btn btn-danger-soft btn-sm" onclick="App.confirmDeleteAnemia('${fase}','${ciclo}','${safeA}')">🗑️</button>` : ''}
            </div>
          </div>`;
        tl.appendChild(ev);
      });
      body.appendChild(tl);
      acc.appendChild(hdr);
      acc.appendChild(body);
      container.appendChild(acc);
    });
  },

  openAnemiaModal(fase, ciclo, act) {
    const seg = this.selectedPacienteAnemia.find(s => s.fase === fase && s.ciclo === ciclo && Utils.normalizeActName(s.actividad).startsWith(Utils.normalizeActName(act)));
    document.getElementById('modal-anemia-fase').value = fase;
    document.getElementById('modal-anemia-ciclo').value = ciclo;
    document.getElementById('modal-anemia-actividad').value = act;
    document.getElementById('modal-anemia-fecha-real').value = seg?.fecha_realizada ? Utils.formatDateToInput(seg.fecha_realizada) : Utils.formatDateToInput(new Date().toISOString());
    document.getElementById('modal-anemia-valor').value = seg?.valor || '';
    document.getElementById('modal-anemia-obs').value = seg?.observacion || '';
    this._activeHbContext = Utils.normalizeActName(act).includes('DOSAJE') || Utils.normalizeActName(act).includes('HB');
    this.updateHbPreview('modal-anemia-valor', 'modal-anemia-hb-preview');
    document.getElementById('anemia-dialog').classList.add('active');
  },

  updateHbPreview(inputId, previewId) {
    const box = document.getElementById(previewId);
    if (!box) return;
    if (!this._activeHbContext) {
      box.style.display = 'none';
      return;
    }
    const raw = document.getElementById(inputId)?.value || '';
    const p = this.selectedPaciente;
    const age = p?.fecha_nacimiento ? Utils.calculateExactAge(p.fecha_nacimiento) : { years: 1, months: 0 };
    const ageM = (age.years || 0) * 12 + (age.months || 0);
    const res = Utils.evaluateHb(raw, p?.distrito || SupaApi.eess?.distrito || 'SAN SEBASTIAN', ageM);
    if (!res) {
      box.style.display = 'none';
      return;
    }
    const badgeCls = res.color === 'green' ? 'badge-success' : (res.color === 'amber' ? 'badge-warning' : 'badge-danger');
    box.style.display = 'block';
    box.innerHTML =
      `🏔️ Altitud <strong>${p?.distrito || 'Cusco'}</strong> (~${res.altM} msnm, ajuste <strong>-${res.adj} g/dL</strong>): ` +
      `Hb observada <strong>${res.hbObs}</strong> → Hb ajustada <strong>${res.hbAdj} g/dL</strong> ` +
      `<span class="badge ${badgeCls}" style="margin-left:4px;">${res.label}</span>` +
      `<div style="font-size:10.5px; opacity:0.8; margin-top:2px;">Ref. NTS 213-2024 (corte normal ≥ ${res.cutNormal} g/dL)</div>`;
  },

  async saveControlAnemiaModal() {
    const fase = document.getElementById('modal-anemia-fase').value;
    const ciclo = document.getElementById('modal-anemia-ciclo').value;
    const act = document.getElementById('modal-anemia-actividad').value;
    const fReal = document.getElementById('modal-anemia-fecha-real').value;
    const val = document.getElementById('modal-anemia-valor').value.trim();
    const obs = document.getElementById('modal-anemia-obs').value;
    if (!fReal && !val) { Utils.showAlert('Dato requerido', 'Ingresa fecha o valor.', 'warning'); return; }
    try {
      await SupaApi.upsertSeguimientoAnemia({ dni_paciente: this.selectedPaciente.id, fase, ciclo, actividad: act, fecha_realizada: fReal, valor: val, observacion: obs });
      document.getElementById('anemia-dialog').classList.remove('active');
      this.selectedPacienteAnemia = await SupaApi.fetchSeguimientoAnemiaByPaciente(this.selectedPaciente.id);
      this.syncLocalAnemiaAfterChange(this.selectedPaciente.id, this.selectedPacienteAnemia);
      this.renderHbChart();
      this.renderTimelineAnemia();
      Utils.showToast('Control de anemia guardado', 'success');
    } catch (err) {
      Utils.showAlert('Error al guardar', err.message, 'error');
    }
  },

  async confirmDeleteAnemia(fase, ciclo, act) {
    if (!await this.askDeletePassword(`${act} (${ciclo})`)) return;
    try {
      await SupaApi.deleteSeguimientoAnemia(this.selectedPaciente.id, fase, ciclo, act);
      this.selectedPacienteAnemia = await SupaApi.fetchSeguimientoAnemiaByPaciente(this.selectedPaciente.id);
      this.syncLocalAnemiaAfterChange(this.selectedPaciente.id, this.selectedPacienteAnemia);
      this.renderHbChart();
      this.renderTimelineAnemia();
      Utils.showToast('Registro de anemia eliminado', 'success');
    } catch (err) {
      Utils.showAlert('Error', err.message, 'error');
    }
  },

  // ==================== EDITAR & TRANSFERIR PACIENTE ====================
  openEditPacienteModal(dni) {
    const p = this.pacientes.find(x => String(x.id) === String(dni));
    if (!p) return;
    document.getElementById('edit-p-id').value = p.id;
    document.getElementById('edit-p-hc').value = p.hc || '';
    document.getElementById('edit-p-dni').value = p.id;
    document.getElementById('edit-p-nombres').value = p.nombres || '';
    document.getElementById('edit-p-fecha-nac').value = p.fecha_nacimiento ? Utils.formatDateToInput(p.fecha_nacimiento) : '';
    document.getElementById('edit-p-sexo').value = p.sexo || 'M';
    document.getElementById('edit-p-peso').value = p.peso_nacer ?? '';
    document.getElementById('edit-p-sem-gest').value = p.sem_gest ?? '';
    document.getElementById('edit-p-distrito').value = p.distrito || 'SAN SEBASTIAN';
    this.populateSectorSelect('edit-p-comunidad', p.eess_id || SupaApi.perfil?.eess_id, p.comunidad || '');
    if (document.getElementById('edit-p-referencia')) document.getElementById('edit-p-referencia').value = p.referencia || '';
    if (document.getElementById('edit-p-map-link')) document.getElementById('edit-p-map-link').value = '';
    document.getElementById('edit-p-dni-madre').value = p.dni_madre || '';
    document.getElementById('edit-p-celular-madre').value = p.celular_madre || '';
    document.getElementById('edit-p-nombre-madre').value = p.nombres_madre || '';
    document.getElementById('edit-p-tipo-seguimiento').value = p.tipo_seguimiento || 'termino';
    document.getElementById('edit-paciente-dialog').classList.add('active');
    setTimeout(() => this.initPickerMap('edit-p', p.latitud ?? null, p.longitud ?? null), 160);
  },

  async savePacienteEdited() {
    const id = document.getElementById('edit-p-id').value;
    const orig = this.pacientes.find(x => String(x.id) === String(id));
    if (!orig) return;
    const pesoEditEl = document.getElementById('edit-p-peso');
    const pesoEditVal = pesoEditEl && pesoEditEl.value !== '' ? parseFloat(pesoEditEl.value) : null;
    if (pesoEditVal !== null && Number.isFinite(pesoEditVal) && pesoEditVal > 20) {
      const kgSug = pesoEditVal >= 300 ? (pesoEditVal / 1000).toFixed(3) : null;
      Utils.showAlert(
        'Revisa "Peso nacer (kg)"',
        kgSug
          ? `Ingresaste <strong>${pesoEditVal}</strong> (parece estar en gramos). Debe ir en kilogramos, ej: <strong>${kgSug}</strong>.`
          : `El valor <strong>${pesoEditVal}</strong> es demasiado alto. Ingresa el peso en kilogramos (ej: <strong>3.420</strong>).`,
        'warning'
      );
      pesoEditEl.focus();
      return;
    }
    try {
      const updated = await SupaApi.savePaciente({
        ...orig,
        hc: document.getElementById('edit-p-hc').value.trim(),
        nombres: document.getElementById('edit-p-nombres').value,
        fecha_nacimiento: document.getElementById('edit-p-fecha-nac').value,
        sexo: document.getElementById('edit-p-sexo').value,
        peso_nacer: document.getElementById('edit-p-peso').value,
        sem_gest: document.getElementById('edit-p-sem-gest').value,
        distrito: document.getElementById('edit-p-distrito').value,
        comunidad: document.getElementById('edit-p-comunidad').value,
        referencia: document.getElementById('edit-p-referencia')?.value || '',
        latitud: document.getElementById('edit-p-lat')?.value || null,
        longitud: document.getElementById('edit-p-lng')?.value || null,
        dni_madre: document.getElementById('edit-p-dni-madre').value,
        celular_madre: document.getElementById('edit-p-celular-madre').value,
        nombres_madre: document.getElementById('edit-p-nombre-madre').value,
        tipo_seguimiento: document.getElementById('edit-p-tipo-seguimiento').value
      });
      document.getElementById('edit-paciente-dialog').classList.remove('active');
      await this.reloadData();
      this.selectedPaciente = updated;
      if (this.currentRoute === 'seguimiento-cred') this.openSeguimientoCredView(updated.id);
      if (updated._missingGeoColumns) {
        Utils.showToast('Datos actualizados (falta ejecutar ALTER TABLE para guardar GPS/referencia)', 'warning');
      } else {
        Utils.showToast('Datos del niño actualizados', 'success');
      }
    } catch (err) {
      Utils.showAlert('Error', err.message, 'error');
    }
  },

  async openTransferModal(dni) {
    if (!SupaApi.isAdmin()) return;
    const p = this.pacientes.find(x => String(x.id) === String(dni));
    if (!p) return;
    const options = {};
    SupaApi.allEess.filter(e => e.id !== p.eess_id).forEach(e => { options[e.id] = e.nombre; });
    if (Object.keys(options).length === 0) {
      Utils.showAlert('Sin destino', 'Crea primero otro establecimiento en el Panel Administrador.', 'info');
      return;
    }
    const { value: destId, isConfirmed } = await Swal.fire({
      title: '🔄 Transferir Paciente',
      html: `Selecciona el nuevo establecimiento para <strong>${p.nombres}</strong>:`,
      input: 'select',
      inputOptions: options,
      showCancelButton: true,
      confirmButtonText: 'Transferir',
      confirmButtonColor: '#0f766e'
    });
    if (!isConfirmed || !destId) return;
    try {
      await SupaApi.transferirPaciente(p.id, destId);
      await this.reloadData();
      Utils.showToast('Paciente transferido correctamente', 'success');
      if (this.currentRoute === 'seguimiento-cred') this.openSeguimientoCredView(p.id);
    } catch (err) {
      Utils.showAlert('Error al transferir', err.message, 'error');
    }
  },

  // ==================== CARNET DE ATENCIÓN INTEGRAL (MINSA / OMS) ====================
  async openCarnetMinsaView(dni) {
    if (dni) {
      this.selectedPaciente = this.pacientes.find(x => String(x.id) === String(dni)) || null;
    }
    if (!this.selectedPaciente) { window.location.hash = '#dashboard'; return; }

    const p = this.selectedPaciente;
    const isGirl = String(p.sexo || 'M').toUpperCase() === 'F';
    const root = document.getElementById('carnet-sheet-root');
    root.classList.toggle('is-girl', isGirl);
    const face1 = document.getElementById('carnet-face-1');
    if (face1) {
      face1.innerHTML = `<div class="skeleton skeleton-line" style="width:45%;"></div><div class="skeleton skeleton-card"></div><div class="skeleton skeleton-card"></div>`;
    }

    const [credRows, anemiaRows, antRes] = await Promise.all([
      SupaApi.fetchSeguimientoCredByPaciente(p.id),
      SupaApi.fetchSeguimientoAnemiaByPaciente(p.id),
      SupaApi.fetchAntropometriaByPaciente(p.id)
    ]);
    this.selectedPacienteCred = credRows;
    this.selectedPacienteAnemia = anemiaRows;
    const meds = antRes.rows || [];
    const age = Utils.calculateExactAge(p.fecha_nacimiento);
    const eessName = SupaApi.getEessNameById(p.eess_id);

    // Evaluar cada medición con las tablas oficiales OMS
    const evals = meds.map(m => {
      const ageM = WhoStandards.ageMonthsBetween(p.fecha_nacimiento, m.fecha);
      const zPE = (ageM != null && m.peso_kg) ? WhoStandards.calcZ('wfa', p.sexo, ageM, Number(m.peso_kg)) : null;
      const zTE = (ageM != null && m.talla_cm) ? WhoStandards.calcZ('lhfa', p.sexo, ageM, Number(m.talla_cm)) : null;
      const ptInd = (ageM != null && ageM >= 24) ? 'wfh' : 'wfl';
      const zPT = (m.peso_kg && m.talla_cm) ? WhoStandards.calcZ(ptInd, p.sexo, Number(m.talla_cm), Number(m.peso_kg)) : null;
      return {
        ...m,
        ageM,
        zPE, zTE, zPT,
        dxPE: WhoStandards.classifyPE(zPE),
        dxTE: WhoStandards.classifyTE(zTE),
        dxPT: WhoStandards.classifyPT(zPT)
      };
    });
    const last = evals.length ? evals[evals.length - 1] : null;

    // Buscar anemia más reciente
    const dxAnemiaCred = credRows.filter(s => String(s.actividad || '').includes('DX ANEMIA') && s.valor);
    const dxAnemiaMod = anemiaRows.filter(s => s.actividad === 'DX ANEMIA DEFINITIVO' && s.valor);
    const lastDxAnemia = (dxAnemiaMod[dxAnemiaMod.length - 1] || dxAnemiaCred[dxAnemiaCred.length - 1])?.valor || 'Sin registro';

    // Esquema de vacunas con fecha real (NTS 246-2026)
    const vacunas = ['BCG', 'HVB', 'PENTA 1', 'PENTA 2', 'PENTA 3', 'IPV 1', 'IPV 2', 'IPV 3', 'ROTA 1', 'ROTA 2', 'NEUMO 1', 'NEUMO 2', 'NEUMO 3', 'INFLUENZA PEDIATRICA 1', 'INFLUENZA PEDIATRICA 2', 'SPR 1', 'SPR 2', 'VARICELA', 'AMA', 'HEPATITIS A', 'DPT 1'];
    const vaxHtml = vacunas.map(v => {
      const seg = credRows.find(s => Utils.normalizeActName(s.actividad).startsWith(Utils.normalizeActName(v)) && s.fecha_realizada);
      return `<div class="vax-pill ${seg ? 'done' : 'pend'}">${seg ? '✅' : '⏳'} ${v}<div style="font-size:10px;font-weight:600;margin-top:2px;">${seg ? Utils.formatDateToShow(seg.fecha_realizada) : 'Pendiente'}</div></div>`;
    }).join('');

    // Controles CRED realizados / clave (con indicador de Peso y Talla)
    const medByDate = new Map();
    meds.forEach(m => {
      const k = Utils.formatDateToInput(m.fecha);
      if (k) medByDate.set(k, m);
    });

    const credKeyList = [
      { lbl: '1° RN', mes: 'RN', act: '1 CRED' },
      { lbl: '2° RN', mes: 'RN', act: '2 CRED' },
      { lbl: '3° RN', mes: 'RN', act: '3 CRED' },
      { lbl: '1 Mes', mes: '1 MES', act: 'CRED 1' },
      { lbl: '2 Meses', mes: '2 MESES', act: 'CRED 2' },
      { lbl: '3 Meses', mes: '3 MESES', act: 'CRED 3' },
      { lbl: '4 Meses', mes: '4 MESES', act: 'CRED 4' },
      { lbl: '6 Meses', mes: '6 MESES', act: 'CRED 5' },
      { lbl: '7 Meses', mes: '7 MESES', act: 'CRED 6' },
      { lbl: '9 Meses', mes: '9 MESES', act: 'CRED 7' },
      { lbl: '1 Año (1°)', mes: '12 MESES', act: 'CRED 1' },
      { lbl: '1a 3m (2°)', mes: '15 MESES', act: 'CRED 2' },
      { lbl: '1a 6m (3°)', mes: '18 MESES', act: 'CRED 3' },
      { lbl: '1a 9m (4°)', mes: '21 MESES', act: 'CRED 4' },
      { lbl: '2 Años (1°)', mes: '24 MESES', act: 'CRED 1' },
      { lbl: '2a 6m (2°)', mes: '30 MESES', act: 'CRED 2' },
      { lbl: '3 Años (1°)', mes: '36 MESES', act: 'CRED 1' },
      { lbl: '3a 6m (2°)', mes: '42 MESES', act: 'CRED 2' },
      { lbl: '4 Años (1°)', mes: '48 MESES', act: 'CRED 1' },
      { lbl: '4a 6m (2°)', mes: '54 MESES', act: 'CRED 2' }
    ];
    let credDoneCount = 0;
    let credMissingPtCount = 0;
    const credHtml = credKeyList.map(c => {
      const seg = credRows.find(s => Utils.normalizeMesControl(s.mes_control) === c.mes && Utils.normalizeActName(s.actividad).startsWith(c.act) && s.fecha_realizada);
      if (!seg) {
        return `<div class="vax-pill pend">⏳ ${c.lbl}<div style="font-size:10px;font-weight:600;margin-top:2px;">Pend.</div></div>`;
      }
      credDoneCount++;
      const fKey = Utils.formatDateToInput(seg.fecha_realizada);
      const med = medByDate.get(fKey);
      const hasPeso = med && med.peso_kg !== null && med.peso_kg !== '' && !isNaN(Number(med.peso_kg));
      const hasTalla = med && med.talla_cm !== null && med.talla_cm !== '' && !isNaN(Number(med.talla_cm));
      const pesoArg = hasPeso ? String(med.peso_kg) : '';
      const tallaArg = hasTalla ? String(med.talla_cm) : '';
      const obsArg = (med && med.observacion ? String(med.observacion) : '').replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\r?\n/g, ' ');
      const onClickAttr = `onclick="App.openAntropoForControl('${fKey}','${pesoArg}','${tallaArg}','${obsArg}')"`;

      if (hasPeso && hasTalla) {
        return `<div class="vax-pill done clickable" ${onClickAttr} title="Clic para editar Peso y Talla de ${c.lbl}">` +
          `✅ ${c.lbl}` +
          `<div style="font-size:10px;font-weight:600;margin-top:2px;">${Utils.formatDateToShow(seg.fecha_realizada)}</div>` +
          `<div class="cred-pt-meta">⚖️ ${med.peso_kg} kg · ${med.talla_cm} cm</div>` +
          `</div>`;
      }

      credMissingPtCount++;
      const missingTxt = (!hasPeso && !hasTalla) ? '⚠️ Falta P/T' : (!hasPeso ? '⚠️ Falta Peso' : '⚠️ Falta Talla');
      const partialMeta = (hasPeso ? `${med.peso_kg} kg` : '') + (hasTalla ? `${med.talla_cm} cm` : '');
      return `<div class="vax-pill warn clickable" ${onClickAttr} title="Clic para registrar Peso y Talla de ${c.lbl} (${Utils.formatDateToShow(seg.fecha_realizada)})">` +
        `⚠️ ${c.lbl}` +
        `<div style="font-size:10px;font-weight:600;margin-top:2px;">${Utils.formatDateToShow(seg.fecha_realizada)}</div>` +
        `<div class="cred-missing-badge">${missingTxt}</div>` +
        (partialMeta ? `<div class="cred-pt-meta">${partialMeta}</div>` : '') +
        `</div>`;
    }).join('');
    const credSummaryBadge = credDoneCount > 0
      ? `<span class="cred-pt-summary ${credMissingPtCount > 0 ? 'has-missing' : 'all-ok'}">${credDoneCount} realizados • ${credMissingPtCount > 0 ? `${credMissingPtCount} sin peso/talla (clic para completar)` : 'Todos con peso y talla'}</span>`
      : '';

    // Dosajes de Hemoglobina (CRED + Anemia)
    const hbItems = [
      ...credRows.filter(s => Utils.normalizeActName(s.actividad).includes('DOSAJE') && (s.fecha_realizada || s.valor))
        .map(s => ({ lbl: `${s.mes_control} — ${s.actividad}`, fecha: s.fecha_realizada, val: s.valor })),
      ...anemiaRows.filter(s => Utils.normalizeActName(s.actividad).includes('DOSAJE HB') && (s.fecha_realizada || s.valor))
        .map(s => ({ lbl: `${s.ciclo}`, fecha: s.fecha_realizada, val: s.valor }))
    ];
    const hbHtml = hbItems.length
      ? hbItems.map(h => `<div class="vax-pill done">🩸 ${h.lbl}<div style="font-size:10px;font-weight:600;margin-top:2px;">${h.fecha ? Utils.formatDateToShow(h.fecha) : ''}${h.val ? ` • ${h.val}` : ''}</div></div>`).join('')
      : '<span style="font-size:12px;color:var(--slate-500);">Sin dosajes de Hb registrados aún.</span>';

    // Suplementación (Hierro SF / PO y Vitamina A)
    const supItems = credRows.filter(s => {
      const n = Utils.normalizeActName(s.actividad);
      return (n.includes('HIERRO') || n.includes('VITAMINA')) && (s.fecha_realizada || s.valor);
    }).map(s => ({ lbl: `${s.mes_control} — ${s.actividad}`, fecha: s.fecha_realizada, val: s.valor }));
    const supHtml = supItems.length
      ? supItems.map(x => `<div class="vax-pill done">💊 ${x.lbl}<div style="font-size:10px;font-weight:600;margin-top:2px;">${x.fecha ? Utils.formatDateToShow(x.fecha) : x.val}</div></div>`).join('')
      : '<span style="font-size:12px;color:var(--slate-500);">Sin suplementación registrada aún.</span>';

    // Tamizajes neonatales
    const findCredVal = (kw) => {
      const s = credRows.find(x => Utils.normalizeActName(x.actividad).includes(Utils.normalizeActName(kw)) && (x.fecha_realizada || x.valor));
      return s ? (s.valor || Utils.formatDateToShow(s.fecha_realizada)) : '-';
    };

    document.getElementById('carnet-face-1').innerHTML = `
      <div class="carnet-banner">
        <div>
          <h2>${isGirl ? '👧' : '👦'} CARNET DE ATENCIÓN INTEGRAL DE LA ${isGirl ? 'NIÑA' : 'NIÑO'}</h2>
          <p>${eessName}  •  Formato Referencial MINSA / OMS</p>
        </div>
        <div style="text-align:right;font-size:12px;">
          <div><strong>HC:</strong> ${p.hc || '-'}  |  <strong>DNI/CNV:</strong> ${p.id}</div>
          <div><strong>Edad Actual:</strong> ${age.text}</div>
        </div>
      </div>

      <div class="carnet-info-grid">
        <div class="carnet-box">
          <h4>Datos del Niño y de la Madre</h4>
          <div class="carnet-data-pair">
            <div><strong>Nombre:</strong> ${p.nombres}</div>
            <div><strong>Sexo:</strong> ${isGirl ? 'Femenino (Niña)' : 'Masculino (Niño)'}</div>
            <div><strong>F. Nacimiento:</strong> ${Utils.formatDateToShow(p.fecha_nacimiento)}</div>
            <div><strong>Clasificación:</strong> ${p.tipo_seguimiento === 'bpn' ? 'BPN / Prematuro' : 'A Término'}</div>
            <div><strong>Peso al nacer:</strong> ${p.peso_nacer ? p.peso_nacer + ' kg' : '-'}</div>
            <div><strong>Sem. Gest.:</strong> ${p.sem_gest || '-'}</div>
            <div><strong>Comunidad:</strong> ${p.comunidad || '-'}</div>
            <div><strong>Cel. Madre:</strong> ${p.celular_madre || '-'}</div>
            <div style="grid-column:span 2;"><strong>Madre:</strong> ${p.nombres_madre || '-'} ${p.dni_madre ? `(DNI: ${p.dni_madre})` : ''}</div>
          </div>
        </div>

        <div class="carnet-box">
          <h4>Estado Nutricional Actual (OMS)</h4>
          <div class="carnet-data-pair">
            <div><strong>Último Peso:</strong> ${last?.peso_kg ? last.peso_kg + ' kg' : '-'}</div>
            <div><strong>Última Talla:</strong> ${last?.talla_cm ? last.talla_cm + ' cm' : '-'}</div>
            <div><strong>Dx P/E:</strong> <span class="badge ${last ? last.dxPE.cls : 'badge-muted'}">${last ? last.dxPE.label : '-'}</span></div>
            <div><strong>Dx T/E:</strong> <span class="badge ${last ? last.dxTE.cls : 'badge-muted'}">${last ? last.dxTE.label : '-'}</span></div>
            <div><strong>Dx P/T:</strong> <span class="badge ${last ? last.dxPT.cls : 'badge-muted'}">${last ? last.dxPT.label : '-'}</span></div>
            <div><strong>Dx Anemia:</strong> <span class="badge ${String(lastDxAnemia).toUpperCase().includes('SI') ? 'badge-danger' : 'badge-success'}">${lastDxAnemia}</span></div>
          </div>
          <div style="margin-top:8px;font-size:11.5px;color:var(--slate-500);">
            <strong>Tamizajes RN:</strong> Neonatal: ${findCredVal('TAMIZAJE NEONATAL')} • Hipoacusia: ${findCredVal('HIPOACUSIA')} • Catarata: ${findCredVal('CATARATA')} • Cardíaco: ${findCredVal('CARDIACO')}
          </div>
        </div>
      </div>

      <div class="carnet-box" style="margin-bottom:10px;">
        <h4>Esquema de Vacunación (con fecha de aplicación)</h4>
        <div class="vax-grid">${vaxHtml}</div>
      </div>

      <div class="carnet-box" style="margin-bottom:10px;">
        <div class="cred-box-header">
          <h4>Controles CRED (RN, 1–11 meses y 1–4 años)</h4>
          ${credSummaryBadge}
        </div>
        <div class="vax-grid">${credHtml}</div>
      </div>

      <div class="carnet-info-grid" style="margin-bottom:0;">
        <div class="carnet-box">
          <h4>Dosajes de Hemoglobina (Hb)</h4>
          <div class="vax-grid">${hbHtml}</div>
        </div>
        <div class="carnet-box">
          <h4>Suplementación (Hierro / Vitamina A)</h4>
          <div class="vax-grid">${supHtml}</div>
        </div>
      </div>
    `;

    const sexBadge = document.getElementById('carnet-curves-sex-badge');
    sexBadge.innerText = isGirl ? '👧 Patrón OMS — Niña' : '👦 Patrón OMS — Niño';
    sexBadge.className = `badge ${isGirl ? 'badge-danger' : 'badge-info'}`;

    // Puntos reales del niño para las 3 curvas OMS
    const pePoints = evals.filter(e => e.ageM != null && e.ageM <= 60 && e.peso_kg).map(e => ({ x: e.ageM, y: Number(e.peso_kg) }));
    const tePoints = evals.filter(e => e.ageM != null && e.ageM <= 60 && e.talla_cm).map(e => ({ x: e.ageM, y: Number(e.talla_cm) }));
    const useWfh = age.years >= 2;
    const ptPoints = evals.filter(e => e.peso_kg && e.talla_cm).map(e => ({ x: Number(e.talla_cm), y: Number(e.peso_kg) }));

    // Incluir peso al nacer en P/E si existe
    if (p.peso_nacer && !pePoints.some(pt => pt.x === 0)) {
      pePoints.unshift({ x: 0, y: Number(p.peso_nacer) });
    }

    this.renderWhoCurveChart('carnet-chart-pe', 'wfa', p.sexo, pePoints, 'Edad (meses)', 'Peso (kg)');
    this.renderWhoCurveChart('carnet-chart-te', 'lhfa', p.sexo, tePoints, 'Edad (meses)', 'Talla (cm)');
    this.renderWhoCurveChart('carnet-chart-pt', useWfh ? 'wfh' : 'wfl', p.sexo, ptPoints, 'Longitud/Talla (cm)', 'Peso (kg)');

    const medTbody = document.getElementById('carnet-med-tbody');
    if (antRes.missingTable) {
      medTbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:12px;">Ejecuta la sección 6 de <code>supabase_schema.sql</code> para activar la tabla de antropometría.</td></tr>';
    } else if (evals.length === 0) {
      medTbody.innerHTML = '<tr><td colspan="7" style="text-align:center;padding:12px;color:var(--slate-500);">Sin mediciones aún. Pulsa <strong>➕ Registrar Peso / Talla</strong> para trazar los puntos sobre las curvas OMS.</td></tr>';
    } else {
      medTbody.innerHTML = evals.map(e => `
        <tr>
          <td>${Utils.formatDateToShow(e.fecha)}</td>
          <td>${e.ageM != null ? e.ageM + ' m' : '-'}</td>
          <td><strong>${e.peso_kg ?? '-'}</strong></td>
          <td><strong>${e.talla_cm ?? '-'}</strong></td>
          <td><span class="badge ${e.dxPE.cls}">${e.dxPE.label}${e.zPE != null ? ` (${e.zPE})` : ''}</span></td>
          <td><span class="badge ${e.dxTE.cls}">${e.dxTE.label}${e.zTE != null ? ` (${e.zTE})` : ''}</span></td>
          <td><span class="badge ${e.dxPT.cls}">${e.dxPT.label}${e.zPT != null ? ` (${e.zPT})` : ''}</span></td>
        </tr>`).join('');
    }
  },

  renderWhoCurveChart(canvasId, indicator, sex, childPoints, xLabel, yLabel) {
    const zDefs = [
      { z: 3,  label: '+3', color: '#dc2626', width: 1.2, dash: [4, 3] },
      { z: 2,  label: '+2', color: '#d97706', width: 1.3, dash: [] },
      { z: 1,  label: '+1', color: '#84cc16', width: 0.9, dash: [3, 3] },
      { z: 0,  label: '0 (Mediana)', color: '#059669', width: 2.0, dash: [] },
      { z: -1, label: '-1', color: '#84cc16', width: 0.9, dash: [3, 3] },
      { z: -2, label: '-2', color: '#d97706', width: 1.3, dash: [] },
      { z: -3, label: '-3', color: '#dc2626', width: 1.2, dash: [4, 3] }
    ];

    const datasets = zDefs.map(d => ({
      label: d.label,
      data: WhoStandards.getCurvePoints(indicator, sex, d.z),
      borderColor: d.color,
      borderWidth: d.width,
      borderDash: d.dash,
      pointRadius: 0,
      pointHitRadius: 0,
      showLine: true,
      fill: false,
      tension: 0.35
    }));

    datasets.push({
      label: 'Niño/a',
      data: childPoints,
      borderColor: '#0f172a',
      backgroundColor: '#0f172a',
      borderWidth: 2.4,
      pointRadius: 4.5,
      pointHoverRadius: 6,
      showLine: true,
      tension: 0.15
    });

    this.renderChart(canvasId, 'scatter', { datasets }, {
      plugins: {
        legend: { display: false },
        tooltip: {
          callbacks: {
            label: (ctx) => `${ctx.dataset.label}: (${ctx.parsed.x}, ${ctx.parsed.y})`
          }
        }
      },
      scales: {
        x: {
          type: 'linear',
          title: { display: true, text: xLabel, font: { size: 11, weight: 'bold' } },
          ticks: { font: { size: 10 } }
        },
        y: {
          title: { display: true, text: yLabel, font: { size: 11, weight: 'bold' } },
          ticks: { font: { size: 10 } }
        }
      }
    });
  },

  // ==================== REPORTES ====================
  renderReportes() {
    document.getElementById('reportes-stats-container').innerHTML = `
      <div class="stat-grid" style="grid-template-columns: repeat(3, 1fr); margin-bottom:0;">
        <div class="stat-card"><div class="stat-label">Total Niños</div><div class="stat-value">${this.pacientes.length}</div></div>
        <div class="stat-card"><div class="stat-label">Registros CRED</div><div class="stat-value">${this.segCred.length}</div></div>
        <div class="stat-card"><div class="stat-label">Registros Anemia</div><div class="stat-value">${this.segAnemia.length}</div></div>
      </div>`;
  },

  // ==================== PANEL ADMINISTRADOR ====================
  async renderAdminPanel() {
    try {
      const [resumen, perfiles] = await Promise.all([
        SupaApi.fetchResumenMicrored(),
        SupaApi.fetchPerfilesAdmin()
      ]);

      this.renderChart('chart-admin-comparativo', 'bar', {
        labels: resumen.map(r => r.nombre),
        datasets: [
          { label: 'Pacientes', data: resumen.map(r => Number(r.total_pacientes)), backgroundColor: 'rgba(15,118,110,0.85)', borderRadius: 8 },
          { label: 'Anemia (SI)', data: resumen.map(r => Number(r.total_anemia_si)), backgroundColor: 'rgba(225,29,72,0.8)', borderRadius: 8 }
        ]
      }, { scales: { y: { beginAtZero: true, ticks: { stepSize: 1 } } } });

      // Tabla y Resumen consolidado de Microredes (solo Super Admin — rápido incluso con 70+ E.E.S.S.)
      if (SupaApi.isSuperAdmin()) {
        await SupaApi.loadMicroredes();
        const mrGrid = document.getElementById('admin-mr-summary-grid');
        if (mrGrid) {
          mrGrid.innerHTML = (SupaApi.allMicroredes || []).map(m => {
            const rowsMr = resumen.filter(r => r.microred_id === m.id || (!r.microred_id && (r.microred_nombre || '') === m.nombre));
            const totPac = rowsMr.reduce((acc, r) => acc + Number(r.total_pacientes || 0), 0);
            const totAnem = rowsMr.reduce((acc, r) => acc + Number(r.total_anemia_si || 0), 0);
            return `
              <div class="stat-card">
                <div class="stat-top"><span class="stat-label">${m.codigo}</span><div class="stat-icon teal">🌐</div></div>
                <div class="stat-value" style="font-size:24px;">${totPac}</div>
                <div class="stat-foot"><strong>${m.nombre}</strong> · ${rowsMr.length} E.E.S.S. · ${totAnem} anemia</div>
              </div>`;
          }).join('');
        }
        const mrTbody = document.getElementById('admin-microredes-table-body');
        if (mrTbody) {
          mrTbody.innerHTML = (SupaApi.allMicroredes || []).map(m => {
            const cntEess = SupaApi.allEess.filter(e => e.microred_id === m.id).length;
            return `
              <tr>
                <td><strong>${m.codigo}</strong></td>
                <td><strong>${m.nombre}</strong></td>
                <td>${m.red_salud || '-'}</td>
                <td>${cntEess}</td>
                <td><span class="badge ${m.activo ? 'badge-success' : 'badge-muted'}">${m.activo ? 'Activa' : 'Inactiva'}</span></td>
                <td>
                  <button class="btn btn-outline btn-sm" onclick="App.toggleMicrored('${m.id}', ${!m.activo})">${m.activo ? 'Desactivar' : 'Activar'}</button>
                </td>
              </tr>`;
          }).join('') || '<tr><td colspan="6" style="text-align:center;color:var(--slate-500);">Ejecuta <code>sql_migracion_microredes.sql</code> en Supabase para activar Microredes.</td></tr>';
        }
        this.populateEessSelectors();
      }

      document.getElementById('admin-eess-table-body').innerHTML = resumen.map(r => `
        <tr>
          <td><strong>${r.codigo_renipress}</strong></td>
          <td><strong>${r.nombre}</strong></td>
          <td><span class="badge badge-info">${r.microred_nombre || SupaApi.getMicroredNameById(r.microred_id) || 'MICRORED CUSCO'}</span></td>
          <td>${r.distrito}</td>
          <td>${r.total_pacientes}</td>
          <td>${r.total_termino} / ${r.total_bpn}</td>
          <td>${r.total_controles_cred}</td>
          <td>${r.total_anemia_si}</td>
          <td><span class="badge ${r.activo ? 'badge-success' : 'badge-muted'}">${r.activo ? 'Activo' : 'Inactivo'}</span></td>
          <td>
            <div class="row-actions">
              <button class="btn btn-soft btn-sm" onclick="App.promptChangeClaveBorrado('${r.eess_id}', '${String(r.nombre).replace(/'/g, "\\'")}')">🔑 Clave Borrado</button>
              <button class="btn btn-outline btn-sm" onclick="App.toggleEess('${r.eess_id}', ${!r.activo})">${r.activo ? 'Desactivar' : 'Activar'}</button>
            </div>
          </td>
        </tr>`).join('');

      document.getElementById('admin-users-table-body').innerHTML = perfiles.map(u => {
        const rolBadge = u.rol === 'admin' ? 'badge-warning' : (u.rol === 'microred' ? 'badge-success' : 'badge-info');
        const destino = u.rol === 'admin'
          ? 'Todas las Microredes'
          : (u.rol === 'microred'
            ? (SupaApi.getMicroredNameById(u.microred_id) || 'Microred asignada')
            : SupaApi.getEessNameById(u.eess_id));
        const canReset = SupaApi.isSuperAdmin() || (SupaApi.isMicroredAdmin() && u.rol === 'eess');
        return `
        <tr>
          <td><strong>${u.usuario}</strong></td>
          <td>${u.nombre_mostrar}</td>
          <td><span class="badge ${rolBadge}">${u.rol}</span></td>
          <td>${destino}</td>
          <td><span class="badge ${u.activo ? 'badge-success' : 'badge-muted'}">${u.activo ? 'Activo' : 'Inactivo'}</span></td>
          <td>
            ${canReset ? `<button class="btn btn-soft btn-sm" onclick="App.promptResetUserPassword('${u.id}', '${String(u.usuario).replace(/'/g, "\\'")}')">🔑 Restablecer Clave</button>` : '<span style="color:var(--slate-400); font-size:12px;">—</span>'}
          </td>
        </tr>`;
      }).join('');

      // Poblar selector de E.E.S.S. para gestionar Sectores / Comunidades
      const secEessSel = document.getElementById('admin-sector-eess-select');
      if (secEessSel) {
        const prev = secEessSel.value;
        secEessSel.innerHTML = SupaApi.allEess.map(e => `<option value="${e.id}">${e.nombre}</option>`).join('');
        if (prev && SupaApi.allEess.some(e => e.id === prev)) secEessSel.value = prev;
      }
      await SupaApi.loadSectores();
      this.renderAdminSectores();
    } catch (err) {
      Utils.showAlert('Error en Panel Admin', err.message, 'error');
    }
  },

  renderAdminSectores() {
    const eessId = document.getElementById('admin-sector-eess-select')?.value;
    const wrap = document.getElementById('admin-sectores-list');
    if (!wrap) return;
    const list = SupaApi.getSectoresByEess(eessId);
    if (list.length === 0) {
      wrap.innerHTML = '<span style="font-size:13px; color:var(--slate-500);">Aún no hay sectores registrados para este establecimiento. Agrega uno arriba (o verifica haber ejecutado el SQL de la tabla <code>sectores</code>).</span>';
      return;
    }
    wrap.innerHTML = list.map(s => {
      const safeName = String(s.nombre).replace(/'/g, "\\'");
      return `<span class="admin-sector-chip">📍 ${s.nombre}<button type="button" class="admin-sector-del" title="Eliminar sector" onclick="App.deleteAdminSector('${s.id}', '${safeName}')">&times;</button></span>`;
    }).join('');
  },

  async addAdminSector() {
    if (!SupaApi.isAdmin()) return;
    const eessId = document.getElementById('admin-sector-eess-select')?.value;
    const input = document.getElementById('admin-sector-input');
    const raw = (input?.value || '').trim();
    if (!eessId || !raw) {
      Utils.showToast('Selecciona un E.E.S.S. e ingresa al menos un sector', 'warning');
      return;
    }
    const items = raw.split(',').map(x => x.trim()).filter(Boolean);
    let ok = 0;
    try {
      for (const name of items) {
        await SupaApi.addSector(eessId, name);
        ok++;
      }
      input.value = '';
      this.renderAdminSectores();
      this.populateCommunities();
      Utils.showToast(`${ok} sector(es) agregado(s)`, 'success');
    } catch (err) {
      Utils.showAlert('Error al agregar sector', err.message, 'error');
    }
  },

  async deleteAdminSector(id, nombre) {
    if (!SupaApi.isAdmin()) return;
    const ok = await Swal.fire({
      title: '¿Eliminar sector?',
      html: `Se quitará <strong>${nombre}</strong> de la lista desplegable del establecimiento.`,
      icon: 'warning',
      showCancelButton: true,
      confirmButtonText: 'Sí, eliminar',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#e11d48'
    });
    if (!ok.isConfirmed) return;
    try {
      await SupaApi.deleteSector(id);
      this.renderAdminSectores();
      this.populateCommunities();
      Utils.showToast('Sector eliminado', 'success');
    } catch (err) {
      Utils.showAlert('Error', err.message, 'error');
    }
  },

  async toggleEess(id, activo) {
    try {
      await SupaApi.toggleEessActivo(id, activo);
      this.populateEessSelectors();
      await this.renderAdminPanel();
      Utils.showToast('Estado del establecimiento actualizado', 'success');
    } catch (err) {
      Utils.showAlert('Error', err.message, 'error');
    }
  },

  async promptChangeClaveBorrado(eessId, nombre) {
    if (!SupaApi.isAdmin()) return;
    const { value: nuevaClave, isConfirmed } = await Swal.fire({
      title: '🔑 Clave para Borrar Atenciones',
      html: `Define la nueva clave de supervisor para <strong>${nombre}</strong>:`,
      input: 'text',
      inputValue: SupaApi.allEess.find(e => e.id === eessId)?.clave_borrado || 's123',
      inputPlaceholder: 'Ej: s123',
      showCancelButton: true,
      confirmButtonText: 'Guardar Clave',
      confirmButtonColor: '#0f766e'
    });
    if (!isConfirmed || !nuevaClave || !nuevaClave.trim()) return;
    try {
      await SupaApi.updateClaveBorrado(eessId, nuevaClave.trim());
      Utils.showToast(`Clave de borrado actualizada para ${nombre}`, 'success');
    } catch (err) {
      Utils.showAlert('Error', err.message, 'error');
    }
  },

  async promptResetUserPassword(userId, usuario) {
    if (!SupaApi.isAdmin()) return;
    const { value: nuevaPwd, isConfirmed } = await Swal.fire({
      title: '🔑 Restablecer Contraseña',
      html: `Ingresa la nueva contraseña de acceso para el usuario <strong>${usuario}</strong> (mín. 6 caracteres):`,
      input: 'password',
      inputPlaceholder: 'Nueva contraseña',
      showCancelButton: true,
      confirmButtonText: 'Actualizar Contraseña',
      confirmButtonColor: '#0f766e'
    });
    if (!isConfirmed) return;
    if (!nuevaPwd || nuevaPwd.length < 6) {
      Utils.showAlert('Contraseña muy corta', 'Debe tener al menos 6 caracteres.', 'warning');
      return;
    }
    try {
      await SupaApi.resetUserPassword(userId, nuevaPwd);
      Utils.showToast(`Contraseña actualizada para ${usuario}`, 'success');
    } catch (err) {
      Utils.showAlert('Error al restablecer', err.message, 'error');
    }
  },

  openNewMicroredModal() {
    if (!SupaApi.isSuperAdmin()) return;
    document.getElementById('new-microred-form')?.reset();
    document.getElementById('new-microred-dialog').classList.add('active');
  },

  async createNewMicrored() {
    if (!SupaApi.isSuperAdmin()) return;
    const btn = document.getElementById('btn-submit-new-microred');
    btn.disabled = true;
    try {
      const res = await SupaApi.createMicroredConUsuario({
        codigo: document.getElementById('mr-codigo').value.trim(),
        nombre: document.getElementById('mr-nombre').value.trim(),
        red_salud: document.getElementById('mr-red-salud').value.trim() || 'RED CUSCO SUR',
        nombre_encargado: document.getElementById('mr-encargado').value.trim(),
        usuario: document.getElementById('mr-usuario').value.trim(),
        password: document.getElementById('mr-password').value
      });
      document.getElementById('new-microred-dialog').classList.remove('active');
      await this.renderAdminPanel();
      Utils.showAlert(
        '¡Microred Creada!',
        `Se creó <strong>${res.microred.nombre}</strong> con el encargado <code>${res.usuario}</code>. Ya puede iniciar sesión y crear sus establecimientos y sectores.`,
        'success'
      );
    } catch (err) {
      Utils.showAlert('Error al crear Microred', err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  },

  async toggleMicrored(id, activo) {
    if (!SupaApi.isSuperAdmin()) return;
    try {
      await SupaApi.toggleMicroredActivo(id, activo);
      await this.renderAdminPanel();
      Utils.showToast('Estado de la Microred actualizado', 'success');
    } catch (err) {
      Utils.showAlert('Error', err.message, 'error');
    }
  },

  async createNewEess() {
    const btn = document.getElementById('btn-submit-new-eess');
    btn.disabled = true;
    try {
      const selectedMrId = SupaApi.isSuperAdmin()
        ? (document.getElementById('eess-microred-select')?.value || null)
        : (SupaApi.perfil?.microred_id || null);
      const res = await SupaApi.createEessConUsuario({
        codigo_renipress: document.getElementById('eess-renipress').value.trim(),
        nombre: document.getElementById('eess-nombre').value.trim(),
        distrito: document.getElementById('eess-distrito').value.trim(),
        microred_id: selectedMrId,
        usuario: document.getElementById('eess-usuario').value.trim(),
        password: document.getElementById('eess-password').value,
        clave_borrado: document.getElementById('eess-clave-borrado').value.trim() || 's123'
      });
      document.getElementById('new-eess-dialog').classList.remove('active');
      this.populateEessSelectors();
      await this.renderAdminPanel();

      if (res.mode === 'auto') {
        Utils.showAlert('¡Establecimiento Creado!', `Se creó <strong>${res.data.eess.nombre}</strong> con usuario <code>${res.data.usuario}</code>. Ya puede iniciar sesión.`, 'success');
      } else if (res.mode === 'manual_user') {
        const sql = `select public.vincular_perfil_inicial('${res.usuario}@cred.local', '${res.usuario}', '${res.eess.nombre}', 'eess', '${res.eess.id}');`;
        Utils.showAlert('Establecimiento creado — falta vincular usuario', `Se registró <strong>${res.eess.nombre}</strong>.<br>Ahora en Supabase crea el usuario <code>${res.usuario}@cred.local</code> en <em>Authentication → Users</em> y ejecuta en SQL Editor:<br><br><code style="font-size:11px;word-break:break-all;">${sql}</code>`, 'info');
      } else {
        Utils.showAlert('Error', res.error || 'No se pudo crear.', 'error');
      }
    } catch (err) {
      Utils.showAlert('Error al crear E.E.S.S.', err.message, 'error');
    } finally {
      btn.disabled = false;
    }
  },

  async renderAuditoria() {
    try {
      const rows = await SupaApi.fetchAuditoria();
      document.getElementById('auditoria-table-body').innerHTML = rows.length === 0
        ? '<tr><td colspan="5" style="text-align:center;padding:24px;color:var(--slate-500);">Sin registros de auditoría aún.</td></tr>'
        : rows.map(r => `
          <tr>
            <td>${new Date(r.created_at).toLocaleString('es-PE')}</td>
            <td><span class="badge badge-info">${r.accion}</span></td>
            <td><strong>${r.usuario}</strong></td>
            <td>${r.registro_id || '-'}</td>
            <td style="font-size:12px;color:var(--slate-500);">${JSON.stringify(r.detalle)}</td>
          </tr>`).join('');
    } catch (err) {
      Utils.showAlert('Error', err.message, 'error');
    }
  },

  // ==================== TUTORIAL & BÚSQUEDA RÁPIDA ====================
  openTutorial(route) {
    const t = Tutorials[route] || Tutorials.dashboard;
    document.getElementById('tutorial-title').innerText = t.title;
    document.getElementById('tutorial-body').innerHTML = `
      <div class="tut-svg-wrap">${Svgs.guideSpark()}</div>
      ${t.steps.map((s, i) => `<div class="tut-step"><div class="tut-num">${i + 1}</div><div><h4>${s.title}</h4><p>${s.text}</p></div></div>`).join('')}
      ${t.tip ? `<div class="tut-tip">💡 <strong>Tip:</strong> ${t.tip}</div>` : ''}`;
    document.getElementById('tutorial-dialog').classList.add('active');
  },

  renderQuickSearch(query) {
    const q = String(query || '').toLowerCase().trim();
    const wrap = document.getElementById('quick-search-results');
    const items = this.pacientes.filter(p => !q || `${p.id} ${p.nombres} ${p.hc}`.toLowerCase().includes(q)).slice(0, 10);
    wrap.innerHTML = items.length === 0
      ? '<p style="text-align:center;color:var(--slate-500);padding:16px;">Sin coincidencias.</p>'
      : items.map(p => `
        <div class="qs-item" onclick="document.getElementById('quick-search-dialog').classList.remove('active'); window.location.hash='#seguimiento-cred?dni=${encodeURIComponent(p.id)}';">
          <div><strong>${p.nombres}</strong><div style="font-size:12px;color:var(--slate-500);">DNI: ${p.id} | HC: ${p.hc}</div></div>
          <span class="badge ${p.tipo_seguimiento === 'bpn' ? 'badge-warning' : 'badge-success'}">${p.tipo_seguimiento === 'bpn' ? 'BPN' : 'Término'}</span>
        </div>`).join('');
  }
};
