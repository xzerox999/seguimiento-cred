/**
 * ILUSTRACIONES SVG ANIMADAS (CRED Multi-Red)
 * Todas utilizan CSS keyframes ligeros (60fps, cero dependencias externas).
 */
const Svgs = {
  // Ilustración principal de la pantalla de Login
  loginHero() {
    return `
    <svg viewBox="0 0 420 230" fill="none" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;">
      <!-- Fondo suave -->
      <rect x="20" y="25" width="380" height="180" rx="22" fill="rgba(255,255,255,0.10)" stroke="rgba(255,255,255,0.22)" stroke-width="1.5"/>
      <!-- Nodos de los 6 establecimientos conectados -->
      <g class="svg-pulse">
        <circle cx="80" cy="80" r="10" fill="#99f6e4"/>
        <circle cx="80" cy="155" r="9" fill="#bae6fd"/>
        <circle cx="340" cy="75" r="10" fill="#99f6e4"/>
        <circle cx="345" cy="158" r="9" fill="#fde68a"/>
        <circle cx="145" cy="52" r="7" fill="#fecdd3"/>
        <circle cx="285" cy="182" r="7" fill="#bae6fd"/>
      </g>
      <g stroke="rgba(255,255,255,0.35)" stroke-width="1.8" stroke-dasharray="5 5">
        <line x1="80" y1="80" x2="210" y2="115"/>
        <line x1="80" y1="155" x2="210" y2="115"/>
        <line x1="340" y1="75" x2="210" y2="115"/>
        <line x1="345" y1="158" x2="210" y2="115"/>
        <line x1="145" y1="52" x2="210" y2="115"/>
        <line x1="285" y1="182" x2="210" y2="115"/>
      </g>
      <!-- Tarjeta central flotante -->
      <g class="svg-float">
        <rect x="140" y="65" width="140" height="100" rx="18" fill="#ffffff" fill-opacity="0.96"/>
        <circle cx="210" cy="98" r="19" fill="#ccfbf1"/>
        <!-- Corazón con pulso -->
        <g class="svg-heart" style="transform-origin:210px 99px;">
          <path d="M210 109s-11-6.6-11-13a5.5 5.5 0 0 1 10-3.1l1 1.4 1-1.4a5.5 5.5 0 0 1 10 3.1c0 6.4-11 13-11 13Z" fill="#0f766e"/>
        </g>
        <!-- Línea ECG animada -->
        <path class="svg-ecg" d="M158 140 h28 l7-11 9 20 8-14 6 5 h46" stroke="#0d9488" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      </g>
      <!-- Pequeña estrella/brillo flotante -->
      <g class="svg-float-alt">
        <rect x="305" y="102" width="52" height="32" rx="10" fill="rgba(255,255,255,0.92)"/>
        <rect x="315" y="112" width="32" height="5" rx="2.5" fill="#0d9488"/>
        <rect x="315" y="121" width="20" height="4" rx="2" fill="#99f6e4"/>
      </g>
    </svg>`;
  },

  // Ilustración compacta para el banner del Dashboard
  dashboardHero() {
    return `
    <svg viewBox="0 0 240 160" fill="none" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;">
      <g class="svg-float">
        <rect x="20" y="20" width="200" height="120" rx="18" fill="rgba(255,255,255,0.16)" stroke="rgba(255,255,255,0.32)" stroke-width="1.5"/>
        <!-- Barras animadas -->
        <rect x="48" y="88" width="20" height="30" rx="6" fill="#99f6e4" class="svg-pulse"/>
        <rect x="80" y="68" width="20" height="50" rx="6" fill="#ffffff" fill-opacity="0.9"/>
        <rect x="112" y="54" width="20" height="64" rx="6" fill="#bae6fd" class="svg-pulse"/>
        <rect x="144" y="42" width="20" height="76" rx="6" fill="#5eead4"/>
        <rect x="176" y="72" width="20" height="46" rx="6" fill="#fde68a"/>
        <!-- Línea de tendencia -->
        <path class="svg-ecg" d="M44 76 L90 58 L124 46 L160 32 L192 52" stroke="#ffffff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/>
      </g>
    </svg>`;
  },

  // Mini ilustración para Registro de Niño
  babyBadge() {
    return `
    <svg viewBox="0 0 130 95" fill="none" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;">
      <g class="svg-float">
        <circle cx="65" cy="48" r="38" fill="#ccfbf1"/>
        <circle cx="65" cy="44" r="21" fill="#fde68a"/>
        <path d="M58 24c4-6 12-5 12 2" stroke="#0f766e" stroke-width="3" stroke-linecap="round"/>
        <circle cx="57" cy="43" r="2.6" fill="#0f172a"/>
        <circle cx="73" cy="43" r="2.6" fill="#0f172a"/>
        <path d="M58 51c4 5 10 5 14 0" stroke="#0f172a" stroke-width="2.4" stroke-linecap="round"/>
        <circle cx="51" cy="49" r="3.2" fill="#fda4af" opacity="0.65"/>
        <circle cx="79" cy="49" r="3.2" fill="#fda4af" opacity="0.65"/>
      </g>
      <g class="svg-heart" style="transform-origin:106px 26px;">
        <path d="M106 34s-8-4.8-8-9.5a4 4 0 0 1 7.2-2.2l.8 1 .8-1a4 4 0 0 1 7.2 2.2c0 4.7-8 9.5-8 9.5Z" fill="#e11d48"/>
      </g>
    </svg>`;
  },

  // Mini ilustración para Reportes Excel
  reportBadge() {
    return `
    <svg viewBox="0 0 130 95" fill="none" xmlns="http://www.w3.org/2000/svg" style="width:100%;height:auto;">
      <g class="svg-float">
        <rect x="28" y="10" width="74" height="76" rx="12" fill="#e0f2fe" stroke="#0284c7" stroke-width="2"/>
        <rect x="42" y="28" width="46" height="6" rx="3" fill="#0284c7"/>
        <rect x="42" y="42" width="32" height="6" rx="3" fill="#0d9488"/>
        <rect x="42" y="56" width="40" height="6" rx="3" fill="#94a3b8"/>
        <circle cx="94" cy="70" r="14" fill="#059669" class="svg-pulse"/>
        <path d="M88 70l4 4 8-8" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/>
      </g>
    </svg>`;
  },

  // Estado vacío feliz (Alertas al día)
  allClear() {
    return `
    <svg viewBox="0 0 160 120" fill="none" xmlns="http://www.w3.org/2000/svg" style="width:150px;height:auto;margin:0 auto;">
      <g class="svg-float">
        <circle cx="80" cy="60" r="44" fill="#d1fae5"/>
        <circle cx="80" cy="60" r="32" fill="#059669" class="svg-pulse"/>
        <path d="M66 60l10 10 20-20" stroke="#fff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>
      </g>
    </svg>`;
  },

  // Cabecera de tutorial
  guideSpark() {
    return `
    <svg viewBox="0 0 120 72" fill="none" xmlns="http://www.w3.org/2000/svg" style="width:110px;height:auto;">
      <g class="svg-float">
        <rect x="16" y="10" width="88" height="52" rx="14" fill="#ccfbf1"/>
        <path d="M36 30h48M36 42h32" stroke="#0f766e" stroke-width="4" stroke-linecap="round"/>
        <circle cx="94" cy="18" r="11" fill="#f59e0b" class="svg-pulse"/>
        <text x="94" y="23" text-anchor="middle" fill="#fff" font-size="14" font-weight="800">?</text>
      </g>
    </svg>`;
  }
};
