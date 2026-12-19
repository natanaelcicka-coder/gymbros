// Reglas de privacidad de Sentry compartidas por la app y la Admin (02 §5.5, AGENTS.md §2.6).
// En la v11 de @sentry/nextjs `sendDefaultPii` ya no existe y, sin `dataCollection`, se manda de más
// (cookies, headers, cuerpos, variables locales): por eso se apaga todo explícitamente.

type Crumb = { category?: string; message?: string; data?: Record<string, unknown> };
type ScrubbableEvent = {
  request?: { url?: string; data?: unknown; cookies?: unknown; headers?: unknown; query_string?: unknown };
  user?: { id?: string | number } & Record<string, unknown>;
  breadcrumbs?: Crumb[];
  contexts?: Record<string, Record<string, unknown> | undefined>;
};

// Lo que va después del "?" puede traer texto que escribió alguien, y el token de un link de invitación o
// de ingreso sirve para usarlo: quien vea Sentry no puede abrirlo.
const withoutQuery = (value: unknown) =>
  typeof value === 'string'
    ? value.split(/[?#]/)[0]!.replace(/\/(i|c|j|equipo\/aceptar|cadena\/aceptar)\/[^/]+/, '/$1/:token')
    : value;

export function scrubSentryEvent<E extends ScrubbableEvent>(event: E): E {
  if (event.request) {
    const { url } = event.request;
    event.request = { url: withoutQuery(url) as string | undefined };
  }
  // onRequestError del servidor guarda acá la ruta completa, con el token de /i/<código> incluido.
  const nextjs = event.contexts?.nextjs;
  if (nextjs?.request_path !== undefined) nextjs.request_path = withoutQuery(nextjs.request_path);
  // Solo el UUID de la persona: nada de email, IP ni nombre.
  if (event.user) event.user = event.user.id === undefined ? {} : { id: event.user.id };
  if (event.breadcrumbs) event.breadcrumbs = event.breadcrumbs.map(scrubBreadcrumb).filter((b) => b !== null);
  return event;
}

export function scrubBreadcrumb<B extends Crumb>(crumb: B): B | null {
  // Un console.log puede imprimir cualquier objeto.
  if (crumb.category === 'console') return null;
  // Un clic trae los atributos del elemento (alt="Foto de Juan Pérez"): se corta desde el primero.
  if (crumb.category?.startsWith('ui.') && crumb.message) crumb.message = crumb.message.replace(/\[[a-z-]+=".*$/s, '');
  if (crumb.data) {
    crumb.data = Object.fromEntries(
      Object.entries(crumb.data).map(([key, value]) =>
        ['url', 'to', 'from'].includes(key) ? [key, withoutQuery(value)] : [key, value],
      ),
    );
  }
  return crumb;
}

export const sentryPrivacy = {
  dataCollection: {
    userInfo: false,
    cookies: false,
    httpHeaders: false,
    httpBodies: [],
    urlQueryParams: false,
    databaseQueryData: false,
    queues: false,
    stackFrameVariables: false,
    graphQL: { document: false, variables: false },
    genAI: { inputs: false, outputs: false },
    mcp: { inputs: false, outputs: false },
  },
  beforeSend: scrubSentryEvent,
  beforeBreadcrumb: scrubBreadcrumb,
  // Solo errores: sin logs ni trazas, que arrastran textos y URLs.
  beforeSendLog: () => null,
};
