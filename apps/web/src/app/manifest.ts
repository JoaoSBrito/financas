import type { MetadataRoute } from "next";
import { paleta } from "@financas/ui/tokens";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "Lastro",
    short_name: "Lastro",
    description: "Cada centavo com base: faturas, parcelas, contas e caixinhas num só painel.",
    start_url: "/",
    display: "standalone",
    background_color: paleta.fundo,
    theme_color: paleta.fundo,
    lang: "pt-BR",
    // Ícone do guia da marca. O glifo cabe na área segura, então o mesmo arquivo serve de "maskable"
    // (o Android recorta em círculo ou em quadrado arredondado sem cortar as barras).
    icons: [
      { src: "/icons/lastro-192.png", sizes: "192x192", type: "image/png", purpose: "any" },
      { src: "/icons/lastro-512.png", sizes: "512x512", type: "image/png", purpose: "any" },
      { src: "/icons/lastro-512.png", sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
  };
}
