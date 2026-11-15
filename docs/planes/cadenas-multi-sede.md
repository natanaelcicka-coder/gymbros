# Cadenas y franquicias (propuesta, 14/11/2026)

> Estado: **propuesta para que decida el dueño**. No hay código ni migraciones todavía.
> Pedido: "Panel centralizado para cadenas con permisos por sede, consolidación de reportes y transferencias de
> socios entre sucursales. Cada uno es independiente, paga lo suyo, pero uno o varios owners pueden gestionarlo,
> ver los cobros, cantidad de miembros, etc."

## 1. La idea en una frase

Una **cadena** es un grupo de gimnasios que siguen siendo independientes: cada uno tiene su suscripción a GymBrOS,
sus socios, su caja y su equipo. La cadena agrega **una capa arriba**: dueños de la cadena que ven y comparan todos
los gimnasios juntos y pueden pasar socios de uno a otro.

## 2. Sede (lo que ya existe) vs. gimnasio de una cadena (lo nuevo)

|                   | **Sede** (`gym_branches`, hoy, solo Max) | **Gimnasio de una cadena** (nuevo)                   |
| ----------------- | ---------------------------------------- | ---------------------------------------------------- |
| Qué es            | otra dirección del mismo negocio         | otro negocio (puede ser otro dueño, un franquiciado) |
| Suscripción       | una sola, la del gimnasio                | una por gimnasio: **cada uno paga lo suyo**          |
| Socios y caja     | compartidos                              | separados                                            |
| @usuario y carnet | uno solo                                 | uno por gimnasio                                     |
| Uso típico        | "abrí un segundo local"                  | cadena con varios locales o franquicia               |

Las dos cosas conviven. Un gimnasio de la cadena puede tener además sus propias sedes si está en Max.

## 3. Cómo se arma una cadena

1. Un dueño crea la cadena desde el panel ("Cadena" en el menú) y le pone nombre. Queda como **titular de la
   cadena**.
2. Suma gimnasios:
   - **los suyos** (donde ya es dueño): entran directo;
   - **los de otro dueño** (franquiciado): le manda una invitación y el **dueño titular de ese gimnasio la acepta**.
     Al aceptar elige qué le muestra a la cadena (ver §5). Sin aceptación no se ve nada: cada gimnasio es dueño de
     sus datos.
3. Un gimnasio está en **una sola cadena** a la vez y puede salirse cuando quiera (su dueño titular decide). Al
   salir, la cadena deja de verlo; los datos del gimnasio no se tocan.

## 4. Quién gestiona la cadena (permisos)

Roles de la cadena, aparte de los roles de cada gimnasio (dueño, recepción, entrenador), que no cambian:

| Rol en la cadena                | Qué puede                                                                         |
| ------------------------------- | --------------------------------------------------------------------------------- |
| **Titular** (uno solo)          | todo, más sumar o sacar dueños de la cadena, cerrar la cadena                     |
| **Dueño de la cadena** (varios) | ver el panel consolidado, invitar gimnasios, transferir socios                    |
| **Supervisor**                  | ver el panel consolidado **sin plata** (socios, asistencia, vencidos en cantidad) |

**Permisos por sede:** cada dueño o supervisor de la cadena puede tener acceso a **todos** los gimnasios o a
**algunos** (por ejemplo, un supervisor de zona que ve 3 de 10). Ver el consolidado **no** da permiso para operar el
gimnasio: para cobrar o editar socios hay que ser del equipo de ese gimnasio, como hoy.

## 5. Qué ve la cadena de cada gimnasio

Cada gimnasio, al entrar, comparte uno de dos niveles (lo elige su dueño titular y lo puede cambiar):

- **Números de socios:** activos, altas y bajas, vencidos (cantidad), asistencia, socios por plan.
- **Números de socios + cobros:** lo anterior más cobrado, facturado, pendiente, vencido en pesos y cobros por
  medio de pago.

Nunca se comparten: teléfonos, emails, apto físico ni la ficha del socio. El consolidado muestra **números, no
personas**. Los gimnasios propios del titular entran con "+ cobros" por defecto.

## 6. El panel de la cadena

- **Resumen:** tarjetas con el total de la cadena (socios activos, cobrado en el mes, pendiente, vencidos) y la
  variación contra el mes anterior.
- **Comparar gimnasios:** una tabla con una fila por gimnasio y las mismas columnas, ordenable ("¿cuál cobra más?",
  "¿cuál tiene más vencidos?"). Si un gimnasio comparte solo socios, sus columnas de plata dicen "No compartido".
- **Período:** este mes, mes anterior o un rango.
- **Descargar CSV** del comparativo (sin datos personales).
- Al tocar un gimnasio, si sos de su equipo, te lleva a su panel; si no, solo ves su fila.

