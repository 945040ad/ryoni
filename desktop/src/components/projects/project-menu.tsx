import { Popover } from "@base-ui/react/popover";
import * as Dialog from "radix-ui/dialog";
import {
  CaretDownIcon, ArrowLeftIcon as ArrowLeft, ArrowRightIcon as ArrowRight, CheckIcon as Check, FolderIcon as Folder,
  FolderSimpleDashedIcon as FolderGit2, FolderMinusIcon as FolderMinus, FolderPlusIcon as FolderPlus,
  GithubLogoIcon as Github, LinkIcon as Link, ArrowsClockwiseIcon as RefreshCw,
  MagnifyingGlassIcon as Search, RectangleDashedIcon as SquareDashed,
} from "@phosphor-icons/react";
import { useEffect, useId, useRef, useState, type KeyboardEvent, type ReactNode, type RefObject } from "react";
import { Button } from "../../ui/button";
import "./projects.css";

export type ProjectScope = string | null | undefined;

export function projectName(path: string) {
  return path.split("/").filter(Boolean).at(-1) ?? path;
}

// Project identity adapted from T3 Code, MIT. See licenses/t3code-MIT.txt.
const projectColors = [
  "text-gray-600 dark:text-gray-400", "text-red-600 dark:text-red-400", "text-orange-600 dark:text-orange-400",
  "text-amber-600 dark:text-amber-400", "text-yellow-600 dark:text-yellow-400", "text-lime-600 dark:text-lime-400",
  "text-green-600 dark:text-green-400", "text-emerald-600 dark:text-emerald-400", "text-teal-600 dark:text-teal-400",
  "text-cyan-600 dark:text-cyan-400", "text-sky-600 dark:text-sky-400", "text-blue-600 dark:text-blue-400",
  "text-indigo-600 dark:text-indigo-400", "text-violet-600 dark:text-violet-400", "text-purple-600 dark:text-purple-400",
  "text-fuchsia-600 dark:text-fuchsia-400", "text-pink-600 dark:text-pink-400", "text-rose-600 dark:text-rose-400",
];
const monogramSegments = new Intl.Segmenter();

export function ProjectIcon({ path }: { path: string | null }) {
  if (path === null) return <SquareDashed size={15} aria-hidden="true" />;
  const title = projectName(path).normalize("NFKC").trim();
  const words = title.match(/[\p{L}\p{N}][\p{L}\p{N}\p{M}]*/gu) ?? [];
  const firstWord = Array.from(monogramSegments.segment(words[0] ?? ""), part => part.segment);
  const first = firstWord[0] ?? "P";
  const second = firstWord.slice(1).find(glyph => /\p{N}/u.test(glyph))
    ?? (words.length > 1 ? monogramSegments.segment(words.at(-1)!).containing(0)?.segment : firstWord.at(-1)) ?? "R";
  const compact = /^[\p{scx=Han}\p{scx=Hiragana}\p{scx=Katakana}\p{scx=Hangul}]/u.test(first);
  let color = 0;
  for (const glyph of title.toLowerCase()) color = (color * 31 + glyph.codePointAt(0)!) % projectColors.length;
  return <span aria-hidden="true" className={`omp-project-mark ${projectColors[color]}`}>{(first + (compact ? "" : second)).toUpperCase()}</span>;
}

type Choice = {
  id: string;
  label: string;
  icon: ReactNode;
  description?: string;
  terms?: string;
  current?: boolean;
  next?: boolean;
  select: () => void;
};

function ProjectChoices({ entries, input, source, back }: {
  entries: Choice[];
  input: RefObject<HTMLInputElement | null>;
  source?: boolean;
  back?: () => void;
}) {
  const [query, setQuery] = useState("");
  const [highlight, setHighlight] = useState<string>();
  const listId = useId();
  const words = query.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean);
  const matches = entries.filter(row => {
    const text = `${row.label} ${row.terms ?? ""} ${row.description ?? ""}`.toLocaleLowerCase();
    return words.every(word => text.includes(word));
  });
  const highlighted = matches.find(row => row.id === highlight) ?? matches.find(row => row.current) ?? matches[0];
  const optionId = (row: Choice) => `${listId}-${row.id}`;

  function keyDown(event: KeyboardEvent<HTMLInputElement>) {
    if (event.nativeEvent.isComposing || event.ctrlKey || event.metaKey || event.altKey) return;
    if (event.key === "Backspace" && back && !query) {
      event.preventDefault();
      back();
    }
    if (event.key === "Enter" && highlighted) {
      event.preventDefault();
      highlighted.select();
    }
    if ((event.key !== "ArrowDown" && event.key !== "ArrowUp") || !matches.length) return;
    event.preventDefault();
    const index = matches.indexOf(highlighted);
    const next = matches[(index + (event.key === "ArrowDown" ? 1 : -1) + matches.length) % matches.length];
    setHighlight(next.id);
    document.getElementById(optionId(next))?.scrollIntoView({ block: "nearest" });
  }

  return <>
    <div className="omp-project-search">
      {back
        ? <Button size="icon-xs" variant="ghost-muted" aria-label="Back to projects" onClick={back}><ArrowLeft /></Button>
        : <Search size={15} aria-hidden="true" />}
      <input ref={input} type="search" aria-label={source ? "Search project sources" : "Search projects"}
        role="combobox" aria-autocomplete="list" aria-expanded="true" aria-controls={listId}
        aria-activedescendant={highlighted ? optionId(highlighted) : undefined}
        value={query} placeholder={source ? "Search…" : "Search projects…"} onKeyDown={keyDown}
        onChange={event => { setQuery(event.target.value); setHighlight(undefined); }} />
    </div>
    <div className="omp-project-options" id={listId} role="listbox" aria-label={source ? "Sources" : "Project scope"}>
      {source && <div className="omp-project-option-heading" aria-hidden="true">Sources</div>}
      {matches.map(row => <button key={row.id} type="button" tabIndex={-1} id={optionId(row)} role="option"
        aria-selected={row.current ?? false} data-highlighted={row === highlighted || undefined}
        className="omp-project-option" onClick={row.select}
        onPointerMove={() => setHighlight(row.id)}>
        <span className="omp-project-option-icon">{row.icon}
          {row.current && <span className="omp-project-option-selected"><Check size={8} /></span>}
        </span>
        <span className="omp-project-option-copy"><span>{row.label}</span>{row.description && <small>{row.description}</small>}</span>
        {row.next && <ArrowRight className="omp-project-option-next" size={13} aria-hidden="true" />}
      </button>)}
      {!matches.length && <p className="omp-project-option-heading" role="status">{source ? "No matching sources." : "No matching projects."}</p>}
    </div>
  </>;
}

