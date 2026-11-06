// Service worker de GymBrOS v1: SOLO notificaciones push.
// No cachea páginas ni respuestas (pueden tener datos personales).
// El modo offline llega en la v1.1 (entrenamientos) con una estrategia propia.

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) =>
  event.waitUntil(self.clients.claim()),
);

self.addEventListener("push", (event) => {
  let data = { title: "GymBrOS", body: "Tenés un aviso nuevo", url: "/avisos" };
  try {
    if (event.data) data = { ...data, ...event.data.json() };
  } catch {
    // payload inválido: se muestra el aviso genérico
  }
  event.waitUntil(
    self.registration.showNotification(data.title, {
      body: data.body,
      icon: "/icons/icon-192.png",
      badge: "/icons/badge-72.png",
      data: { url: data.url },
    }),
  );
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const path = (event.notification.data && event.notification.data.url) || "/";
  // Solo rutas internas
  const target = new URL(
    path.startsWith("/") && !path.startsWith("//") ? path : "/",
    self.location.origin,
  ).href;
  event.waitUntil(
    self.clients
      .matchAll({ type: "window", includeUncontrolled: true })
      .then((list) => {
        for (const client of list) {
          if (client.url === target && "focus" in client) return client.focus();
        }
        return self.clients.openWindow(target);
      }),
  );
});
