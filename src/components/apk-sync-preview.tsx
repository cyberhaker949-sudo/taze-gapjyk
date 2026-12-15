import { useState } from "react";
import { Cloud, Wifi, Smartphone, RefreshCw, FolderSync, Send, Download, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

const field = "mt-1 w-full rounded-lg border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-ring";

export function ApkSyncPreview() {
  const [role, setRole] = useState<"server" | "client">("server");
  const [cloud, setCloud] = useState(false);
  const [wifi, setWifi] = useState(true);
  const [hotspot, setHotspot] = useState(false);
  const [running, setRunning] = useState(false);
  const [code, setCode] = useState("123456");
  const [hidden, setHidden] = useState(false);
  const [address, setAddress] = useState("");
  const [pairCode, setPairCode] = useState("");
  const [message, setMessage] = useState("");

  const modes = [
    { label: "Bulut (internet)", Icon: Cloud, checked: cloud, change: setCloud },
    { label: "Router Wi-Fi", Icon: Wifi, checked: wifi, change: setWifi },
    { label: "Hotspot", Icon: Smartphone, checked: hotspot, change: (on: boolean) => { setHotspot(on); if (on && role === "server") setRunning(true); } },
  ];

  return (
    <section aria-label="Iki telefonyň birikmesi" className="space-y-4 border-y py-4">
      <div>
        <h2 className="flex items-center gap-2 font-bold"><RefreshCw className="h-5 w-5 text-primary" /> Iki telefonyň birikmesi</h2>
        <p className="mt-1 text-xs text-muted-foreground">Diňe synag görnüşi — bu sahypa telefonlara birikmeýär we maglumat ibermeýär.</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button variant={role === "server" ? "default" : "outline"} aria-pressed={role === "server"} onClick={() => { setRole("server"); setMessage(""); }}>A — Serwer</Button>
        <Button variant={role === "client" ? "default" : "outline"} aria-pressed={role === "client"} onClick={() => { setRole("client"); setMessage(""); }}>B — Birikýän</Button>
      </div>
      <div>
        <h3 className="text-sm font-bold">Sinhron usullary</h3>
        <div className="mt-2 divide-y">
          {modes.map(({ label, Icon, checked, change }) => (
            <label key={label} className="flex cursor-pointer items-center justify-between gap-3 py-3 text-sm font-semibold">
              <span className="flex items-center gap-2"><Icon className="h-4 w-4 text-primary" />{label}</span>
              <input type="checkbox" role="switch" aria-label={label} checked={checked} onChange={(e) => change(e.target.checked)} className="h-5 w-5 accent-primary" />
            </label>
          ))}
        </div>
        {cloud && <p className="mb-3 text-xs text-muted-foreground">APK-da iki telefon hem şol bir maşgala degişli bulut hasabyna girmeli.</p>}
        {hotspot && <p className="mb-3 text-xs text-muted-foreground">A telefonda hotspot açylýar, B telefon şol hotspota birikýär.</p>}
        <Button className="w-full" onClick={() => setMessage("Synag: sinhronlaşma düwmesi basyldy. Hakyky maglumat alyş-çalşy APK-da ýerine ýetirilýär.")}><RefreshCw /> Häzir sinhronla</Button>
      </div>
      {role === "server" ? <div className="space-y-3">
        <h3 className="text-sm font-bold">Ýerli serwer</h3>
        <label className="flex items-center justify-between text-sm">
          <span>{running ? "Synag serweri: açyk" : "Synag serweri: ýapyk"}</span>
          <input type="checkbox" role="switch" aria-label="Ýerli serwer" checked={running} onChange={(e) => setRunning(e.target.checked)} className="h-5 w-5 accent-primary" />
        </label>
        <p className="text-sm text-muted-foreground">Nusga salgy: 192.168.43.1:8765</p>
        <p className="text-sm font-bold">Jübütleme kody: {hidden ? "gizlenen" : code}</p>
        <div className="flex gap-2">
          <Button variant="outline" onClick={() => { setCode(String(Math.floor(100000 + Math.random() * 900000))); setHidden(false); }}>Täze kod</Button>
          <Button variant="ghost" onClick={() => setHidden(!hidden)}>{hidden ? "Kody görkez" : "Kody gizle"}</Button>
        </div>
      </div> : <div className="space-y-3">
        <h3 className="text-sm font-bold">Serwere birikmek</h3>
        <label className="block text-xs font-semibold text-muted-foreground">Serwer salgysy
          <input className={field} placeholder="A telefonyň salgysy" value={address} onChange={(e) => setAddress(e.target.value)} />
        </label>
        <label className="block text-xs font-semibold text-muted-foreground">Jübütleme kody
          <input className={field} inputMode="numeric" maxLength={6} placeholder="6 sanly kod" value={pairCode} onChange={(e) => setPairCode(e.target.value.replace(/\D/g, ""))} />
        </label>
        <Button className="h-auto w-full whitespace-normal" onClick={() => setMessage("Synag: birikme sazlamalary girizildi. Bu brauzer A telefonyň serwerine birikmeýär.")}><RefreshCw /> Ýatda sakla we sinhronla</Button>
      </div>}
      <div className="space-y-2 border-t pt-4">
        <h3 className="flex items-center gap-2 text-sm font-bold"><FolderSync className="h-4 w-4 text-primary" /> Faýl arkaly sinhron</h3>
        {[
          { label: "Eksport: faýly iber", Icon: Send },
          { label: "Eksport: telefona sakla", Icon: Download },
          { label: "Import: faýly birleşdir", Icon: Upload },
        ].map(({ label, Icon }) => <Button key={label} variant="outline" className="h-auto w-full whitespace-normal" onClick={() => setMessage(`Synag: «${label}». Hakyky faýly APK-nyň Sazlama bölüminde saýlap bolýar.`)}><Icon />{label}</Button>)}
      </div>
      {message && <p role="status" className="text-sm font-semibold text-primary">{message}</p>}
    </section>
  );
}