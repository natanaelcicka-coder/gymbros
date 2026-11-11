import type { Metadata } from 'next';

export const metadata: Metadata = { title: 'Política de privacidad' };

// Texto legal del dueño (versión 1.0, noviembre de 2026). Si cambia, cambia también TERMS_VERSION / PRIVACY_VERSION.
export default function PrivacyPage() {
  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-3 p-6 text-sm leading-relaxed">
      <h1 className="text-2xl font-semibold">Política de privacidad de GymBrOS.ar</h1>
      <p>
        <strong>Versión</strong> 1.0
      </p>
      <p>
        <strong>Vigencia</strong> Noviembre de 2026
      </p>
      <p>
        <strong>Responsable de los tratamientos propios de GymBrOS</strong> Josias Natanael Cicka
      </p>
      <p>
        <strong>CUIT</strong> 20-37095667-8
      </p>
      <p>
        <strong>Domicilio</strong> Juárez Beaucheff 2448, Las Tunas, Pacheco, Partido de Tigre, Provincia de Buenos
        Aires, República Argentina
      </p>
      <p>
        <strong>Contacto de privacidad</strong>{' '}
        <a className="underline underline-offset-2" href="mailto:info@gymbros.ar">
          info@gymbros.ar
        </a>
      </p>
      <h2 className="mt-4 text-lg font-semibold">1. A quién aplica y quién decide sobre los datos</h2>
      <p>
        Esta Política alcanza a quienes visitan gymbros.ar, crean una cuenta, usan la aplicación, figuran en registros
        de un gimnasio que utiliza GymBrOS o se comunican con nosotros. GymBrOS determina los fines de sus tratamientos
        propios, como la administración de cuentas, seguridad, soporte y facturación de su suscripción. Cada gimnasio
        determina los fines de su padrón, membresías, cuotas, cobros y asistencias. En esos casos, GymBrOS presta el
        tratamiento por cuenta del gimnasio y bajo sus instrucciones según el acuerdo aplicable.
      </p>
      <p>
        Si el gimnasio registra datos de una persona sin que esta cree una cuenta, debe darle la información que
        corresponda desde su propio canal. El contacto de privacidad de GymBrOS puede recibir solicitudes y coordinarlas
        con el gimnasio responsable.
      </p>
      <h2 className="mt-4 text-lg font-semibold">2. Qué datos tratamos y para qué</h2>
      <div className="overflow-x-auto">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr>
              <th scope="col" className="border-b border-border p-2 align-top font-semibold">
                Categoría y fuente
              </th>
              <th scope="col" className="border-b border-border p-2 align-top font-semibold">
                Finalidad
              </th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td className="border-b border-border p-2 align-top">
                Nombre, email, teléfono, datos de autenticación y declaración de edad aportados por el usuario o, si
                elige ese acceso, datos básicos recibidos del proveedor de inicio de sesión.
              </td>
              <td className="border-b border-border p-2 align-top">
                Crear y proteger la cuenta, recuperar el acceso, identificar a la persona y facilitar el vínculo con su
                gimnasio.
              </td>
            </tr>
            <tr>
              <td className="border-b border-border p-2 align-top">
                Número de socio, contacto, plan, membresías, vencimientos y pagos registrados por el gimnasio, por carga
                individual o importación.
              </td>
              <td className="border-b border-border p-2 align-top">
                Administrar el padrón, mostrar el estado de cuotas y mantener los registros que el gimnasio necesita
                para operar.
              </td>
            </tr>
            <tr>
              <td className="border-b border-border p-2 align-top">Sucursal, fecha, hora y resultado del check-in.</td>
              <td className="border-b border-border p-2 align-top">
                Registrar el ingreso o su intento, ayudar a recepción y preparar reportes de asistencia.
              </td>
            </tr>
            <tr>
              <td className="border-b border-border p-2 align-top">Foto de perfil opcional cargada por el usuario.</td>
              <td className="border-b border-border p-2 align-top">
                Identificación visual ante el personal autorizado. Se aloja en un espacio privado y puede retirarse del
                perfil.
              </td>
            </tr>
            <tr>
              <td className="border-b border-border p-2 align-top">
                Datos comerciales y de facturación del titular del gimnasio.
              </td>
              <td className="border-b border-border p-2 align-top">
                Administrar el plan de GymBrOS, sus cargos y sus comprobantes.
              </td>
            </tr>
            <tr>
              <td className="border-b border-border p-2 align-top">
                Preferencias, registros de entrega de avisos, datos técnicos de sesión y eventos de seguridad.
              </td>
              <td className="border-b border-border p-2 align-top">
                Enviar comunicaciones operativas, administrar sesiones, diagnosticar errores y proteger la plataforma.
              </td>
            </tr>
            <tr>
              <td className="border-b border-border p-2 align-top">
                Datos de contacto y contenido que el usuario envía al pedir información o soporte.
              </td>
              <td className="border-b border-border p-2 align-top">
                Responder la consulta, gestionar el caso y documentar su resolución.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p>
        GymBrOS no procesa pagos con tarjeta ni guarda datos bancarios de los socios. Solo conserva el registro del pago
        que carga el gimnasio: monto, medio y fecha.
      </p>
      <p>
        Nombre y teléfono son requeridos para completar el perfil personal. El email o el proveedor habilitado permite
        autenticar la cuenta. Si falta un dato necesario, puede quedar pendiente el alta o la función correspondiente.
        La foto y los canales de notificación que se ofrezcan como opcionales se administran por separado.
      </p>
      <p>
        El tratamiento se realizará conforme al fundamento aplicable para cada finalidad, como la prestación solicitada,
        el cumplimiento de obligaciones legales o el consentimiento cuando resulte exigible. Si el alumno elige
        compartir su teléfono al solicitar ingreso, se utiliza esa elección para ese vínculo. Las autorizaciones
        opcionales se recaban de forma específica cuando corresponda. El gimnasio es responsable de informar y
        justificar los usos que determine para sus propios registros.
      </p>
      <h2 className="mt-4 text-lg font-semibold">3. Menores y datos de salud</h2>
      <p>
        La cuenta personal de GymBrOS está dirigida a personas de dieciocho años o más. La carga de fichas de menores
        queda sujeta al alcance expresamente habilitado para el gimnasio, a la normativa aplicable y, cuando
        corresponda, a la intervención de quienes ejerzan la responsabilidad parental o representación legal. El
        gimnasio debe poder acreditar el fundamento de esa carga y ofrecer información adecuada a las personas
        involucradas.
      </p>
      <p>
        Si se habilita un módulo de aptos físicos para un gimnasio, este deberá contar con la habilitación jurídica
        aplicable, informar el propósito y limitar el tratamiento a los datos estrictamente necesarios. Las reglas del
        módulo definirán si se registra el estado o vigencia del apto y cuándo corresponde adjuntar un archivo. El
        acceso se limitará a los roles autorizados y se aplicarán las medidas de protección que correspondan al carácter
        sensible de los datos. Los aptos y demás datos de salud quedan fuera de los canales generales de soporte y
        mensajería.
      </p>
      <h2 className="mt-4 text-lg font-semibold">4. Destinatarios y permisos</h2>
      <p>
        Pueden acceder a los datos, en el alcance de su función, el propio titular, el gimnasio con el que exista el
        vínculo correspondiente, su personal autorizado y los proveedores necesarios para operar el servicio. Los
        proveedores pueden prestar servicios de alojamiento, autenticación, almacenamiento, correo, notificaciones o
        seguridad. GymBrOS limitará los datos que recibe cada uno y documentará las condiciones de tratamiento.
      </p>
      <p>
        El personal de soporte de GymBrOS accede a la información en los supuestos previstos en los Términos y el Anexo
        A. Las comunicaciones a autoridades se atenderán cuando exista una obligación legal o un requerimiento válido.
        GymBrOS no vende los datos personales. El personal de otros gimnasios recibe únicamente los datos que
        correspondan a su propio vínculo y a los permisos aplicables.
      </p>
      <h2 className="mt-4 text-lg font-semibold">5. Proveedores y transferencias internacionales</h2>
      <p>
        La prestación puede involucrar almacenamiento o acceso desde otros países. GymBrOS documentará para cada
        proveedor el servicio contratado, el país o región pertinente, el tipo de dato y el mecanismo que ampare la
        transferencia conforme al art. 12 de la Ley 25.326 y a la normativa aplicable. Podés consultar qué proveedores
        intervienen en el tratamiento y en qué países se procesa la información escribiendo a{' '}
        <a className="underline underline-offset-2" href="mailto:info@gymbros.ar">
          info@gymbros.ar
        </a>
        .
      </p>
      <h2 className="mt-4 text-lg font-semibold">6. Conservación y seguridad</h2>
      <p>
        Los datos se conservan durante el tiempo necesario para la finalidad informada, la atención de derechos, la
        prestación y las obligaciones legales que correspondan. Los registros del gimnasio se gestionan conforme a sus
        instrucciones y al acuerdo aplicable. Podés consultar los criterios y plazos de conservación aplicables a tus
        datos en{' '}
        <a className="underline underline-offset-2" href="mailto:info@gymbros.ar">
          info@gymbros.ar
        </a>
        . El gimnasio puede solicitar por ese medio información sobre la disponibilidad de sus exportaciones al
        finalizar el servicio.
      </p>
      <p>
        GymBrOS aplica controles de acceso por roles, separación de registros entre gimnasios, verificación en dos pasos
        para el personal, registros de auditoría y cifrado según el tipo de dato. Las copias de respaldo tienen acceso
        restringido y siguen el ciclo de conservación del sistema. Si se restaura una copia, se aplican las supresiones
        que correspondan. El cierre de una cuenta se gestiona de acuerdo con los datos que corresponda borrar,
        desvincular o conservar por una causa legal.
      </p>
      <h2 className="mt-4 text-lg font-semibold">7. Cookies, sesiones y comunicaciones</h2>
      <p>
        La plataforma utiliza cookies y tecnologías necesarias para mantener la sesión y proteger el acceso. Si se
        incorporan tecnologías de medición, marketing o personalización, GymBrOS informará sus fines y ofrecerá los
        controles y opciones de autorización que correspondan. Las preferencias de avisos podrán ajustarse en la cuenta
        o mediante el canal de contacto. Los mensajes de seguridad y las comunicaciones necesarias para prestar el
        servicio se gestionan por separado. Si recibís una comunicación comercial, podés pedir en cualquier momento que
        tus datos dejen de utilizarse con ese fin.
      </p>
      <h2 className="mt-4 text-lg font-semibold">8. Derechos de los titulares y contacto</h2>
      <p>
        El titular puede solicitar acceso, rectificación, actualización y, cuando corresponda, supresión o
        confidencialidad de sus datos. Puede indicar qué derecho desea ejercer, cómo contactarlo y, si lo conoce, el
        gimnasio vinculado. GymBrOS podrá verificar la identidad por un medio proporcional. Si el pedido corresponde a
        datos bajo responsabilidad del gimnasio, lo coordinará con este para su atención y le informará al titular. Las
        solicitudes se reciben en{' '}
        <a className="underline underline-offset-2" href="mailto:info@gymbros.ar">
          info@gymbros.ar
        </a>
        .
      </p>
      <p>
        El acceso se atiende dentro de los <strong>diez días corridos</strong> desde la intimación fehaciente prevista
        en el art. 14 de la Ley 25.326. La rectificación, actualización o supresión se tramita en el plazo máximo de{' '}
        <strong>cinco días hábiles</strong> según el art. 16. El derecho de acceso puede ejercerse gratuitamente a
        intervalos no inferiores a seis meses, salvo que exista un interés legítimo que justifique un pedido anterior.
        La supresión se evalúa considerando las obligaciones legales de conservar datos y los derechos o intereses
        legítimos de terceros.
      </p>
      <p>
        La <strong>Agencia de Acceso a la Información Pública</strong> es la autoridad de aplicación de la Ley 25.326.
        Recibe denuncias y reclamos por incumplimientos de la normativa de protección de datos personales.{' '}
        <a className="underline underline-offset-2" href="https://www.argentina.gob.ar/aaip/datospersonales/derechos">
          Derechos y canales de la AAIP
        </a>
      </p>
      <h2 className="mt-4 text-lg font-semibold">9. Actualización de la política</h2>
      <p>
        GymBrOS publicará la versión vigente e informará los cambios relevantes. Si un cambio requiere una autorización
        nueva o información adicional antes de empezar un tratamiento, GymBrOS habilitará ese paso antes de aplicar el
        cambio a los datos afectados.
      </p>
    </main>
  );
}
