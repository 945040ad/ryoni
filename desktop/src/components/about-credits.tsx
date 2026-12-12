import { ArrowLeftIcon, ArrowUpRightIcon, CaretDownIcon, GithubLogoIcon, HeartIcon } from "@phosphor-icons/react";
import { useCallback, useRef, useState, type MouseEvent } from "react";
import credits from "../../licenses/README.md?raw";
import avatar from "../assets/neur0map.png";
import { Button } from "../ui/button";
import { SettingsGroup } from "../ui/settings-group";
import { DocumentMarkdown } from "./document-markdown";
import "./about-credits.css";

const [projects, notices = credits] = credits.split(/\r?\n---\r?\n/);
const licenses = import.meta.glob<string>(["./desktop/licenses/*.txt", "./LICENSE"], {
  base: "../../../", query: "?raw", import: "default",
});

export function AboutCredits() {
  const [expanded, setExpanded] = useState(false);
  const [file, setFile] = useState<string>();
  const [error, setError] = useState("");
  const section = useRef<HTMLElement>(null);
  const previous = useRef<HTMLAnchorElement | null>(null);

  async function visit(event: MouseEvent<HTMLAnchorElement>) {
    event.preventDefault();
    const url = event.currentTarget.href;
    setError("");
    if (!await window.ryoni?.openGitHubPage(url)) setError("Couldn’t open " + url);
  }

  function toggle() {
    setExpanded(!expanded);
    setError("");
    if (!expanded) requestAnimationFrame(() => section.current?.scrollIntoView({ block: "start" }));
  }

  const readLicense = useCallback(async (path: string) => {
    previous.current = document.activeElement instanceof HTMLAnchorElement ? document.activeElement : null;
    const text = await licenses["./" + path]?.().catch(() => undefined);
    if (!text) return setError("Couldn’t load this license.");
    setError("");
    setFile(text);
    requestAnimationFrame(() => section.current?.scrollIntoView({ block: "start" }));
  }, []);

  function back() {
    setFile(undefined);
    requestAnimationFrame(() => {
      previous.current?.focus();
      previous.current?.scrollIntoView({ block: "center" });
    });
  }

  return <section className="ry-credits" aria-labelledby="credits-title" ref={section}>
    <div className="settings-section-heading">
      <h2 id="credits-title">Credits</h2>
      {file ? <Button variant="ghost-muted" size="sm" autoFocus onClick={back}><ArrowLeftIcon /> Back to sources</Button> :
        <Button size="sm" variant="ghost-muted" aria-expanded={expanded} aria-controls="about-sources" onClick={toggle}>
          Sources and licenses <CaretDownIcon />
        </Button>}
    </div>
    {!expanded && <SettingsGroup>
      <div className="ry-maker">
        <a className="ry-profile" href="https://github.com/neur0map" onClick={visit}>
          <img src={avatar} width="40" height="40" alt="" />
          <span>Made by <strong>neur0map</strong>
            <small><GithubLogoIcon weight="fill" />GitHub profile <ArrowUpRightIcon /></small>
          </span>
        </a>
        <Button variant="outline" size="sm" className="ry-sponsor" render={<a href="https://github.com/sponsors/neur0map" onClick={visit} />}>
          <HeartIcon weight="fill" /> Sponsor
        </Button>
      </div>
      <div className="ry-projects"><DocumentMarkdown body={projects} /></div>
    </SettingsGroup>}
    {error && <p role="alert">{error}</p>}
    <div id="about-sources" hidden={!expanded}>
      {expanded && <div hidden={!!file}><DocumentMarkdown body={notices} path="desktop/licenses/README.md" openFile={readLicense} /></div>}
      {file && <pre>{file}</pre>}
    </div>
  </section>;
}
