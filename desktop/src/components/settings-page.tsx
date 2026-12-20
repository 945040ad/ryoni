import { MagnifyingGlassIcon as Search, XIcon as X, type Icon } from "@phosphor-icons/react";
import { Fragment, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { Tooltip } from "../ui/tooltip";
import { SelectionMotion } from "../ui/selection-motion";
import { Button } from "../ui/button";
import { Tabs, TabsList, TabsTrigger } from "../ui/tabs";
import { WorkspaceModal, WorkspaceModalClose } from "../ui/workspace-modal";
import { WorkspacePageContainer } from "../ui/workspace-page-container";

const compactNavigation = "(max-width: 767px)";

export interface SettingsDestination {
  id: string;
  label: string;
  icon: Icon;
  group?: string;
  heading?: string;
  description?: string;
  keywords?: string;
}

export function SettingsPage({ title, scope, sections, selected, change, close, beforeClose, formId, submit, actions, children, bot }: {
  title: string;
  scope?: string;
  bot?: boolean;
  sections: readonly SettingsDestination[];
  selected: string;
  change: (id: string) => void;
  close: () => void;
  beforeClose?: () => boolean;
  formId?: string;
  submit?: (event: FormEvent<HTMLFormElement>) => void;
  actions?: ReactNode;
  children: ReactNode;
}) {
  const scroll = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const [query, setQuery] = useState("");
  const [cursor, setCursor] = useState(-1);
  const results = useRef<HTMLDivElement>(null);
  const [expanded, setExpanded] = useState(false);
  const [compact, setCompact] = useState(() => matchMedia(compactNavigation).matches);
  useEffect(() => {
    const media = matchMedia(compactNavigation);
    const update = () => setCompact(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);

  const active = sections.find(section => section.id === selected) ?? sections[0];
  const terms = query.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean);
  const matches = terms.length ? sections.filter(section => {
    const text = [section.label, section.group, section.heading, section.description, section.keywords].join(" ").toLocaleLowerCase();
    return terms.every(term => text.includes(term));
  }).sort((a, b) => Number(b.label.toLocaleLowerCase().startsWith(terms[0])) - Number(a.label.toLocaleLowerCase().startsWith(terms[0]))) : sections;
  const index = cursor >= 0 && cursor < matches.length ? cursor : terms.length ? 0 : matches.indexOf(active);
  const found = matches[index];
  const navigating = !!terms.length || cursor >= 0;

  function changeSection(id: string) {
    change(id);
    setCursor(-1);
    setQuery("");
    setExpanded(false);
    scroll.current?.scrollTo({ top: 0 });
  }

  function focusSearch() {
    setExpanded(true);
    requestAnimationFrame(() => search.current?.focus());
  }

  return (
    <WorkspaceModal label={title} close={close} beforeClose={beforeClose} onKeyDown={event => {
      if (event.key === "/" && !(event.target instanceof HTMLElement && event.target.closest("input, textarea, [role=combobox], [role=listbox], [contenteditable]"))) {
        event.preventDefault();
        focusSearch();
      }
    }}>
      <Tabs className={bot ? "settings-screen bot-settings-screen" : "settings-screen"} value={active.id} onValueChange={changeSection} orientation="vertical">
        <nav className="settings-navigation" aria-label="Settings sections" data-search-expanded={expanded || undefined}>
          <div className="settings-search-bar">
            <Button className="settings-search-open" variant="ghost-muted" size="icon-sm" aria-label="Search settings" onClick={focusSearch}><Search /></Button>
            <label className="settings-search-field">
              <Search size={14} aria-hidden="true" />
              <input type="search" ref={search} value={query} placeholder="Search settings" aria-label="Search settings"
                onChange={event => { setQuery(event.target.value); setCursor(-1); }} onKeyDown={event => {
                  if (event.nativeEvent.isComposing) return;
                  if (matches.length && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
                    event.preventDefault();
                    const next = (index + (event.key === "ArrowUp" ? -1 : 1) + matches.length) % matches.length;
                    setCursor(next);
                    results.current?.querySelectorAll('[role="tab"]')[next]?.scrollIntoView({ block: "nearest" });
                  } else if (event.key === "Enter" && found) {
                    event.preventDefault();
                    changeSection(found.id);
                    scroll.current?.focus();
                  } else if (event.key === "Escape" && (query || expanded)) {
                    event.preventDefault();
                    event.stopPropagation();
                    setQuery("");
                    setCursor(-1);
                    setExpanded(false);
                  }
                }} />
              <kbd aria-hidden="true">/</kbd>
            </label>
            <Button className="settings-search-close" variant="ghost-muted" size="icon-sm" aria-label="Close search"
              onClick={() => { setExpanded(false); setQuery(""); setCursor(-1); }}><X /></Button>
          </div>
          <span className="sr-only" role="status">{navigating && found ? `${found.label}, ${matches.indexOf(found) + 1} of ${matches.length}. Press Enter to open.` : ""}</span>
          <TabsList ref={results} className="settings-navigation-list selection-track" aria-label={title}>
            {matches.map(({ id, label, icon: Icon, group }, index) => {
              const tab = <TabsTrigger value={id} data-found={navigating && id === found?.id || undefined} aria-label={label} onClick={() => {
                if (id === active.id && (query || expanded)) changeSection(id);
              }}><Icon /><span>{label}</span></TabsTrigger>;
              return <Fragment key={id}>
                {group && group !== matches[index - 1]?.group && <div className="settings-navigation-group" aria-hidden="true">{group}</div>}
                {compact ? <Tooltip label={label} side="right" disabled={expanded} target={tab} /> : tab}
              </Fragment>;
            })}
            {!matches.length && <p className="settings-search-empty" role="status">No matching settings. Try a shorter search.</p>}
            <SelectionMotion selector="[data-slot=tabs-trigger][data-state=active]" />
          </TabsList>
        </nav>
        <main className="settings-page" aria-label={title}>
          <header className="settings-page-bar">
            <div className="settings-page-path">
              <span>{title}</span><span aria-hidden="true">/</span><strong>{active.label}</strong>
            </div>
            <div className="workspace-actions">{actions}<WorkspaceModalClose /></div>
          </header>
          <div className="settings-page-scroll" ref={scroll} tabIndex={-1}>
            <WorkspacePageContainer className="settings-page-content">
              <div className="settings-section-heading">
                <h1>{active.heading ?? active.label}</h1>
                {scope && <p className="settings-scope">{scope}</p>}
                {active.description && <p>{active.description}</p>}
              </div>
              {formId ? <form id={formId} onSubmit={submit}>{children}</form> : children}
            </WorkspacePageContainer>
          </div>
        </main>
      </Tabs>
    </WorkspaceModal>
  );
}
