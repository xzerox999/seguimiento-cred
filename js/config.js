/**
 * CONFIGURACIÓN DE SUPABASE
 * Reemplaza estos valores con los de tu proyecto en:
 * Supabase Dashboard -> Project Settings -> API
 *
 * NOTA DE SEGURIDAD: La 'anon key' (public) SÍ es segura en el frontend
 * porque toda la protección real la aplican las políticas RLS en PostgreSQL.
 * NUNCA pongas aquí la 'service_role key'.
 */
window.SUPABASE_CONFIG = {
  url: "https://xgzsbqffqyxhgvrbflyn.supabase.co",        // Ej: https://abcdefghijk.supabase.co
  anonKey: "sb_publishable_uF3_LwdeWnitM1CZnnTJCQ_krLuy-01", // Ej: eyJhbGciOiJIUzI1NiIsInR5cCI6...
  emailDomain: "cred.local",
  appName: "CRED Multi-Red",
  microredName: "Microred Cusco",
  defaultDeletePassword: "s123"
};
