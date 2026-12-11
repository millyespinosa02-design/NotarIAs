// Entrega al navegador la dirección de Supabase y su llave pública.
// Vercel llena estas variables solo al conectar Supabase desde Storage.
// La llave pública (publishable/anon) está pensada para el navegador:
// la seguridad la dan las políticas RLS de supabase/schema.sql.
// Nunca se envía aquí la llave secreta.
module.exports = (req, res) => {
  const env = process.env;
  const url = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL || '';
  const key =
    env.SUPABASE_PUBLISHABLE_KEY ||
    env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ||
    env.SUPABASE_ANON_KEY ||
    env.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    '';
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.status(200).send(JSON.stringify(url && key ? { url, key } : {}));
};
