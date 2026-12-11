-- =====================================================================
-- NotarIAs: borrar TODOS los datos de prueba (notarías, clientes,
-- escrituras, avisos, bitácora) y dejar la base en ceros.
-- Las cuentas de usuario se conservan: al entrar, cada quien vuelve a
-- dar de alta su notaría.
-- ¡No se puede deshacer! Úsalo solo antes de capturar datos reales.
-- Supabase > SQL Editor > pega este archivo > Run.
-- =====================================================================
truncate table public.historial, public.bitacora, public.registros, public.avisos,
  public.escrituras, public.clientes, public.invitaciones, public.miembros, public.notarias;
