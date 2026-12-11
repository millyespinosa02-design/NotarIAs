# NotarIAs

Plataforma de PLD para notarías (actividad vulnerable, art. 17, fr. XII, inciso a de la LFPIORPI).

## Archivos

- `index.html`: la aplicación completa (pantallas, motor PLD, generación de avisos XML).
- `backend.js`: conexión con la base de datos (Supabase). Inicio de sesión, alta de la notaría, invitaciones y guardado automático.
- `api/config.js`: función de Vercel que entrega al navegador la dirección de Supabase y su llave pública.
- `supabase/schema.sql`: tablas y reglas de seguridad. Se pega una vez en el SQL Editor de Supabase.

## Dos modos

- **Modo demostración**: si abres `index.html` directo, o si no hay Supabase conectado, funciona como antes con datos ficticios de la Notaría 27 de Zapopan, sin guardar nada.
- **Modo con base de datos**: en Vercel, con Supabase conectado, cada persona crea su cuenta (correo y contraseña), da de alta su notaría o entra por invitación, y todo lo que captura se guarda.

## Seguridad (supabase/schema.sql)

- Cada registro lleva `notaria_id`; las políticas RLS impiden ver o modificar datos de otra notaría.
- Roles por notaría: titular, encargado de cumplimiento, abogado, capturista y auditor (solo lectura). El rol lo valida la base, no solo la pantalla.
- La bitácora y el historial de cambios solo aceptan registros nuevos: nadie puede editarlos ni borrarlos desde la app. Fecha, usuario e IP los pone el servidor.
- No hay borrado de clientes, escrituras ni avisos desde la app (conservación de información).

## Puesta en marcha (una vez)

1. En Vercel: proyecto → Storage → Create Database → Supabase (plan Free) → conectar al proyecto. Vercel crea las variables `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY`.
2. En Supabase: SQL Editor → pegar `supabase/schema.sql` → Run.
3. En Supabase: Authentication → Sign In / Providers → Email → apagar "Confirm email" (para pruebas).
4. Volver a desplegar en Vercel.

## Límites de esta versión

- Una notaría por cuenta. Inicio con correo y contraseña (Google y Microsoft quedan para después).
- El motor PLD corre en el navegador; las reglas de seguridad de la base sí se aplican en el servidor.
- Los archivos (acuses, documentos de clientes) todavía no se suben a almacenamiento: solo se registra su nombre y huella.
- La liga pública de seguimiento para el cliente sigue en modo demostración.
- Los umbrales y fechas son supuestos que deben confirmarse en el DOF, el SAT y la UIF. No sustituye al oficial de cumplimiento ni la asesoría legal.
