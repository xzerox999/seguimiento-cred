/**
 * TUTORIALES INTERACTIVOS POR MÓDULO
 * Explica paso a paso cómo llenar y aprovechar cada sección del sistema.
 */
const Tutorials = {
  dashboard: {
    title: 'Guía del Panel Principal',
    steps: [
      { title: 'Revisa los indicadores (KPIs)', text: 'En la parte superior ves el total de niños, cuántos son a Término, cuántos BPN/Prematuros y cuántas alertas vencidas o próximas tienes.' },
      { title: 'Filtra gráficos y padrón al mismo tiempo', text: 'Al cambiar Programa, Sexo, Comunidad o Etapa (ej. Con Anemia Dx: SI), tanto los gráficos como la tabla de abajo se actualizan instantáneamente.' },
      { title: 'Búsqueda rápida desde cualquier lugar', text: 'Pulsa Ctrl + K (o el botón "Buscar rápido" en el menú) para saltar a la ficha de un niño escribiendo su DNI, HC o apellido.' }
    ],
    tip: 'Si eres Administrador, en la barra superior puedes cambiar entre "Todos los E.E.S.S." o un establecimiento específico.'
  },
  agenda: {
    title: 'Guía de Alertas y Agenda 2.0',
    steps: [
      { title: 'Usa las tarjetas de acceso rápido', text: 'Haz clic en "Vencidos", "Esta Semana", "Visitas Domicil." o "Vacunas Pend." para filtrar en un clic.' },
      { title: 'Contacta a la madre por WhatsApp', text: 'Si la madre tiene celular registrado, pulsa "📱 WhatsApp" para abrir un mensaje recordatorio prellenado con el nombre de tu E.E.S.S. y la fecha.' },
      { title: 'Exporta tu Hoja de Ruta', text: 'El botón "📥 Exportar Hoja de Ruta" descarga un Excel limpio con la lista filtrada para tus brigadas de campo o llamadas del día.' }
    ],
    tip: 'Para mantener esta lista limpia, solo se muestran controles clave (CRED, vacunas, dosajes, hierro y visitas domiciliarias) pendientes.'
  },
  'registro-paciente': {
    title: 'Guía para Registrar un Nuevo Niño',
    steps: [
      { title: 'Paso 1: Datos del Niño (sin duplicados)', text: 'Ingresa HC, DNI o CNV. Apenas termines de escribir el DNI/CNV, el sistema verifica en TODA la red si ya existe en tu E.E.S.S. o en otro establecimiento.' },
      { title: 'Paso 2: Datos de la Madre', text: 'Registra el celular de la madre para habilitar los recordatorios directos por WhatsApp desde la Agenda.' },
      { title: 'Paso 3: Clasificación CRED', text: 'Si el peso al nacer es menor a 2.500 kg o nació con menos de 37 semanas, el sistema te recomienda clasificarlo como BPN / Prematuro.' }
    ],
    tip: 'Si el niño ya existe en otro E.E.S.S., pide al Administrador de la Microred que realice la transferencia desde el Panel Administrador.'
  },
  'seguimiento-cred': {
    title: 'Guía de Seguimiento CRED y Registro Rápido',
    steps: [
      { title: 'Registro Rápido en Lote (⚡)', text: 'Pulsa "⚡ Registro Rápido del Mes" cuando el niño viene a su control completo: eliges una sola fecha, marcas con casillas todas las actividades realizadas (CRED, vacunas, tamizajes, hierro) y guardas todo en 1 clic.' },
      { title: 'Celdas automáticas vs. manuales', text: 'Únicamente las filas "dias" se calculan solas con fórmula y muestran semáforo verde/rojo según rango meta (ej. Vacuna HVB: 0-1 día; 1° CRED: 3-6 días). Todas las Visitas Domiciliarias y Dosajes Hb son de ingreso manual.' },
      { title: 'Eliminar una atención', text: 'Si cometiste un error, pulsa "🗑️ Eliminar". Te pedirá la contraseña de tu establecimiento (inicial: s123) y quedará registrado en la Auditoría.' }
    ],
    tip: 'Activa el interruptor "Solo pendientes" arriba de la línea de tiempo para enfocarte únicamente en lo que falta en consulta.'
  },
  'seguimiento-anemia': {
    title: 'Guía de Anemia y Suplementación',
    steps: [
      { title: 'Acordeones con contador de avance', text: 'Cada tratamiento (1° al 6°, Término, Repetitivo) y cada mes de suplementación se abre con un clic y muestra cuántos controles llevan completados.' },
      { title: 'Registra el valor de Hb', text: 'En los controles de "DOSAJE HB", escribe el número (ej. 10.4 o Hb 11.2). El sistema dibuja automáticamente la curva de evolución de hemoglobina con línea de referencia de 11.0 g/dL.' },
      { title: 'Eliminación protegida', text: 'Cada registro guardado se puede editar o eliminar con la contraseña de seguridad de tu E.E.S.S.' }
    ],
    tip: 'Usa "🖨️ Imprimir Ficha" para obtener una hoja limpia y adjuntarla a la historia clínica física.'
  },
  reportes: {
    title: 'Guía de Reportes Excel MINSA',
    steps: [
      { title: 'Descarga completa en 1 archivo', text: 'El botón "Descargar Excel Completo" genera 3 hojas: Niños a Término (290 cols), BPN/Prematuros (297 cols) y Seguimiento Anemia.' },
      { title: 'Fórmulas limpias sin errores', text: 'Las columnas de "dias" se exportan con fórmulas Excel limpias y color verde/rojo automático.' }
    ],
    tip: 'Si eres Administrador, selecciona primero en la barra superior si deseas exportar todos los E.E.S.S. juntos o uno específico.'
  },
  admin: {
    title: 'Guía del Panel Administrador',
    steps: [
      { title: 'Crear nuevos establecimientos', text: 'Pulsa "➕ Nuevo Establecimiento" e ingresa código RENIPRESS, nombre, distrito, usuario y contraseña inicial para dar de alta cualquiera de los otros 5 E.E.S.S.' },
      { title: 'Transferir niños entre sedes', text: 'Solo el Administrador puede transferir un niño de un establecimiento a otro. Hazlo desde la ficha del niño ("🔄 Transferir E.E.S.S.").' },
      { title: 'Comparativo de red', text: 'El gráfico superior compara el padrón y avance entre todos los establecimientos registrados.' }
    ],
    tip: 'Toda creación de establecimiento, transferencia o eliminación queda guardada en la pestaña "Auditoría".'
  },
  auditoria: {
    title: 'Guía de Auditoría',
    steps: [
      { title: 'Trazabilidad completa', text: 'Aquí puedes revisar en orden cronológico quién eliminó una atención, qué niño fue transferido entre sedes y qué establecimientos se crearon.' }
    ],
    tip: 'Esta sección solo es visible para el usuario Administrador.'
  }
};
