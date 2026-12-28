/**
 * CRED VISITAS — Mini-App de Campo (Cómo Llegar + Capturar GPS)
 * Comparte la misma base de datos Supabase, sesión y sectores que index.html.
 */

const VisitasApp = {
  pacientes: [],
  myLoc: null,           // { lat, lng, acc }
  travelMode: 'walking', // 'walking' | 'driving'
  selectedRutaId: null,
  selectedGpsId: null,
  DEFAULT_CENTER: [-13.5290, -71.9380],

  async init() {
    this.initTheme();
    document.getElementById('v-theme-btn')?.addEventListener('click', () => this.toggleTheme());
    document.getElementById('v-login-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.handleLogin();
    });

    if (!SupaApi.initClient()) {
      Utils.showAlert('Falta configurar Supabase', 'Revisa js/config.js antes de usar CRED Visitas.', 'warning');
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
      console.warn('Sesión inválida:', err);
      this.showLogin();
    }
  },

  initTheme() {
    const saved = localStorage.getItem('cred_theme');
    const isDark = saved === 'dark';
    document.body.classList.toggle('dark-mode', isDark);
    const btn = document.getElementById('v-theme-btn');
    if (btn) btn.innerText = isDark ? '☀️' : '🌙';
  },

  toggleTheme() {
    const isDark = document.body.classList.toggle('dark-mode');
    localStorage.setItem('cred_theme', isDark ? 'dark' : 'light');
    const btn = document.getElementById('v-theme-btn');
    if (btn) btn.innerText = isDark ? '☀️' : '🌙';
  },

  showLogin() {
    document.getElementById('v-login-screen').style.display = 'flex';
    document.getElementById('v-app-shell').style.display = 'none';
  },

  async logout() {
    const ok = await Swal.fire({
      title: '¿Cerrar sesión?',
      text: 'Saldrás de CRED Visitas en este dispositivo.',
      icon: 'question',
      showCancelButton: true,
      confirmButtonText: 'Sí, salir',
      cancelButtonText: 'Cancelar',
      confirmButtonColor: '#e11d48'
    });
    if (!ok.isConfirmed) return;
    await SupaApi.signOut();
    this.showLogin();
  },

  async handleLogin() {
    const u = document.getElementById('v-login-user').value.trim();
    const p = document.getElementById('v-login-pass').value;
    const btn = document.getElementById('v-login-btn');
    btn.disabled = true;
    btn.innerText = 'Ingresando…';
    try {
      await SupaApi.signIn(u, p);
      await this.enterApp();
    } catch (err) {
      Utils.showAlert('Error de acceso', err.message || 'Usuario o contraseña incorrectos.', 'error');
    } finally {
      btn.disabled = false;
      btn.innerText = 'Ingresar';
    }
  },

  async enterApp() {
    document.getElementById('v-login-screen').style.display = 'none';
    document.getElementById('v-app-shell').style.display = 'block';
    document.getElementById('v-eess-name').innerText =
      SupaApi.isSuperAdmin()
        ? 'Super Administrador'
        : (SupaApi.isMicroredAdmin()
          ? (SupaApi.getCurrentMicrored()?.nombre || 'Microred')
          : (SupaApi.eess?.nombre || 'E.E.S.S.'));

    const [pacientes] = await Promise.all([
      SupaApi.fetchPacientes('all'),
      SupaApi.loadSectores()
    ]);
    this.pacientes = pacientes || [];
    this.populateSectorFilter();
    this.initRouteMap();
    this.renderRutaList();
    this.renderGpsList();

    // Si viene ?dni=XXXX desde Alertas y Agenda, ir directo a ese niño
    const params = new URLSearchParams(window.location.search);
    const dniParam = params.get('dni');
    if (dniParam) {
      const target = this.pacientes.find(x => String(x.id) === String(dniParam));
      if (target) {
        if (Utils.hasExactCoords(target)) {
          this.switchTab('ruta');
          this.selectRutaPaciente(target.id);
        } else {
          this.switchTab('gps');
          this.selectGpsPaciente(target.id);
          Utils.showToast('Este niño aún no tiene GPS exacto. Captúralo aquí.', 'info');
        }
      }
    }
  },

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

  switchTab(tab) {
    const isRuta = tab === 'ruta';
    document.getElementById('v-tab-ruta').classList.toggle('active', isRuta);
    document.getElementById('v-tab-gps').classList.toggle('active', !isRuta);
    document.getElementById('vnav-ruta').classList.toggle('active', isRuta);
    document.getElementById('vnav-gps').classList.toggle('active', !isRuta);
    if (isRuta && this._routeMap) {
      setTimeout(() => this._routeMap.invalidateSize(), 120);
    }
    if (!isRuta && this._gpsMap) {
      setTimeout(() => this._gpsMap.invalidateSize(), 120);
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  populateSectorFilter() {
    const sel = document.getElementById('v-sector-filter');
    if (!sel) return;
    const oficiales = (SupaApi.allSectores || []).map(s => (s.nombre || '').trim().toUpperCase()).filter(Boolean);
    const fromPac = this.pacientes.map(p => (p.comunidad || '').trim().toUpperCase()).filter(Boolean);
    const list = [...new Set([...oficiales, ...fromPac])].sort();
    sel.innerHTML = '<option value="all">Todos los sectores</option>' +
      list.map(c => `<option value="${c.replace(/"/g, '&quot;')}">${c}</option>`).join('');
  },

  // Distancia Haversine en km (para ordenar de más cercano a más lejos)
  haversineKm(lat1, lng1, lat2, lng2) {
    const R = 6371;
    const dLat = (lat2 - lat1) * Math.PI / 180;
    const dLng = (lng2 - lng1) * Math.PI / 180;
    const a = Math.sin(dLat / 2) ** 2 +
      Math.cos(lat1 * Math.PI / 180) * Math.cos(lat2 * Math.PI / 180) * Math.sin(dLng / 2) ** 2;
    return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  },

  // ==================== TAB 1: CÓMO LLEGAR ====================
  initRouteMap() {
    if (this._routeMap || typeof L === 'undefined') return;
    const { streets, sat, osmHot } = this.createBaseLayers();
    this._routeMap = L.map('v-route-map', { layers: [streets] }).setView(this.DEFAULT_CENTER, 14);
    L.control.layers({ '🗺️ Calles (Esri)': streets, '🛰️ Satélite': sat, '🌍 OSM HOT': osmHot }, null, { position: 'topright' }).addTo(this._routeMap);
    this._markersLayer = L.layerGroup().addTo(this._routeMap);
    this._routeLineLayer = L.layerGroup().addTo(this._routeMap);
    this._meLayer = L.layerGroup().addTo(this._routeMap);
  },

  locateMe() {
    if (!navigator.geolocation) {
      Utils.showAlert('GPS no disponible', 'Tu navegador no soporta geolocalización.', 'warning');
      return;
    }
    const btn = document.getElementById('v-btn-my-loc');
    btn.disabled = true;
    btn.innerText = '📡 Ubicando…';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        btn.disabled = false;
        btn.innerText = '📍 Mi ubicación ✓';
        this.myLoc = {
          lat: Number(pos.coords.latitude.toFixed(6)),
          lng: Number(pos.coords.longitude.toFixed(6)),
          acc: Math.round(pos.coords.accuracy || 0)
        };
        this._meLayer.clearLayers();
        L.circleMarker([this.myLoc.lat, this.myLoc.lng], {
          radius: 9, color: '#ffffff', weight: 3, fillColor: '#0284c7', fillOpacity: 1
        }).bindPopup(`<strong>Tu ubicación actual</strong><br>Precisión: ±${this.myLoc.acc} m`).addTo(this._meLayer);
        this.renderRutaList();
        if (this.selectedRutaId) {
          this.drawRouteToSelected();
        } else {
          this._routeMap.setView([this.myLoc.lat, this.myLoc.lng], 15);
        }
        Utils.showToast(`Ubicación detectada (±${this.myLoc.acc} m). Lista ordenada por cercanía.`, 'success');
      },
      (err) => {
        btn.disabled = false;
        btn.innerText = '📍 Mi ubicación';
        const msg = err.code === 1
          ? 'Permiso denegado. Activa la ubicación en tu navegador.'
          : 'No se pudo obtener tu ubicación actual.';
        Utils.showAlert('GPS', msg, 'warning');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 5000 }
    );
  },

  setTravelMode(mode) {
    this.travelMode = mode;
    document.getElementById('v-mode-foot').classList.toggle('active', mode === 'walking');
    document.getElementById('v-mode-car').classList.toggle('active', mode === 'driving');
    if (this.selectedRutaId) this.drawRouteToSelected();
  },

  renderRutaList() {
    const q = (document.getElementById('v-ruta-search')?.value || '').toLowerCase().trim();
    const sec = document.getElementById('v-sector-filter')?.value || 'all';
    const withGps = this.pacientes.filter(p => {
      if (!Utils.hasExactCoords(p)) return false;
      if (sec !== 'all' && (p.comunidad || '').trim().toUpperCase() !== sec) return false;
      if (q && !`${p.id} ${p.hc || ''} ${p.nombres || ''} ${p.comunidad || ''} ${p.referencia || ''}`.toLowerCase().includes(q)) return false;
      return true;
    }).map(p => ({
      ...p,
      _distKm: this.myLoc ? this.haversineKm(this.myLoc.lat, this.myLoc.lng, Number(p.latitud), Number(p.longitud)) : null
    }));

    if (this.myLoc) {
      withGps.sort((a, b) => a._distKm - b._distKm);
    }

    document.getElementById('v-ruta-count').innerText = `${withGps.length} con GPS`;
    const listWrap = document.getElementById('v-ruta-list');
    if (withGps.length === 0) {
      listWrap.innerHTML = `<div class="card" style="text-align:center; padding:18px; color:var(--slate-500); font-size:13px;">Aún no hay niños con GPS guardado en este filtro. Ve a la pestaña <strong>📍 Guardar GPS</strong> para registrar ubicaciones.</div>`;
    } else {
      listWrap.innerHTML = withGps.map(p => {
        const active = String(p.id) === String(this.selectedRutaId) ? 'active' : '';
        const distTxt = p._distKm != null
          ? `<span class="v-dist-badge">${p._distKm < 1 ? `${Math.round(p._distKm * 1000)} m` : `${p._distKm.toFixed(2)} km`}</span>`
          : `<span class="v-dist-badge">📍 Ver</span>`;
        const safeId = String(p.id).replace(/'/g, "\\'");
        return `
          <div class="v-item ${active}" onclick="VisitasApp.selectRutaPaciente('${safeId}')">
            <div class="v-item-main">
              <div class="v-item-title">${p.nombres}</div>
              <div class="v-item-sub">HC: ${p.hc || '-'}${p.comunidad ? ` · ${p.comunidad}` : ''}${p.referencia ? ` — ${p.referencia}` : ''}</div>
            </div>
            ${distTxt}
          </div>`;
      }).join('');
    }

    // Actualizar marcadores en el mapa
    if (this._markersLayer) {
      this._markersLayer.clearLayers();
      const bounds = [];
      withGps.forEach(p => {
        const lat = Number(p.latitud);
        const lng = Number(p.longitud);
        const isSel = String(p.id) === String(this.selectedRutaId);
        bounds.push([lat, lng]);
        L.circleMarker([lat, lng], {
          radius: isSel ? 11 : 8,
          color: '#ffffff',
          weight: 2.5,
          fillColor: isSel ? '#e11d48' : '#0f766e',
          fillOpacity: 0.95
        }).on('click', () => this.selectRutaPaciente(p.id))
          .bindTooltip(p.nombres, { direction: 'top' })
          .addTo(this._markersLayer);
      });
      if (!this.selectedRutaId && bounds.length > 0) {
        if (this.myLoc) bounds.push([this.myLoc.lat, this.myLoc.lng]);
        this._routeMap.fitBounds(bounds, { padding: [26, 26], maxZoom: 16 });
      }
    }
  },

  selectRutaPaciente(dni) {
    const p = this.pacientes.find(x => String(x.id) === String(dni));
    if (!p || !Utils.hasExactCoords(p)) return;
    this.selectedRutaId = p.id;
    const banner = document.getElementById('v-route-banner');
    banner.style.display = 'block';

    const age = Utils.calculateExactAge(p.fecha_nacimiento);
    document.getElementById('vr-name').innerText = p.nombres;
    document.getElementById('vr-sub').innerText =
      `HC: ${p.hc || '-'} · ${age.text}${p.comunidad ? ` · ${p.comunidad}` : ''}${p.referencia ? ` — ${p.referencia}` : ''}`;

    const lat = Number(p.latitud).toFixed(6);
    const lng = Number(p.longitud).toFixed(6);
    document.getElementById('vr-btn-gmaps').href =
      `https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}&travelmode=${this.travelMode}`;
    document.getElementById('vr-btn-waze').href =
      `https://waze.com/ul?ll=${lat},${lng}&navigate=yes`;

    const waBtn = document.getElementById('vr-btn-wa');
    const phones = Utils.extractPhoneNumbers(p.celular_madre);
    if (phones.length > 0) {
      waBtn.style.display = 'inline-flex';
      const eessName = SupaApi.eess?.nombre || 'Establecimiento de Salud';
      const msg = encodeURIComponent(`Hola, le escribimos de ${eessName} (CRED). Estamos yendo de visita domiciliaria para ${p.nombres}.`);
      waBtn.onclick = () => {
        if (phones.length === 1) {
          window.open(`https://wa.me/51${phones[0]}?text=${msg}`, '_blank', 'noopener');
        } else {
          Swal.fire({
            title: `Enviar WhatsApp (${phones.length})`,
            html: phones.map((n, i) => `
              <div class="wa-picker-item" style="margin-bottom:8px;">
                <span class="wa-picker-num">📱 ${n}</span>
                <a href="https://wa.me/51${n}?text=${msg}" target="_blank" rel="noopener" class="btn btn-primary btn-sm">Enviar</a>
              </div>`).join(''),
            showConfirmButton: false,
            showCancelButton: true,
            cancelButtonText: 'Cerrar'
          });
        }
      };
    } else {
      waBtn.style.display = 'none';
    }

    this.renderRutaList();
    this.drawRouteToSelected();
  },

  clearRouteSelection() {
    this.selectedRutaId = null;
    document.getElementById('v-route-banner').style.display = 'none';
    this._routeLineLayer?.clearLayers();
    this.renderRutaList();
  },

  async drawRouteToSelected() {
    const p = this.pacientes.find(x => String(x.id) === String(this.selectedRutaId));
    if (!p || !Utils.hasExactCoords(p)) return;
    const destLat = Number(p.latitud);
    const destLng = Number(p.longitud);
    const metricsEl = document.getElementById('vr-metrics');
    this._routeLineLayer.clearLayers();

    // Actualizar modo en enlace Google Maps
    document.getElementById('vr-btn-gmaps').href =
      `https://www.google.com/maps/dir/?api=1&destination=${destLat.toFixed(6)},${destLng.toFixed(6)}&travelmode=${this.travelMode}`;

    if (!this.myLoc) {
      metricsEl.innerHTML = `<span class="v-metric-pill">ℹ️ Toca <strong>Mi ubicación</strong> arriba para calcular ruta y tiempo</span>`;
      this._routeMap.setView([destLat, destLng], 17);
      return;
    }

    metricsEl.innerHTML = `<span class="v-metric-pill">⏳ Calculando ruta…</span>`;
    const profile = this.travelMode === 'driving' ? 'driving' : 'foot';
    try {
      const url = `https://router.project-osrm.org/route/v1/${profile}/${this.myLoc.lng},${this.myLoc.lat};${destLng},${destLat}?overview=full&geometries=geojson`;
      const res = await fetch(url);
      const data = await res.json();
      if (data.code === 'Ok' && data.routes && data.routes[0]) {
        const route = data.routes[0];
        const coords = route.geometry.coordinates.map(([lng, lat]) => [lat, lng]);
        L.polyline(coords, { color: '#0284c7', weight: 5, opacity: 0.9 }).addTo(this._routeLineLayer);
        this._routeMap.fitBounds(L.latLngBounds(coords), { padding: [32, 32] });

        const km = route.distance / 1000;
        const mins = Math.max(1, Math.round(route.duration / 60));
        const distTxt = km < 1 ? `${Math.round(route.distance)} m` : `${km.toFixed(2)} km`;
        metricsEl.innerHTML = `
          <span class="v-metric-pill">📏 ${distTxt}</span>
          <span class="v-metric-pill">${this.travelMode === 'driving' ? '🚗' : '🚶'} ~${mins} min</span>`;
        return;
      }
    } catch (_) {
      // Respaldo con línea recta si OSRM no responde
    }

    const line = [[this.myLoc.lat, this.myLoc.lng], [destLat, destLng]];
    L.polyline(line, { color: '#0284c7', weight: 4, dashArray: '8,8' }).addTo(this._routeLineLayer);
    this._routeMap.fitBounds(L.latLngBounds(line), { padding: [32, 32] });
    const km = this.haversineKm(this.myLoc.lat, this.myLoc.lng, destLat, destLng);
    metricsEl.innerHTML = `<span class="v-metric-pill">📏 ~${km < 1 ? `${Math.round(km * 1000)} m` : `${km.toFixed(2)} km`} (línea recta)</span>`;
  },

  // ==================== TAB 2: GUARDAR GPS ====================
  renderGpsList() {
    const q = (document.getElementById('vg-search')?.value || '').toLowerCase().trim();
    const onlyMissing = !!document.getElementById('vg-only-missing')?.checked;
    const total = this.pacientes.length;
    const withGps = this.pacientes.filter(p => Utils.hasExactCoords(p)).length;
    document.getElementById('vg-stats').innerText = `${withGps} / ${total} niños con ubicación GPS guardada`;

    const filtered = this.pacientes.filter(p => {
      if (onlyMissing && Utils.hasExactCoords(p)) return false;
      if (!q) return true;
      return `${p.id} ${p.hc || ''} ${p.nombres || ''} ${p.comunidad || ''} ${p.referencia || ''}`.toLowerCase().includes(q);
    });

    const wrap = document.getElementById('vg-results-list');
    if (filtered.length === 0) {
      wrap.innerHTML = `<div style="padding:14px; text-align:center; color:var(--slate-500); font-size:13px;">No se encontraron niños.</div>`;
      return;
    }
    wrap.innerHTML = filtered.slice(0, 60).map(p => {
      const hasGps = Utils.hasExactCoords(p);
      const sel = String(p.id) === String(this.selectedGpsId) ? 'selected' : '';
      const safeId = String(p.id).replace(/'/g, "\\'");
      return `
        <div class="gps-result-item ${sel}" onclick="VisitasApp.selectGpsPaciente('${safeId}')">
          <div class="gps-result-main">
            <div class="gps-result-title">${p.nombres}</div>
            <div class="gps-result-sub">DNI/CNV: ${p.id} · HC: ${p.hc || '-'}${p.comunidad ? ` · ${p.comunidad}` : ''}</div>
          </div>
          <span class="badge ${hasGps ? 'badge-success' : 'badge-warning'}">${hasGps ? '🟢 GPS' : '🟡 Sin GPS'}</span>
        </div>`;
    }).join('');
  },

  initGpsMap(lat = null, lng = null) {
    if (typeof L === 'undefined') return;
    const has = lat !== null && lng !== null && Number.isFinite(Number(lat)) && Number.isFinite(Number(lng));
    const center = has ? [Number(lat), Number(lng)] : this.DEFAULT_CENTER;
    if (!this._gpsMap) {
      const { streets, sat, osmHot } = this.createBaseLayers();
      this._gpsMap = L.map('vg-map', { layers: [streets] }).setView(center, has ? 17 : 14);
      L.control.layers({ '🗺️ Calles (Esri)': streets, '🛰️ Satélite': sat, '🌍 OSM HOT': osmHot }, null, { position: 'topright' }).addTo(this._gpsMap);
      this._gpsMap.on('click', (ev) => this.setGpsPin(ev.latlng.lat, ev.latlng.lng, false));
      ['vg-lat', 'vg-lng'].forEach(id => {
        document.getElementById(id)?.addEventListener('change', () => {
          const la = parseFloat(document.getElementById('vg-lat').value);
          const ln = parseFloat(document.getElementById('vg-lng').value);
          if (Number.isFinite(la) && Number.isFinite(ln)) this.setGpsPin(la, ln, true);
        });
      });
    }
    if (has) {
      this.setGpsPin(lat, lng, true);
    } else {
      this.clearGpsPin();
      this._gpsMap.setView(center, 14);
    }
    setTimeout(() => this._gpsMap.invalidateSize(), 160);
  },

  setGpsPin(lat, lng, pan = true) {
    const la = Number(Number(lat).toFixed(6));
    const ln = Number(Number(lng).toFixed(6));
    document.getElementById('vg-lat').value = la;
    document.getElementById('vg-lng').value = ln;
    if (!this._gpsMap) return;
    if (!this._gpsMarker) {
      this._gpsMarker = L.marker([la, ln], { draggable: true }).addTo(this._gpsMap);
      this._gpsMarker.on('dragend', () => {
        const pos = this._gpsMarker.getLatLng();
        this.setGpsPin(pos.lat, pos.lng, false);
      });
    } else {
      this._gpsMarker.setLatLng([la, ln]);
    }
    if (pan) this._gpsMap.setView([la, ln], Math.max(this._gpsMap.getZoom(), 17));
  },

  clearGpsPin() {
    document.getElementById('vg-lat').value = '';
    document.getElementById('vg-lng').value = '';
    if (this._gpsMap && this._gpsMarker) {
      this._gpsMap.removeLayer(this._gpsMarker);
      this._gpsMarker = null;
    }
  },

  selectGpsPaciente(dni) {
    const p = this.pacientes.find(x => String(x.id) === String(dni));
    if (!p) return;
    this.selectedGpsId = p.id;
    const card = document.getElementById('vg-selected-card');
    card.style.display = 'block';
    const hasGps = Utils.hasExactCoords(p);
    document.getElementById('vg-p-name').innerText = p.nombres;
    document.getElementById('vg-p-meta').innerText = `DNI/CNV: ${p.id} · HC: ${p.hc || '-'}`;
    const st = document.getElementById('vg-p-status');
    st.className = `badge ${hasGps ? 'badge-success' : 'badge-warning'}`;
    st.innerText = hasGps ? '🟢 Con GPS' : '🟡 Sin GPS';
    document.getElementById('vg-accuracy-msg').style.display = 'none';
    document.getElementById('vg-referencia').value = p.referencia || '';

    // Tom Select de sectores del establecimiento del niño
    const sel = document.getElementById('vg-comunidad');
    const oficiales = SupaApi.getSectoresByEess(p.eess_id || SupaApi.perfil?.eess_id).map(s => s.nombre);
    const cur = String(p.comunidad || '').trim().toUpperCase();
    const list = [...new Set([...oficiales, ...(cur ? [cur] : [])])].sort();
    if (this._vgTom) { try { this._vgTom.destroy(); } catch (_) {} this._vgTom = null; }
    sel.innerHTML = '<option value="">Selecciona un sector...</option>' +
      list.map(n => `<option value="${n.replace(/"/g, '&quot;')}">${n}</option>`).join('');
    if (typeof TomSelect !== 'undefined') {
      this._vgTom = new TomSelect(sel, { create: false, allowEmptyOption: true, placeholder: 'Buscar sector...' });
      if (cur) this._vgTom.setValue(cur, true);
    } else {
      sel.value = cur;
    }

    this.renderGpsList();
    setTimeout(() => {
      this.initGpsMap(hasGps ? p.latitud : null, hasGps ? p.longitud : null);
      card.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 100);
  },

  clearGpsSelection() {
    this.selectedGpsId = null;
    document.getElementById('vg-selected-card').style.display = 'none';
    this.renderGpsList();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  },

  captureDeviceGps() {
    if (!navigator.geolocation) {
      Utils.showAlert('GPS no disponible', 'Tu dispositivo no soporta geolocalización.', 'warning');
      return;
    }
    const btn = document.getElementById('vg-btn-capture');
    const msg = document.getElementById('vg-accuracy-msg');
    btn.disabled = true;
    btn.innerText = '📡 Obteniendo GPS…';
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        btn.disabled = false;
        btn.innerText = '📍 Capturar mi ubicación GPS actual';
        const acc = Math.round(pos.coords.accuracy || 0);
        this.setGpsPin(pos.coords.latitude, pos.coords.longitude, true);
        msg.style.display = 'block';
        if (acc > 50) {
          msg.className = 'gps-accuracy-msg weak';
          msg.innerHTML = `⚠️ Señal débil (±${acc} m). Acércate a la puerta o arrastra el pin.`;
        } else {
          msg.className = 'gps-accuracy-msg good';
          msg.innerHTML = `✅ Ubicación capturada (±${acc} m). Presiona <strong>Guardar</strong>.`;
        }
      },
      (err) => {
        btn.disabled = false;
        btn.innerText = '📍 Capturar mi ubicación GPS actual';
        Utils.showAlert('GPS', err.code === 1 ? 'Permiso de ubicación denegado.' : 'No se pudo obtener señal GPS.', 'warning');
      },
      { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 }
    );
  },

  async saveGpsUbicacion() {
    if (!this.selectedGpsId) return;
    const lat = document.getElementById('vg-lat').value;
    const lng = document.getElementById('vg-lng').value;
    const comunidad = document.getElementById('vg-comunidad').value || '';
    const referencia = document.getElementById('vg-referencia').value || '';
    try {
      const updated = await SupaApi.updatePacienteUbicacion(this.selectedGpsId, {
        comunidad,
        referencia,
        latitud: lat !== '' ? lat : null,
        longitud: lng !== '' ? lng : null
      });
      const idx = this.pacientes.findIndex(x => String(x.id) === String(this.selectedGpsId));
      if (idx >= 0) this.pacientes[idx] = { ...this.pacientes[idx], ...updated };
      this.populateSectorFilter();
      this.selectGpsPaciente(this.selectedGpsId);
      this.renderRutaList();
      Utils.showToast('Ubicación guardada correctamente', 'success');
    } catch (err) {
      Utils.showAlert('Error al guardar', err.message, 'error');
    }
  }
};

document.addEventListener('DOMContentLoaded', () => VisitasApp.init());
