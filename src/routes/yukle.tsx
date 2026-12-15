import { createFileRoute } from "@tanstack/react-router";
import apk from "@/assets/Gapjyk.apk.asset.json";

export const Route = createFileRoute("/yukle")({
  head: () => ({
    meta: [
      { title: "Gapjyk — Android programmany ýükle" },
      { name: "description", content: "Gapjyk maşgala maliýe programmasynyň Android APK faýlyny ýükläň." },
      { property: "og:title", content: "Gapjyk — Android programmany ýükle" },
      { property: "og:description", content: "Gapjyk maşgala maliýe programmasynyň Android APK faýly." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Download,
});

function Download() {
  return (
    <main className="min-h-screen bg-background text-foreground flex items-center justify-center p-6">
      <div className="w-full max-w-sm rounded-3xl bg-card p-6 shadow-[var(--shadow-card)] space-y-5">
        <h1 className="text-2xl font-bold">Gapjyk — Android 1.3</h1>
        <p className="text-muted-foreground text-sm">
          Kategoriýalary pozmak, bulut, Wi-Fi, hotspot we faýl arkaly sinhronlaşma. Sazlama → Kategoriýalar bölüminden gerekmeýän kategoriýany aýryň; köne amallar saklanýar.
        </p>
        <p className="text-muted-foreground text-sm">
          1.2 ýa-da täze wersiýanyň üstünden gurnaň; maglumatlar saklanýar. Täze 1.3 wersiýany iki telefona hem gurnaň.
        </p>
        <p className="text-muted-foreground text-sm">
          Telefonyňyzdaky köne wersiýa «gabat gelenok» diýse, diňe şu bir gezek: köne programmada «Eksport: telefona sakla» arkaly nusga alyň, könesini aýryň, täzesini gurnaň we «Import: faýly birleşdir» arkaly maglumatlary gaýtaryň.
        </p>
        <a
          href={apk.url}
          download="Gapjyk.apk"
          className="block w-full rounded-2xl bg-primary py-4 text-center text-lg font-semibold text-primary-foreground"
        >
          Gapjyk.apk ýükle
        </a>
        <ol className="list-decimal pl-5 text-sm space-y-1 text-muted-foreground">
          <li>Ýüklenenden soň faýla basyň.</li>
          <li>"Näbelli çeşme" diýse — rugsat beriň.</li>
          <li>"Gurnamak" basyň.</li>
          <li>Iki telefona hem şeýle gurnaň.</li>
        </ol>
      </div>
    </main>
  );
}
