import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GymBrOS",
    short_name: "GymBrOS",
    description: "Tu gimnasio en el celular: cuotas, check-in y avisos.",
    start_url: "/inicio",
    scope: "/",
    display: "standalone",
    background_color: "#0b0f0c",
    theme_color: "#0b0f0c",
    lang: "es-AR",
    icons: [
      { src: "/icons/icon-192.png", sizes: "192x192", type: "image/png" },
      { src: "/icons/icon-512.png", sizes: "512x512", type: "image/png" },
      {
        src: "/icons/icon-maskable-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
