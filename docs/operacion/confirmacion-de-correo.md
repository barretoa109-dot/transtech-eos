# Confirmación de correo desde cualquier dispositivo

## Qué pasaba

El correo de confirmación de registro traía un enlace `?code=` (PKCE). Ese
código solo se puede canjear en el mismo navegador donde la persona se
registró, porque ahí quedó la cookie con el verificador. Si la persona se
registraba en la computadora y abría el correo en el celular, o el cliente de
correo abría el enlace en su navegador interno, `/auth/callback` fallaba con
`AuthPKCECodeVerifierMissingError` y la mandaba al login con un aviso
equivocado ("el enlace venció"). En realidad Supabase ya había confirmado el
correo.

## Qué cambió en el código

- `/auth/callback` reconoce ese error. Si era una confirmación de registro,
  avisa "tu correo ya quedó confirmado, iniciá sesión". Si era Google, pide
  volver a intentarlo. Lo registra como `warn`, no como error.
- Nueva página `/auth/confirmar`: recibe `token_hash` y, al apretar
  "Confirmar y entrar", hace POST a `/auth/confirmar/verificar`, que canjea
  con `verifyOtp` y sigue igual que el callback (onboarding y bienvenida).
  No depende de cookies del navegador, y el canje no ocurre en el GET, así
  que los escáneres de enlaces del correo no gastan el token.

## Paso manual (dueño, en Supabase)

Authentication → Emails → **Confirm signup**: cambiar el enlace de la
plantilla de `{{ .ConfirmationURL }}` a:

```
{{ .SiteURL }}/auth/confirmar?token_hash={{ .TokenHash }}&type=email&next=/eos/onboarding
```

`Site URL` (Authentication → URL Configuration) tiene que ser el dominio de
producción. Hasta que se cambie la plantilla, sigue funcionando el camino
viejo, ahora con el aviso correcto.