export function OmpProjectMenu({ projects, scope, choose, folder, clone, create, onMenuOpen, refresh, hide, draft = false, disabled }: {
  projects: string[];
  scope: ProjectScope;
  choose: (scope: ProjectScope) => void;
  folder: () => void;
  clone: (source?: "github") => void;
  create: () => void;
  onMenuOpen?: (open: boolean) => void;
  draft?: boolean;
  disabled?: boolean;
  refresh: () => void;
  hide?: () => void;
}) {
  const [picker, setPicker] = useState(false);
  const [sources, setSources] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const projectInput = useRef<HTMLInputElement>(null);
  const sourceInput = useRef<HTMLInputElement>(null);
  const afterSources = useRef<(() => void) | null>(null);
  const menuOpen = picker || sources;
  useEffect(() => onMenuOpen?.(menuOpen), [menuOpen, onMenuOpen]);

  function pick(next: ProjectScope) {
    choose(next);
    setPicker(false);
  }

  function showSources() {
    setPicker(false);
    setSources(true);
  }

  function fromSource(callback: () => void) {
    afterSources.current = callback;
    setSources(false);
  }

  function goBack() {
    fromSource(() => setPicker(true));
  }

  const projectChoices: Choice[] = [
    { id: "add", label: "Add project", icon: <FolderPlus size={15} />, select: showSources, next: true },
    ...(draft ? [] : [{ id: "all", label: "All projects", icon: <Folder size={15} />, current: scope === undefined, select: () => pick(undefined) }]),
    ...projects.map((path, index) => ({
      id: `project-${index}`, label: projectName(path), terms: path, icon: <ProjectIcon path={path} />,
      current: scope === path, select: () => pick(path),
    })),
    { id: "local", label: "No project", icon: <ProjectIcon path={null} />, current: scope === null, select: () => pick(null) },
  ];

  const sourceChoices: Choice[] = [
    { id: "new", label: "New project", description: "Start a new Git repository from a name", icon: <FolderGit2 size={15} />, select: () => fromSource(create) },
    { id: "folder", label: "Local folder", description: "Browse a folder on disk", icon: <FolderPlus size={15} />, select: () => fromSource(folder) },
    { id: "url", label: "Git URL", description: "Clone from a remote URL", icon: <Link size={15} />, select: () => fromSource(() => clone()) },
    { id: "github", label: "GitHub repository", description: "Clone GitHub owner/repo", icon: <Github size={15} />, select: () => fromSource(() => clone("github")) },
  ];

  return <>
    <Popover.Root open={picker} onOpenChange={setPicker}>
      <Popover.Trigger render={<Button ref={trigger} className="omp-project-scope-button" size={draft ? "sm" : "icon-sm"} variant="ghost-muted"
        disabled={disabled} aria-label={draft ? "Choose project" : "Projects"} />}>
        {scope === undefined ? <Folder /> : <ProjectIcon path={scope} />}
        {draft && <><span className="new-chat-project">{scope ? projectName(scope) : "No project"}</span><CaretDownIcon /></>}
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner className="omp-project-positioner" align="start" sideOffset={6} collisionPadding={8}>
          <Popover.Popup className="omp-project-popover" aria-label="Projects" initialFocus={projectInput}
            finalFocus={() => !sources && trigger.current}>
            <ProjectChoices entries={projectChoices} input={projectInput} />
            <div className="omp-project-menu-actions">
              <Button size="xs" variant="ghost-muted" onClick={() => { setPicker(false); refresh(); }}><RefreshCw /> Refresh chats</Button>
              {hide && <Button size="xs" variant="ghost-muted" onClick={() => { setPicker(false); hide(); }}><FolderMinus /> Hide project</Button>}
            </div>
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
    <Dialog.Root open={sources} onOpenChange={setSources}>
      <Dialog.Portal>
        <Dialog.Overlay className="overlay-scrim" />
        <Dialog.Content className="omp-project-sources" aria-describedby={undefined} data-app-modal
          onOpenAutoFocus={event => { event.preventDefault(); sourceInput.current?.focus(); }}
          onCloseAutoFocus={event => {
            event.preventDefault();
            trigger.current?.focus();
            const transition = afterSources.current;
            afterSources.current = null;
            if (transition) requestAnimationFrame(transition);
          }}>
          <Dialog.Title className="sr-only">Add project</Dialog.Title>
          <ProjectChoices entries={sourceChoices} input={sourceInput} source back={goBack} />
          <div className="omp-project-shortcuts" aria-hidden="true">
            <span><kbd>↑</kbd><kbd>↓</kbd> Navigate</span><span><kbd>Enter</kbd> Select</span>
            <span><kbd>Backspace</kbd> Back</span><span><kbd>Esc</kbd> Close</span>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  </>;
}