Las sumas de plata las hace Postgres, reusando el cálculo que ya usa el informe al dueño (`private.gym_report`),
gimnasio por gimnasio.

## 7. Transferir un socio a otro gimnasio de la cadena

1. Desde la ficha del socio, "Pasar a otro gimnasio de la cadena" (lo puede hacer un dueño de la cadena que también
   sea dueño o recepción del gimnasio de origen).
2. Se elige el gimnasio de destino y desde cuándo.
3. En el destino se crea el socio con su nombre, teléfono, email y su cuenta de la App si tiene. En el origen queda
   **archivado** (no se borra: su historial y sus pagos quedan donde se hicieron).
4. **Lo que no viaja:** deudas y saldo a favor (son plata de cada gimnasio, que es otro negocio), el plan y su precio
   (en el destino se le asigna un plan de ese gimnasio), y el apto físico (es dato de salud).
5. El socio con la App recibe un aviso y ve el carnet del gimnasio nuevo.

Permisos sobre datos personales: pasar teléfono y email entre dos negocios distintos necesita que el socio esté de
acuerdo. Propuesta: si el socio tiene la App, **acepta la transferencia** desde un aviso; si no tiene, el staff marca
"El socio lo pidió" y queda auditado.

## 8. Planes y cobro de GymBrOS

- Cada gimnasio paga **su propio plan**, como hoy. GymBrOS no cobra la cadena aparte.
- Propuesta: **crear una cadena requiere Max** en al menos un gimnasio (el del titular). Los demás gimnasios pueden
  estar en **Estándar, Plus o Max**. **Free no puede entrar** en una cadena.
- Nueva función en la matriz de Planes: `chain` (Max). Se puede prender o apagar por plan desde la Admin, como
  las demás.
- Si el gimnasio del titular baja de Max, la cadena queda **en solo lectura** (se ve, no se suman gimnasios ni se
  transfieren socios) hasta que vuelva. Nadie pierde datos.

## 9. La Admin de GymBrOS

- En la ficha de cada gimnasio: "Cadena: Iron Fit (4 gimnasios)" con link a la cadena.
- Nueva lista **Cadenas**: nombre, titular, gimnasios, plan de cada uno y socios activos.
- **Sin plata de los gimnasios** (regla §2.7): la Admin ve planes y socios, nunca los cobros de la cadena.
- Para que el dueño de GymBrOS lo pruebe: en staging, una cadena de prueba con 3 gimnasios armada por el script de
  datos demo. El panel con los cobros se prueba entrando a la App con la cuenta demo del dueño de la cadena
  (la Admin no puede mostrar esa plata).

## 10. Cómo lo construiría (por partes, cada una se puede probar sola)

1. **Base:** tablas `chains`, `chain_gyms` (gimnasio, nivel que comparte), `chain_staff` (rol y gimnasios a los
   que accede), invitaciones; RPC con su auditoría y tests de acceso cruzado ("un dueño de la cadena A no ve nada de
   la cadena B", "un supervisor no ve plata", "un gimnasio que comparte solo socios no muestra plata").
2. **Crear la cadena y sumar gimnasios** (propios e invitados), salir de la cadena.
3. **Panel consolidado** (resumen + comparar + CSV).
4. **Dueños, supervisores y acceso por sede.**
5. **Transferencia de socios.**
6. **Admin:** lista de cadenas y dato en la ficha; datos demo en staging.

Primero todo en local, después staging, y a producción cuando lo apruebes.

## 11. Decisiones que necesito del dueño (con mi recomendación)

| #   | Pregunta                                                                                      | Recomiendo                                                        |
| --- | --------------------------------------------------------------------------------------------- | ----------------------------------------------------------------- |
| D1  | ¿Qué plan hace falta para crear una cadena?                                                   | Max en el gimnasio del titular; los demás, cualquier plan pago    |
| D2  | ¿El franquiciado elige si comparte la plata?                                                  | Sí, dos niveles (§5)                                              |
| D3  | ¿Supervisor sin plata?                                                                        | Sí                                                                |
| D4  | Transferencia: ¿el socio tiene que aceptar?                                                   | Sí si tiene la App; si no, "El socio lo pidió" auditado           |
| D5  | ¿La deuda viaja con el socio?                                                                 | No, queda en el gimnasio de origen                                |
| D6  | ¿Un socio de la cadena puede entrenar en cualquier gimnasio con un solo pago ("pase cadena")? | No en esta etapa: es otro tema (repartir la plata entre negocios) |
| D7  | ¿Una sola factura de GymBrOS para toda la cadena?                                             | No en esta etapa: cada uno paga lo suyo, como pediste             |
