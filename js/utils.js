/**
 * UTILIDADES DE CÁLCULO Y FORMATEO
 */

const Utils = {
  // Calcular edad exacta en Años, Meses y Días
  calculateExactAge(birthDateStr) {
    if (!birthDateStr) return { text: "Sin fecha", years: 0, months: 0, days: 0, totalDays: 0 };
    
    // Normalizar formato de fecha
    const birthDate = new Date(birthDateStr);
    if (isNaN(birthDate.getTime())) return { text: "Fecha inválida", years: 0, months: 0, days: 0, totalDays: 0 };
    
    const today = new Date();
    
    let years = today.getFullYear() - birthDate.getFullYear();
    let months = today.getMonth() - birthDate.getMonth();
    let days = today.getDate() - birthDate.getDate();
    
    if (days < 0) {
      months--;
      // Obtener días del mes anterior
      const prevMonth = new Date(today.getFullYear(), today.getMonth(), 0);
      days += prevMonth.getDate();
    }
    
    if (months < 0) {
      years--;
      months += 12;
    }
    
    const totalDays = Math.floor((today - birthDate) / (1000 * 60 * 60 * 24));
    
    let text = "";
    if (years > 0) {
      text += `${years} a `;
    }
    if (months > 0 || years > 0) {
      text += `${months} m `;
    }
    text += `${days} d`;
    
    return {
      text: text.trim(),
      years: years,
      months: months,
      days: days,
      totalDays: totalDays
    };
  },

  // Formatear fecha para mostrar (DD/MM/AAAA)
  formatDateToShow(dateStr) {
    if (!dateStr) return "-";
    const str = String(dateStr).trim();
    if (!str || str === "None" || str === "null" || str === "-") return "-";
    
    // Si ya tiene formato correcto (DD/MM/AAAA)
    if (str.includes('/') && str.split('/').length === 3) return str;
    
    // Extraer solo la parte de fecha en caso de ISO
    const cleanDate = str.split('T')[0];
    const parts = cleanDate.split('-');
    if (parts.length !== 3) return str;
    return `${parts[2]}/${parts[1]}/${parts[0]}`;
  },
  
  // Formatear fecha para inputs de tipo Date (AAAA-MM-DD)
  formatDateToInput(dateStr) {
    if (!dateStr) return "";
    const str = String(dateStr).trim();
    if (!str || str === "None" || str === "null") return "";
    return str.split('T')[0];
  },

  // Calcular diferencia en días
  daysBetween(dateStr1, dateStr2) {
    if (!dateStr1 || !dateStr2) return 0;
    const str1 = String(dateStr1).split('T')[0];
    const str2 = String(dateStr2).split('T')[0];
    const d1 = new Date(str1);
    const d2 = new Date(str2);
    if (isNaN(d1.getTime()) || isNaN(d2.getTime())) return 0;
    const diffTime = Math.abs(d2 - d1);
    return Math.ceil(diffTime / (1000 * 60 * 60 * 24));
  },

  // Validar DNI
  isValidDNI(dni) {
    const reg = /^[0-9]{8}$/;
    return reg.test(String(dni).trim());
  },

  // Validar CNV (puede ser más largo)
  isValidCNV(cnv) {
    const reg = /^[0-9]{8,12}$/;
    return reg.test(String(cnv).trim());
  },

  // Extraer uno o varios celulares peruanos de 9 dígitos desde una cadena
  // Soporta separados (espacio, coma, barra, guion) o concatenados sin separador (ej: 904845899913522415)
  extractPhoneNumbers(raw) {
    if (!raw) return [];
    const str = String(raw).trim();
    if (!str || str === 'None' || str === 'null' || str === '-') return [];

    const numbers = [];
    const seen = new Set();
    const addNumber = (num) => {
      if (!num || num.length !== 9) return;
      if (!seen.has(num)) {
        seen.add(num);
        numbers.push(num);
      }
    };

    const parts = str.split(/[\s,;/|]+/).filter(Boolean);
    parts.forEach(part => {
      let digits = part.replace(/\D/g, '');
      if (!digits) return;
      if (digits.length === 11 && digits.startsWith('519')) {
        digits = digits.slice(2);
      }
      if (digits.length === 9) {
        addNumber(digits);
      } else if (digits.length > 9) {
        for (let i = 0; i + 9 <= digits.length; i += 9) {
          addNumber(digits.slice(i, i + 9));
        }
      }
    });

    // Respaldo si el único número tenía espacios internos (ej: "963 480 573")
    if (numbers.length === 0) {
      let allDigits = str.replace(/\D/g, '');
      if (allDigits.length === 11 && allDigits.startsWith('519')) {
        allDigits = allDigits.slice(2);
      }
      if (allDigits.length >= 9) {
        for (let i = 0; i + 9 <= allDigits.length; i += 9) {
          addNumber(allDigits.slice(i, i + 9));
        }
      }
    }

    return numbers;
  },

  // Verificar si un paciente tiene coordenadas GPS exactas guardadas
  hasExactCoords(paciente) {
    if (!paciente) return false;
    const lat = Number(paciente.latitud);
    const lng = Number(paciente.longitud);
    return paciente.latitud != null && paciente.latitud !== '' &&
      paciente.longitud != null && paciente.longitud !== '' &&
      Number.isFinite(lat) && Number.isFinite(lng) &&
      Math.abs(lat) <= 90 && Math.abs(lng) <= 180;
  },

  // Extraer latitud y longitud desde texto libre o link de Google Maps / WhatsApp
  parseGoogleMapsCoords(raw) {
    if (!raw) return null;
    const str = String(raw).trim();
    if (!str) return null;

    const patterns = [
      /[?&](?:q|ll|destination|center)=(-?\d{1,2}\.\d+)[,\s]+(-?\d{1,3}\.\d+)/i,
      /@(-?\d{1,2}\.\d+),(-?\d{1,3}\.\d+)/,
      /!3d(-?\d{1,2}\.\d+)!4d(-?\d{1,3}\.\d+)/,
      /(-?\d{1,2}\.\d{3,})[,\s;]+(-?\d{1,3}\.\d{3,})/
    ];
    for (const re of patterns) {
      const m = str.match(re);
      if (m) {
        const lat = parseFloat(m[1]);
        const lng = parseFloat(m[2]);
        if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) {
          return { lat: Number(lat.toFixed(6)), lng: Number(lng.toFixed(6)) };
        }
      }
    }
    return null;
  },

  // Construir URL de Google Maps (coordenadas exactas o búsqueda por dirección de respaldo)
  getGoogleMapsUrl(paciente) {
    if (this.hasExactCoords(paciente)) {
      const lat = Number(paciente.latitud).toFixed(6);
      const lng = Number(paciente.longitud).toFixed(6);
      return `https://www.google.com/maps?q=${lat},${lng}`;
    }
    const parts = [
      paciente?.referencia,
      paciente?.comunidad,
      paciente?.distrito || 'SAN SEBASTIAN',
      'Cusco',
      'Peru'
    ].map(x => String(x || '').trim()).filter(Boolean);
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(parts.join(', '))}`;
  },

  // ==================== AJUSTE DE HEMOGLOBINA POR ALTITUD (NTS 213-2024 / OMS) ====================
  // Altitud referencial en msnm por distrito de Cusco (default Cusco ciudad: 3399 msnm)
  getAltitudeForDistrito(distrito) {
    const d = String(distrito || '').toUpperCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();
    const map = {
      'SAN SEBASTIAN': 3295,
      'SAN JERONIMO': 3244,
      'SAYLLA': 3138,
      'OROPESA': 3116,
      'CUSCO': 3399,
      'WANCHAQ': 3366,
      'SANTIAGO': 3400,
      'POROY': 3499,
      'CCORCA': 3635,
      'RONDOCAN': 3360,
      'CONCHACALLE': 3250,
      'URUBAMBA': 2871,
      'CALCA': 2928,
      'SICUANI': 3552,
      'ESPINAR': 3927,
      'QUIQUIJANA': 3210,
      'ANTA': 3337,
      'PAUCARTAMBO': 2906
    };
    return map[d] || 3399;
  },

  // Factor de ajuste (g/dL) según NTS N° 213-MINSA/DGIESP-2024 (OMS)
  calculateHbAltitudeAdjustment(altitudM) {
    const m = Number(altitudM || 0);
    if (!Number.isFinite(m) || m < 500) return 0;
    // Fórmula oficial OMS/MINSA 2024 (g/L -> convertido a g/dL)
    const adjGPerL = (0.0056384 * m) + (0.0000003 * m * m);
    return Number((adjGPerL / 10).toFixed(2));
  },

  // Calcular Hb ajustada y clasificación de anemia (niños 6 a 59 meses: corte < 10.5 g/dL OMS 2024 / NTS 213)
  evaluateHb(rawText, distrito = 'SAN SEBASTIAN', ageMonths = 12) {
    const match = String(rawText || '').replace(',', '.').match(/\d+(\.\d+)?/);
    if (!match) return null;
    const hbObs = parseFloat(match[0]);
    if (!Number.isFinite(hbObs) || hbObs < 2 || hbObs > 22) return null;

    const altM = this.getAltitudeForDistrito(distrito);
    const adj = this.calculateHbAltitudeAdjustment(altM);
    const hbAdj = Number((hbObs - adj).toFixed(1));

    // Puntos de corte NTS 213-2024 (niños 6-23m: 10.5 / 9.5 / 7.0; 24-59m: 11.0 / 10.0 / 7.0)
    const isUnder24 = ageMonths == null || ageMonths < 24;
    const cutNormal = isUnder24 ? 10.5 : 11.0;
    const cutLeve = isUnder24 ? 9.5 : 10.0;

    let label = 'Normal';
    let color = 'green';
    if (hbAdj < 7.0) { label = 'Anemia Severa'; color = 'red'; }
    else if (hbAdj < cutLeve) { label = 'Anemia Moderada'; color = 'red'; }
    else if (hbAdj < cutNormal) { label = 'Anemia Leve'; color = 'amber'; }

    return { hbObs, altM, adj, hbAdj, label, color, cutNormal };
  },

  // Generar ID temporal corto
  generateTempId() {
    return 'TEMP-' + Math.random().toString(36).substr(2, 9).toUpperCase();
  },

  // Obtener fecha límite programada para cada control CRED basado en fecha de nacimiento
  calculateScheduledDate(birthDateStr, mesControl, actName = '') {
    if (!birthDateStr) return "";
    const str = String(birthDateStr).trim();
    if (!str || str === "None" || str === "null") return "";
    const datePart = str.split('T')[0];
    const parts = datePart.split('-');
    if (parts.length !== 3) return "";
    const birth = new Date(parseInt(parts[0], 10), parseInt(parts[1], 10) - 1, parseInt(parts[2], 10), 12, 0, 0);
    if (isNaN(birth.getTime())) return "";
    
    const cleanMes = String(mesControl || "RN").toUpperCase().trim();
    const cleanAct = this.normalizeActName(actName);
    let targetDate = new Date(birth);
    
    if (["RN", "LUGAR", "VACUNA", "CONTROL RN", "TAMIZAJES EN EL RECIEN NACIDO", "VISITA DOMICIL.", "OBSERVACION"].includes(cleanMes)) {
      if (cleanAct.includes("27 DIAS")) targetDate.setDate(targetDate.getDate() + 7);
      else if (cleanAct.includes("1 CRED")) targetDate.setDate(targetDate.getDate() + 3);
      else if (cleanAct.includes("2 CRED")) targetDate.setDate(targetDate.getDate() + 7);
      else if (cleanAct.includes("3 CRED")) targetDate.setDate(targetDate.getDate() + 15);
      else if (cleanAct.includes("TAMIZAJE NEONATAL")) targetDate.setDate(targetDate.getDate() + 2);
      return targetDate.toISOString().split('T')[0];
    }
    
    let addMonths = 0;
    
    if (cleanMes.includes("1 MES") && !cleanMes.includes("AÑO")) addMonths = 1;
    else if (cleanMes.includes("2 MESES") && !cleanMes.includes("AÑO")) addMonths = 2;
    else if (cleanMes.includes("3 MESES") && !cleanMes.includes("AÑO")) addMonths = 3;
    else if (cleanMes.includes("4 MESES") && !cleanMes.includes("AÑO")) addMonths = 4;
    else if (cleanMes.includes("5 MESES") && !cleanMes.includes("AÑO")) addMonths = 5;
    else if (cleanMes.includes("6 MESES") && !cleanMes.includes("AÑO")) addMonths = 6;
    else if (cleanMes.includes("7 MESES") && !cleanMes.includes("AÑO")) addMonths = 7;
    else if (cleanMes.includes("8 MESES") && !cleanMes.includes("AÑO")) addMonths = 8;
    else if (cleanMes.includes("9 MESES") && !cleanMes.includes("AÑO")) addMonths = 9;
    else if (cleanMes.includes("10 MESES")) addMonths = 10;
    else if (cleanMes.includes("11 MESES")) addMonths = 11;
    else if (cleanMes.includes("1 AÑO") && cleanMes.includes("3 MESES")) addMonths = 15;
    else if (cleanMes.includes("1 AÑO") && cleanMes.includes("4 MESES")) addMonths = 16;
    else if (cleanMes.includes("1 AÑO") && cleanMes.includes("5 MESES")) addMonths = 17;
    else if ((cleanMes.includes("1 AÑO") || cleanMes.includes("1AÑO")) && cleanMes.includes("6 MESES")) addMonths = 18;
    else if (cleanMes.includes("1 AÑO") && cleanMes.includes("7 MESES")) addMonths = 19;
    else if ((cleanMes.includes("1 AÑO") || cleanMes.includes("1AÑO")) && cleanMes.includes("8 MESES")) addMonths = 20;
    else if (cleanMes.includes("1 AÑO") && cleanMes.includes("9 MESES")) addMonths = 21;
    else if (cleanMes.includes("1 AÑO")) addMonths = 12;
    else if (cleanMes.includes("2 AÑOS") && cleanMes.includes("1 MES")) addMonths = 25;
    else if (cleanMes.includes("2 AÑOS") && cleanMes.includes("2 MESES")) addMonths = 26;
    else if (cleanMes.includes("2 AÑOS") && cleanMes.includes("3 MESES")) addMonths = 27;
    else if (cleanMes.includes("2 AÑOS") && cleanMes.includes("4 MESES")) addMonths = 28;
    else if (cleanMes.includes("2 AÑOS") && cleanMes.includes("5 MESES")) addMonths = 29;
    else if (cleanMes.includes("2 AÑOS") && cleanMes.includes("6 MESES")) addMonths = 30;
    else if (cleanMes.includes("2 AÑOS")) addMonths = 24;
    else if (cleanMes.includes("3 AÑOS") && cleanMes.includes("1 MES")) addMonths = 37;
    else if (cleanMes.includes("3 AÑOS") && cleanMes.includes("2 MESES")) addMonths = 38;
    else if (cleanMes.includes("3 AÑOS") && cleanMes.includes("3 MESES")) addMonths = 39;
    else if (cleanMes.includes("3 AÑOS") && cleanMes.includes("6 MESES")) addMonths = 42;
    else if (cleanMes.includes("3 AÑOS")) addMonths = 36;
    else if (cleanMes.includes("4 AÑOS") && cleanMes.includes("1 MES")) addMonths = 49;
    else if (cleanMes.includes("4 AÑOS") && cleanMes.includes("2 MESES")) addMonths = 50;
    else if (cleanMes.includes("4 AÑOS") && cleanMes.includes("3 MESES")) addMonths = 51;
    else if (cleanMes.includes("4 AÑOS") && cleanMes.includes("6 MESES")) addMonths = 54;
    else if (cleanMes.includes("4 AÑOS")) addMonths = 48;
    
    targetDate.setMonth(targetDate.getMonth() + addMonths);
    if (cleanAct.includes("DESPUES DE 7 DIAS")) {
      targetDate.setDate(targetDate.getDate() + 7);
    }
    return targetDate.toISOString().split('T')[0];
  },

  // Determinar si una actividad es exclusivamente una columna automática de conteo de días
  isAutoDaysActivity(name) {
    const clean = this.normalizeActName(name);
    return /^DIAS(\s+\d+)?$/.test(clean);
  },

  // Normalizar nombre de actividad para comparaciones robustas
  normalizeActName(name) {
    if (!name) return "";
    let clean = String(name)
      .toUpperCase()
      .replace(/[\r\n]+/g, " ") // Reemplazar saltos de línea por espacio
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // Eliminar acentos/diacríticos
      .replace(/[^A-Z0-9 ]/g, "") // Mantener solo caracteres alfanuméricos y espacios
      .replace(/\s+/g, " ") // Colapsar espacios múltiples
      .trim();

    // Normalizaciones específicas para Consejería
    if (clean.includes("CONSEJERIA LACTANCIA MATERNA EXCLUSIVA")) {
      return "CONSEJERIA LACTANCIA MATERNA EXCLUSIVA";
    }
    if (clean.includes("CONSEJERIA ALIMENTACION COMPLEMENTARIA")) {
      return "CONSEJERIA ALIMENTACION COMPLEMENTARIA";
    }
    if (clean.includes("ORIENTACION NUTRICIONAL")) {
      // Unificar nombres largos de consejería nutricional
      return "CONSEJERIA ORIENTACION NUTRICIONAL";
    }

    // Normalizaciones específicas para Días
    if (clean.includes("DIAS DE DIFERENCIA")) {
      clean = clean.replace("DIAS DE DIFERENCIA", "");
    }
    if (clean.startsWith("DIAS ")) {
      // Ej: "DIAS 2" -> "DIAS 2", "DIAS" -> "DIAS"
      return clean.trim();
    }
    if (clean === "DIAS") {
      return "DIAS";
    }
    
    // Normalizar dosis de HIERRO (ej: "HIERRO SF 2" -> "HIERRO SF 2", etc.)
    if (clean.startsWith("HIERRO SF") || clean.startsWith("HIERRO SF ")) {
      const numMatch = clean.match(/\d+/);
      const num = numMatch ? numMatch[0] : "";
      return ("HIERRO SF " + num).trim();
    }

    return clean;
  },

  // Normalizar mes_control para mapear correctamente del Excel al Catálogo
  normalizeMesControl(mes) {
    if (!mes) return "RN";
    const clean = String(mes)
      .toUpperCase()
      .replace(/[\r\n]+/g, " ")
      .normalize("NFD").replace(/[\u0300-\u036f]/g, "")
      .replace(/[^A-Z0-9 ]/g, "")
      .replace(/\s+/g, " ")
      .trim();

    // Mapear variaciones del recién nacido
    if (["LUGAR", "VACUNA", "CONTROL RN", "TAMIZAJES EN EL RECIEN NACIDO", "RN", "RECIEN NACIDO"].includes(clean)) {
      return "RN";
    }

    // Mapear meses específicos
    if (clean === "1 MES") return "1 MES";
    if (clean === "2 MESES") return "2 MESES";
    if (clean === "3 MESES") return "3 MESES";
    if (clean === "4 MESES") return "4 MESES";
    if (clean === "5 MESES") return "5 MESES";
    if (clean === "6 MESES") return "6 MESES";
    if (clean === "7 MESES") return "7 MESES";
    if (clean === "8 MESES") return "8 MESES";
    if (clean === "9 MESES") return "9 MESES";
    if (clean === "10 MESES") return "10 MESES";
    if (clean === "11 MESES") return "11 MESES";

    // Mapear 1 año y fracciones
    if (["CRED 1 ANIO", "CRED 1 ANO", "12 MESES", "1 ANIO", "1 ANO"].includes(clean)) {
      return "12 MESES";
    }
    if (["1 ANIO 3 MESES", "1 ANO 3 MESES", "15 MESES"].includes(clean)) {
      return "15 MESES";
    }
    if (["1 ANIO 6 MESES", "1 ANO 6 MESES", "18 MESES", "1ANIO 6 MESES", "1ANO 6 MESES"].includes(clean)) {
      return "18 MESES";
    }

    // Mapear 2 años y fracciones
    if (["CRED 2 ANIOS", "CRED 2 ANOS", "24 MESES", "2 ANIOS", "2 ANOS"].includes(clean)) {
      return "24 MESES";
    }
    if (["2 ANIOS 6 MESES", "2 ANO 6 MESES", "2 ANOS 6 MESES", "30 MESES"].includes(clean)) {
      return "30 MESES";
    }

    // Mapear 3 y 4 años
    if (["CRED 3 ANIOS", "CRED 3 ANOS", "3 ANIOS", "3 ANOS", "36 MESES"].includes(clean)) {
      return "36 MESES";
    }
    if (["CRED 4 ANIOS", "CRED 4 ANOS", "4 ANIOS", "4 ANOS", "48 MESES"].includes(clean)) {
      return "48 MESES";
    }

    // Por defecto, retornar el valor limpio
    return clean;
  },

  // Obtener color del estado de días (green o red) según el mes de control y el valor
  getDaysStatusColor(diasVal, mesControl, actName) {
    const dias = parseInt(diasVal, 10);
    if (isNaN(dias)) return "neutral";
    
    const rawMes = String(mesControl || "").toUpperCase().trim();
    const cleanMes = this.normalizeMesControl(mesControl);
    const cleanAct = this.normalizeActName(actName);
    
    let minG = 30, maxG = 37; // default mensual
    
    if (cleanMes === "RN") {
      if (cleanAct === "DIAS" && rawMes.includes("VACUNA")) { // BCG / HVB
        minG = 0; maxG = 1;
      } else if (cleanAct === "DIAS 2") { // 2 CRED
        minG = 7; maxG = 14;
      } else if (cleanAct === "DIAS 3") { // 3 CRED
        minG = 15; maxG = 21;
      } else if (cleanAct === "DIAS 5") { // Tamizaje
        minG = 2; maxG = 6;
      } else { // 1 CRED (DIAS en CONTROL RN)
        minG = 3; maxG = 6;
      }
    } else if (["15 MESES", "18 MESES", "39 MESES", "42 MESES", "51 MESES", "54 MESES"].includes(cleanMes)) {
      if (cleanAct.includes("DIAS")) {
        minG = 90; maxG = 97;
      }
    } else if (["24 MESES", "30 MESES", "36 MESES", "48 MESES"].includes(cleanMes)) {
      if (cleanAct.includes("DIAS")) {
        minG = 180; maxG = 187;
      }
    }
    
    if (dias >= minG && dias <= maxG) {
      return "green";
    } else {
      return "red";
    }
  },

  // Mostrar una alerta profesional usando SweetAlert2
  showAlert(title, text, icon = 'info') {
    if (window.Swal) {
      return Swal.fire({
        title: title,
        html: text.replace(/\n/g, '<br>'), // permitir saltos de línea
        icon: icon,
        confirmButtonColor: '#1F4E79'
      });
    } else {
      alert(`${title}\n\n${text}`);
      return Promise.resolve();
    }
  },

  showToast(title, icon = 'success') {
    if (window.Swal) {
      const Toast = Swal.mixin({
        toast: true,
        position: 'top-end',
        showConfirmButton: false,
        timer: 3500,
        timerProgressBar: true,
        didOpen: (toast) => {
          toast.onmouseenter = Swal.stopTimer;
          toast.onmouseleave = Swal.resumeTimer;
        }
      });
      return Toast.fire({
        icon: icon,
        title: title
      });
    } else {
      console.log("Toast:", title);
      return Promise.resolve();
    }
  }
};

