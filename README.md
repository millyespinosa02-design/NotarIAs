# NotarIAs

Plataforma de PLD para notarías (actividad vulnerable, art. 17, fr. XII, inciso a de la LFPIORPI).

## Archivos

- `index.html`: la aplicación completa (pantallas, motor PLD, generación de avisos XML).
- `backend.js`: conexión con la base de datos (Supabase). Inicio de sesión, alta de la notaría, invitaciones y guardado automático.
- `api/config.js`: función de Vercel que entrega al navegador la dirección de Supabase y su llave pública.
- `supabase/schema.sql`: tablas y reglas de seguridad. Se pega una vez en el SQL Editor de Supabase.

## Dos modos

- **Modo demostración**: si abres `index.html` directo, o si no hay Supabase conectado, funciona como antes con datos ficticios de la Notaría 27 de Zapopan, sin guardar nada.
- **Modo con base de datos**: en Vercel, con Supabase conectado, cada persona crea su cuenta (correo y contraseña, o Google), da de alta su notaría en ceros o entra por invitación, y todo lo que captura se guarda. Desde la pantalla de entrada se puede abrir la demostración con datos ficticios.

## Seguridad (supabase/schema.sql)

- Cada registro lleva `notaria_id`; las políticas RLS impiden ver o modificar datos de otra notaría.
- Roles por notaría: titular, encargado de cumplimiento, abogado, capturista y auditor (solo lectura). El rol lo valida la base, no solo la pantalla.
- La bitácora y el historial de cambios solo aceptan registros nuevos: nadie puede editarlos ni borrarlos desde la app. Fecha, usuario e IP los pone el servidor.
- No hay borrado de clientes, escrituras ni avisos desde la app (conservación de información).

## Puesta en marcha (una vez)

1. En Vercel: proyecto → Storage → Create Database → Supabase (plan Free) → conectar al proyecto. Vercel crea las variables `SUPABASE_URL` y `SUPABASE_PUBLISHABLE_KEY`.
2. En Supabase: SQL Editor → pegar `supabase/schema.sql` → Run.
3. Correo de confirmación: Authentication → Emails → SMTP Settings con un correo propio (el servidor de Supabase solo envía a miembros del equipo, 2 por hora), y "Confirm email" encendido.
4. Google: crear un cliente OAuth en Google Cloud y pegarlo en Authentication → Sign In / Providers → Google.
5. Authentication → URL Configuration: Site URL = dirección de Vercel; Redirect URLs = la misma y las de vista previa.
6. `supabase/reiniciar.sql` borra todos los datos de prueba (no se puede deshacer).

## Límites de esta versión

- Una notaría por cuenta. Microsoft queda para después.
- El motor PLD corre en el navegador; las reglas de seguridad de la base sí se aplican en el servidor.
- Los documentos de clientes y los acuses se guardan en un bucket privado (`documentos`), separado por notaría, con huella SHA-256.
- El aviso de privacidad incluido es una plantilla de ejemplo: debe revisarlo un abogado.
- La liga pública de seguimiento para el cliente sigue en modo demostración.
- Los umbrales y fechas son supuestos que deben confirmarse en el DOF, el SAT y la UIF. No sustituye al oficial de cumplimiento ni la asesoría legal.
