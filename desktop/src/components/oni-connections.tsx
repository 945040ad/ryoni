import { ArrowsClockwiseIcon, ArrowUpRightIcon, CaretRightIcon, GlobeHemisphereWestIcon, PlugsConnectedIcon } from "@phosphor-icons/react";
import { useState } from "react";
import type { OniAction, OniBrowser } from "../../electron/oni-helper.mjs";
import { Button } from "../ui/button";
import { SettingsGroup } from "../ui/settings-group";

function instruction(row: OniBrowser) {
  if (row.reason) return row.reason;
  if (!row.registered) return "Connect this browser to the desktop.";
  if (row.state === "ready") return "Ready. Oni received a selection from this browser.";
  if (row.state === "helper-off") return "Helper off. Turn on Oni Helper and Show on browser selections to use it here.";
  if (row.state === "awaiting-selection") return "Connected. Select text on a web page to check that Oni receives it.";
  if (row.state === "palette-only" || (row.gecko && row.installed && !row.pending))
    return `Palette only. Open the Ryoku menu in ${row.name} and turn on Help with selections.`;
  if (row.pending) return `Restart ${row.name} to load Ryoku. ${row.gecko ? "Allow selections in the Ryoku menu." : "Approve the extension if prompted."}`;
  if (row.installed) return `Open or restart ${row.name} to reconnect.`;
  if (row.signed && row.gecko)
    return "Open the signed extension to approve installation. Sends: your selected text · site name.";
  return row.gecko ? "Choose Load Temporary Add-on, then select this manifest." : "Enable Developer mode, then choose Load unpacked.";
}

export function OniConnections({ browsers, pending, run }: {
  browsers: OniBrowser[]; pending: boolean; run: (action: OniAction, id?: string) => void;
}) {
  const [confirm, setConfirm] = useState("");
  const primary = browsers.filter(row => row.default || row.connected || row.pending || row.registered && row.installed);
  const others = browsers.filter(row => !primary.includes(row));
  function render(row: OniBrowser) {
    const manual = row.registered && !row.connected && !row.installed;
    const blocked = !!row.reason;
    return <div key={row.id} className="field settings-row oni-browser" data-live={row.state === "ready" || undefined}>
      {row.state === "ready" ? <PlugsConnectedIcon weight="duotone" size={21} /> : <GlobeHemisphereWestIcon size={21} />}
      <div className="oni-browser-label">
        <strong>{row.name}</strong>{row.default && <span>Default</span>}
        <small>{confirm === row.id ? (row.gecko ? "Firefox, Zen and LibreWolf share this connection. " : "") +
          "Oni will stop receiving selections through this browser connection." : instruction(row)}</small>
        {manual && row.unpacked && <code>{row.unpacked}</code>}
      </div>
      <div className="oni-browser-actions">
        {!blocked && (confirm === row.id ? <>
          <Button variant="ghost-muted" size="xs" disabled={pending} onClick={() => setConfirm("")}>Cancel</Button>
          <Button variant="outline" size="xs" disabled={pending} onClick={() => { setConfirm(""); run("browser-remove", row.id); }}>Disconnect</Button>
        </> : <>
          {row.registered && <Button size="xs" variant="ghost-muted" aria-label={`Disconnect ${row.name}`}
            disabled={pending} onClick={() => setConfirm(row.id)}>Disconnect</Button>}
          {(!row.registered || manual) && <Button size="xs" variant="outline" disabled={pending}
            aria-label={`${manual ? "Open" : "Connect"} ${row.name}`} onClick={() => run(manual ? "browser-open" : "browser-install", row.id)}>
            {manual ? <>Open <ArrowUpRightIcon /></> : "Connect"}</Button>}
        </>)}
      </div>
    </div>;
  }
  return <section className="settings-subsection" aria-labelledby="oni-extension">
    <div className="settings-section-heading oni-heading">
      <div><h2 id="oni-extension">Ryoku browser extension</h2>
        <p>One toolbar menu for the desktop palette and Oni Helper. The default browser connects automatically where supported.</p>
      </div>
      <Button size="icon-sm" variant="ghost-muted" aria-label="Refresh browser connections" title="Refresh browser connections"
        disabled={pending} onClick={() => run("integrations")}><ArrowsClockwiseIcon /></Button>
    </div>
    {!!primary.length && <SettingsGroup>{primary.map(render)}</SettingsGroup>}
    {!!others.length && <details className="oni-more-browsers" open={!primary.length || undefined}>
      <summary><CaretRightIcon size={13} />{primary.length ? "Other browsers" : "Connect a browser"}</summary>
      <SettingsGroup>{others.map(render)}</SettingsGroup>
    </details>}
    {!browsers.length && <p className="oni-setup-note">No supported browsers found on this computer.</p>}
  </section>;
}
