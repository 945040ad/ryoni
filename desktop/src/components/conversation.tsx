import { MessageTimeline } from "./message-timeline";
import { PromptActions, PromptText } from "./prompt-actions";
import { isChatMedia, SentChatImages, useChatImages } from "./chat-images";
import { ChatComposerInput, type ComposerInputHandle } from "./chat-composer-input";
import { VoiceComposerControl, type VoiceSubmitHandle } from "./voice-composer-control";
import { ChatAccessMenu, type ChatAccessChoice } from "./chat-access-menu";
import type { OmpImage } from "../chat-images-api";
import { useResolvedBotModel } from "./model-fields";
import type { EngineCall } from "../engine-api";
import type { ComposerMentionRef } from "../composer-mentions-api";
import type { OmpModelRow } from "../chat/chat-api";
import type { OmpTranscriptMessage } from "../chat/transcript-api";
import { SentReferences, useComposerMentions } from "./composer-mentions";
import { fileDrop } from "../lib/context-drag";
import { ModelPicker } from "./chat/model-picker";
import { ShownContext } from "./shown-media";
import { OmpActivityGroup, OmpAnswerBody, OmpLiveResponse, WorkedFor } from "./chat/transcript";
import { splitWork } from "../lib/turn-fold";
import { AnswerSelection, FindInChat, withQuote } from "./chat-reading";
import { useComposerComfort } from "./composer-comfort";
import { useRecentChat } from "./recent-chats";
import { useRecoverableDraft } from "../chat-recovery";
import { LiveTurnStatus } from "./live-turn-status";
import { ConversationApprovalNotice } from "./conversation-approval";
import { panelKinds, RightPanel, useRightPanel, type PanelChoice } from "./right-panel";
import { useVisualAutoOpen, VisualSurface } from "./visual-workspace";
import { useRyokuHost } from "../use-ryoku-native";
import { panelTab, type PanelKind } from "../lib/panel-state";
import { FilesPanel } from "./files-panel";
import type { ConversationApproval } from "../conversation-tools-api";
import { useBotLive } from "../lib/use-bot-live";
import {
  ArrowDownIcon as ArrowDown, ArrowUpIcon as ArrowUp, CalendarDotsIcon as CalendarClock,
  CheckCircleIcon as CheckCircle2, WarningCircleIcon as CircleAlert,
  CircleNotchIcon, SidebarSimpleIcon, FileTextIcon as FileText, ListPlusIcon as ListPlus, PaperclipIcon as Paperclip, PlayIcon as Play,
  PlusIcon as Plus, QueueIcon, SquareIcon, XIcon as X,
} from "@phosphor-icons/react";
import { Fragment, lazy, Suspense, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState } from "react";
import { botAccess, controllerBotId, providerName, formatTime, type Attachment, type Bot, type ModelSelection, type Message, type Task, type Thread } from "../model";
import { ControllerAnswer } from "./controller-answer";
import { BotPortrait, characterOf } from "../ui/bot-portrait";
import { BotItemStatusIcon } from "../ui/bot-item-icon";
import { Button } from "../ui/button";
import { InputGroup, InputGroupAddon } from "../ui/input-group";
import "./bot-conversation.css";

const TerminalPanel = lazy(() => import("./terminal-panel"));
const transcriptDate = new Intl.DateTimeFormat(undefined, { month: "short", day: "numeric", year: "numeric" });

function TranscriptDate({ at }: { at: number }) {
  return <div className="conversation-date">
    <time dateTime={new Date(at).toISOString()}>{transcriptDate.format(at)}</time><span />
  </div>;
}

interface Props {
  bot: Bot;
  roster: Bot[];
  openWorker: (worker: Bot) => void;
  configureWorker: (worker: Bot) => void;
  inherited: ModelSelection;
  thread?: Thread;
  tasks: Task[];
  target?: string;
  busy: boolean;
  sending: boolean;
  approvals: ConversationApproval[];
  onApproved: (approval: ConversationApproval) => void;
  autoOpenVisual: boolean;
  approvedGuestView?: ConversationApproval;
  onNew: () => void;
  onFiles: (files: Attachment[]) => void;
  onSend: (text: string, mentions: ComposerMentionRef[], images: OmpImage[]) => Promise<boolean>;
  onCreateTask: (message: Message) => void;
  onTask: (task: Task) => void;
  onRun: (task: Task) => void;
  onSchedule: (task: Task) => void;
  call: EngineCall;
  onModel: (model?: OmpModelRow) => void;
  credentials: () => void;
  harnesses: () => void;
  voiceSettings?: () => void;
}

function FileChip({ file, remove }: { file: Attachment; remove?: () => void }) {
  const size = file.size < 1024 ? `${file.size} B` : `${Math.ceil(file.size / 1024)} KB`;
  return (
    <span className="file-chip" title={`${file.path ?? file.name} (${size})`}>
      <FileText size={14} /><span>{file.name}</span>
      {remove && <Button variant="ghost-muted" size="icon-micro" onClick={remove} aria-label={`Remove ${file.name}`}><X /></Button>}
    </span>
  );
}

function TaskCard({ task, open, run, schedule }: { task: Task; open: () => void; run: () => void; schedule: () => void }) {
  return (
    <div className="message-task">
      <BotItemStatusIcon status={task.status === "review" ? "needs_you" : task.status} />
      <button className="text-link" onClick={open}>{task.title}</button>
      <div className="row-actions">
        <Button size="icon-xs" variant="ghost-muted" aria-label={`Schedule ${task.title}`} title="Schedule task"
          onClick={schedule}><CalendarClock /></Button>
        <Button size="icon-xs" variant="ghost-muted" aria-label={`Run ${task.title}`} title="Run task" disabled={!!task.running} onClick={run}><Play /></Button>
      </div>
    </div>
  );
}

export function Conversation(props: Props) {
  const [modelOpen, setModelOpen] = useState(false);
  const [changingAccess, setChangingAccess] = useState(false);
  const { bot, thread, tasks, target } = props;
  const showDefault = bot.provider === "auto" || (bot.id === controllerBotId && props.roster.some(worker => worker.provider === "auto"));
  const inheritedModel = useResolvedBotModel(props.call, props.inherited, undefined, bot.provider === "auto" ? bot.id : undefined, showDefault);
  const viewport = useRef<HTMLDivElement>(null);
  const readingThread = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const composer = useRef<ComposerInputHandle>(null);
  const composerForm = useRef<HTMLFormElement>(null);
  const voice = useRef<VoiceSubmitHandle>(null);
  const [dictating, setDictating] = useState(false);
  const followBottom = useRef(true);
  const lastTop = useRef(0);
  const currentThread = useRef("");
  const [atBottom, setAtBottom] = useState(true);
  const messages = thread?.messages;
  const last = messages?.at(-1);
  const live = useBotLive(thread?.id);
  const busy = props.busy || !!live;
  const waiting = live || (busy || props.sending ? {
    busy: true, status: props.sending ? "Sending your message" : "Opening the bot workspace",
  } : undefined);
  const hasLiveOutput = live?.streamParts?.length
    ? live.streamParts.some(part => part.kind === "activity" || (part.kind !== "prompt" && part.text.trim()))
    : !!(live?.stream?.trim() || live?.streamThinking?.trim() || live?.streamActivity?.some(row => row.kind !== "reasoning"));
  const character = characterOf(bot);
  const call = props.call;
  const panel = useRightPanel(thread ? `bot-${thread.id}` : "");
  const { machines } = useRyokuHost();
  useVisualAutoOpen(panel, thread ? `bot-${thread.id}` : "", live?.streamActivity, props.autoOpenVisual, props.approvedGuestView);
  const [home, setHome] = useState<{ bot: string; path?: string }>();
  const panelOpen = panel.state.open;
  useEffect(() => {
    if (!panelOpen || home?.bot === bot.id) return;
    void call({ op: "bot-home", botId: bot.id }).then(reply => setHome({ bot: bot.id, path: reply?.botHome }));
  }, [call, bot.id, home?.bot, panelOpen]);
  const homePath = home?.bot === bot.id ? home.path : undefined;
  const panelChoices: PanelChoice[] = [{ kind: "browser" }, { kind: "terminal", unavailable: homePath ? undefined : "Opening workspace" },
    { kind: "files", unavailable: homePath ? undefined : "Opening workspace" }, { kind: "computer" }, ...(machines ? [{ kind: "machine" } as const] : [])];

  async function openTerminal(replace?: string) {
    const cwd = homePath ?? (await call({ op: "bot-home", botId: bot.id }))?.botHome;
    if (!cwd) return;
    const { terminal } = await call({ op: "terminal-open", cwd, cols: 80, rows: 24 }) ?? {};
    if (!terminal) return;
    if (replace) {
      void call({ op: "terminal-close", terminalId: replace.slice("terminal:".length) });
      panel.replace(replace, panelTab("terminal", terminal.id, panelKinds.terminal.label));
    }
    else panel.show("terminal", { ref: terminal.id });
  }
  function launchPanel(kind: PanelKind) {
    if (kind === "terminal") void openTerminal();
    else panel.show(kind);
  }
  // The same keys as in coding chats. They are also the way out of a terminal, which takes Tab for itself.
  const panelKey = useEffectEvent((event: globalThis.KeyboardEvent) => {
    if (!event.ctrlKey || event.shiftKey || document.querySelector('[data-app-modal], [role="dialog"][aria-modal="true"]')) return;
    const key = event.key.toLowerCase();
    if (event.altKey ? key !== "b" : key !== "j") return;
    event.preventDefault();
    const tab = panel.state.tabs.find(item => item.kind === "terminal");
    if (panel.state.open && (event.altKey || panel.tab?.kind === "terminal")) { panel.toggle(false); composer.current?.focus(); }
    else if (event.altKey) panel.toggle(true);
    else if (tab) panel.activate(tab.id);
    else launchPanel("terminal");
  });
  useEffect(() => {
    const receive = (event: globalThis.KeyboardEvent) => panelKey(event);
    window.addEventListener("keydown", receive);
    return () => window.removeEventListener("keydown", receive);
  }, []);

  const threadId = thread?.id;
  const persistDraft = useCallback(async (text: string) => !!await call({ op: "draft", botId: bot.id, threadId, text, background: true }), [call, bot.id, threadId]);
  const recoveryKey = threadId ? `bot-${threadId}` : "";
  const draft = useRecoverableDraft(recoveryKey, thread?.draft ?? "", persistDraft);
  const mentions = useComposerMentions({ value: draft.value, change: draft.edit, input: composer,
    scope: { botId: bot.id }, identity: thread?.id ? `${bot.id}/${thread.id}` : bot.id, call: props.call });
  const comfort = useComposerComfort({ identity: recoveryKey, value: draft.value, change: draft.edit, messages, input: composer, call, enabled: !props.sending });
  useRecentChat("bot", thread?.id, thread?.title, bot.name, bot.id);
  const imageDraft = useChatImages(thread?.id ?? "", composer);
  const hasDraft = !!(draft.value.trim() || thread?.files.length || imageDraft.images.length);
  const sendReady = !!thread && !busy && !props.sending && !imageDraft.busy && !changingAccess;
  const asked = props.approvals[0];
  const shownIn = useMemo(() => ({ call, threadId: thread?.id }), [call, thread?.id]);
  const canQueue = !!thread && busy && !!draft.value.trim() && !imageDraft.images.length && !thread.files.length && !mentions.selected.length;
  const queue = (action: "add" | "remove" | "send", fields: { id?: string; text?: string } = {}) => thread && call({ op: "bot-queue", botId: bot.id, threadId: thread.id, action, ...fields });

  async function changeAccess(permission: ChatAccessChoice) {
    if (!thread || changingAccess) return;
    setChangingAccess(true);
    try { await props.call({ op: "bot-chat-access", botId: bot.id, threadId: thread.id, permission }); }
    finally { setChangingAccess(false); }
  }

  function jump(instant = false) {
    const scroll = viewport.current;
    if (!scroll) return;
    const reduce = matchMedia("(prefers-reduced-motion: reduce)").matches;
    scroll.scrollTo({ top: scroll.scrollHeight, behavior: instant || reduce ? "instant" : "smooth" });
  }

  useLayoutEffect(() => {
    if (currentThread.current !== thread?.id) {
      currentThread.current = thread?.id ?? "";
      followBottom.current = true;
    }
    const item = target ? document.getElementById(`message-${target}`) : null;
    if (item) {
      item.scrollIntoView({ block: "center", behavior: "instant" });
    } else if (followBottom.current) {
      jump(true);
    }
  }, [thread?.id, target, last?.id, thread?.files.length, live]);

  useLayoutEffect(() => {
    const pane = viewport.current;
    const content = readingThread.current;
    if (!pane || !content || target) return;
    const resize = new ResizeObserver(() => {
      if (followBottom.current) pane.scrollTop = pane.scrollHeight;
    });
    resize.observe(content);
    resize.observe(pane);
    return () => resize.disconnect();
  }, [target]);

  function attach(incoming: File[]) {
    if (!incoming.length || props.sending) return;
    void imageDraft.add(incoming.filter(isChatMedia));
    const local = !window.ryoni?.currentEnvironment();
    const items = incoming.filter(file => !isChatMedia(file)).map(file => ({
      id: `${file.name}:${file.size}:${file.lastModified}`, name: file.name, size: file.size,
      path: local ? window.ryoni?.filePath(file) || undefined : undefined,
    }));
    const attached = new Map((thread?.files ?? []).map(file => [file.id, file]));
    if (items.length) {
      items.forEach(file => attached.set(file.id, file));
      props.onFiles([...attached.values()]);
    }
  }

  async function submit(event: { preventDefault: () => void }) {
    event.preventDefault();
    if (canQueue) {
      const text = draft.value;
      if (await queue("add", { text })) draft.clear(text);
      return;
    }
    if (!sendReady || voice.current?.finalize(() => composerForm.current?.requestSubmit()) || !hasDraft) return;
    followBottom.current = true;
    const outgoing = imageDraft.images;
    if (await props.onSend(draft.value, mentions.selected, outgoing)) {
      draft.clear(draft.value);
      mentions.clear();
      imageDraft.remove(outgoing.map(image => image.id));
    }
  }

  function renderMessage(message: OmpTranscriptMessage, asked?: OmpTranscriptMessage) {
    const task = tasks.find(item => item.id === message.taskId);
    const madeTask = tasks.some(item => item.messageId === message.id);
    if (message.role === "event") return (
      <div id={`message-${message.id}`}>
        {!!message.activity?.length && <div className="message-event-activity"><OmpActivityGroup items={message.activity} /></div>}
        <div className="message-event" data-failed={message.failed || undefined}>
          {message.failed ? <CircleAlert size={14} /> : <CheckCircle2 size={14} />}
          <span>{message.failed && message.run && <strong>{message.run === "connector" ? "Connector run failed. " : message.run === "scheduled" ? "Scheduled run failed. " : "Task run failed. "}</strong>}{message.text}</span>
          {task && <Button variant="ghost-muted" size="compact" onClick={() => props.onTask(task)}>View task</Button>}
        </div>
      </div>
    );
    if (message.role === "user") return (
      <div className="user-message" data-prompt-target={target === message.id || undefined} id={`message-${message.id}`}>
        <div className="user-bubble">
          <SentReferences references={message.references} /><SentChatImages images={message.images} />
          {message.text && <PromptText text={message.text} />}
          {!!message.files?.length && <div className="file-row">{message.files.map(file => <FileChip key={file.id} file={file} />)}</div>}
        </div>
        <PromptActions at={message.at} text={message.text} reference={thread ? { kind: "bot", botId: bot.id, id: thread.id, prompt: message.id } : undefined}>
          {bot.id !== controllerBotId && message.text && !madeTask && <Button size="icon-micro" variant="ghost-muted"
            aria-label="Create task from message" title="Create task from message" onClick={() => props.onCreateTask(message)}><ListPlus /></Button>}
        </PromptActions>
      </div>
    );
    const worked = asked && message.text ? message.at - asked.at : 0;
    const { work, kept } = splitWork(message.activity);
    return (
      <article className="bot-message" id={`message-${message.id}`}>
        <BotPortrait character={character} />
        <div className="message-body">
          <div className="message-meta"><strong>{bot.name}</strong><time dateTime={new Date(message.at).toISOString()}>{formatTime(message.at)}</time>
            {message.preview && <small>Example</small>}
            {message.run === "scheduled" && <small>Scheduled run</small>}
            {message.run === "connector" && <small>Connector run</small>}
            {message.model && <small title={providerName(message.model.provider)}>{message.model.id}</small>}
            {message.tool === "storage-review" && <small>Downloads reviewed</small>}
          </div>
          {worked > 0 && !!work.length ? <><WorkedFor ms={worked}><OmpActivityGroup items={work} /></WorkedFor><OmpActivityGroup items={kept} /></>
            : <OmpActivityGroup items={message.activity} />}
          {bot.id === controllerBotId ? <ControllerAnswer text={message.text} workerIds={message.workerIds} roster={props.roster}
            defaultModel={inheritedModel.model?.name || inheritedModel.model?.id || props.inherited.model}
            open={props.openWorker} configure={props.configureWorker} /> : message.text && <OmpAnswerBody text={message.text} />}
          {task && <TaskCard task={task} open={() => props.onTask(task)} run={() => props.onRun(task)} schedule={() => props.onSchedule(task)} />}
        </div>
      </article>
    );
  }

  return (
    <ShownContext value={shownIn}><div className="visual-chat-layout">
    <div className="conversation bot-conversation" data-context-drop={props.sending ? undefined : thread?.id}
      {...fileDrop({ enabled: !!thread && !props.sending, references: () => false, take: (files, data) => { if (!imageDraft.attachUri(data)) attach(files); } })}>
      <div className="bot-transcript-viewport">
      <div ref={viewport} className="conversation-scroll" onScroll={event => {
        const scroll = event.currentTarget;
        // A shown page can grow before the last jump's scroll event arrives. Only scrolling up stops following.
        const near = followBottom.current && scroll.scrollTop >= lastTop.current || scroll.scrollHeight - scroll.scrollTop - scroll.clientHeight < 44;
        lastTop.current = scroll.scrollTop;
        followBottom.current = near;
        setAtBottom(near);
      }}>
        <div className="reading-thread" ref={readingThread}>
          {messages?.length ? (
            <>
              {messages.map((message, index) => {
                const previous = messages[index - 1];
                const separator = !previous || new Date(previous.at).toDateString() !== new Date(message.at).toDateString();
                return <Fragment key={message.id}>
                  {separator && <TranscriptDate at={message.at} />}
                  {renderMessage(message, previous?.role === "user" ? previous : undefined)}
                </Fragment>;
              })}
            </>
          ) : !waiting && (
            <div className="empty-chat bot-chat-intro">
              <BotPortrait character={character} icon={bot.icon} animate />
              <h2>{`Chat with ${bot.name}`}</h2>
              {bot.purpose && <p>{bot.purpose}</p>}
              {!thread && <Button variant="outline" onClick={props.onNew}><Plus /> New conversation</Button>}
            </div>
          )}
          {waiting && (hasLiveOutput
            ? <OmpLiveResponse output={waiting} name={bot.name} mark={<BotPortrait character={character} working />} />
            : <article className="bot-message bot-reply-pending" aria-label={`${bot.name} is preparing a reply`}>
              <BotPortrait character={character} working />
              <div className="message-body">
                <div className="message-meta"><strong>{bot.name}</strong></div>
                <div className="bot-reply-pending-copy"><span>Preparing a reply</span><i /><i /><i /></div>
              </div>
            </article>)}
        </div>
      </div>
      <FindInChat key={`find-${thread?.id}`} content={readingThread} onJump={() => { followBottom.current = false; }} />
      {thread && <AnswerSelection scroll={viewport} quote={text => {
        draft.edit(withQuote(draft.value, text));
        requestAnimationFrame(() => { composer.current?.focus(); composer.current?.setSelectionRange(Infinity, Infinity); });
      }} />}
      <MessageTimeline key={thread?.id} messages={(messages ?? []).filter(message => message.role === "user" && !message.preview && !message.source &&
        !message.text.startsWith("Configured workflow:\n"))} viewport={viewport} jump={() => { followBottom.current = false; }} />
      </div>
      <div className="composer-footer">
        {!atBottom && <Button className="jump-to-latest" variant="outline" size="compact" onClick={() => jump()}><ArrowDown /> Latest</Button>}
        {asked ? <ConversationApprovalNotice key={asked.id} inline approval={asked} count={props.approvals.length} call={call} onApproved={props.onApproved} />
          : waiting && <LiveTurnStatus key={thread?.id} output={waiting} />}
        <form className="composer" ref={composerForm} onSubmit={submit}>
          <InputGroup className="composer-group" aria-label="Message composer">
            {!!thread?.queued?.length && <ul className="bot-queue" aria-label="Queued messages">{thread.queued.map((item, index) => <li key={item.id}>
              <QueueIcon size={14} /><span>{item.text}</span>
              {!busy && !index && <Button type="button" size="xs" variant="ghost-muted" onClick={() => void queue("send")}>Send now</Button>}
              <Button type="button" size="icon-micro" variant="ghost-muted" aria-label="Remove queued message" title="Remove" onClick={() => void queue("remove", { id: item.id })}><X /></Button>
            </li>)}</ul>}
            {mentions.popup}
            {comfort.stashed}
            {mentions.chips}
            {imageDraft.busy && <small className="chat-image-preparing" role="status">Preparing attachment…</small>}
            {imageDraft.error && <p className="chat-image-error" role="alert">{imageDraft.error}</p>}
            {imageDraft.images.some(image => image.videoPath) && bot.id !== controllerBotId && (thread?.permission ?? botAccess(bot)) === "read-only" && (
              <small className="chat-image-preparing">The original video is linked. To convert it, choose Ask for approval or Full access.</small>
            )}
            {thread?.files.some(file => !file.path) && <small className="chat-image-error" role="alert">File path unavailable. Reattach the local file or import it into the remote bot’s Files.</small>}
            {!!thread?.files.length && <InputGroupAddon align="block-start" className="file-row draft-files">
              {thread.files.map(file => <FileChip key={file.id} file={file} remove={props.sending ? undefined : () => props.onFiles(thread.files.filter(item => item.id !== file.id))} />)}
            </InputGroupAddon>}
            <ChatComposerInput ref={composer} identity={thread?.id ?? ""} recoveryKey={recoveryKey} value={draft.value} aria={mentions.inputAria}
              placeholder={`Message ${bot.name}…`} label="Message" readOnly={props.sending} onChange={draft.edit} onImages={imageDraft.update}
              onFocus={mentions.openFocus} onBlur={mentions.closeFocus} onCaret={mentions.updateCaret} onPaste={(event, selection) => {
                return props.sending || imageDraft.paste(event) || mentions.paste(event, selection) || comfort.paste(event);
              }}
              onKeyDown={event => {
                if (mentions.keys(event) || comfort.keys(event)) return;
                if (event.key === "Enter" && !event.shiftKey && !event.isComposing) void submit(event);
              }} />
            <InputGroupAddon align="block-end" className="composer-tools">
              <input ref={input} type="file" multiple hidden onChange={event => { attach(Array.from(event.target.files ?? [])); event.target.value = ""; }} />
              <Button variant="ghost-muted" size="icon-sm" aria-label="Attach files" title="Attach files" disabled={props.sending} onClick={() => input.current?.click()}><Paperclip /></Button>
              {thread && <Button type="button" size="icon-sm" variant={panel.state.open ? "secondary" : "ghost-muted"} aria-label="Side panel" title="Side panel"
                aria-expanded={panel.state.open} aria-controls="visual-workspace" onClick={() => panel.toggle()}><SidebarSimpleIcon className="-scale-x-100" /></Button>}
              <span className="omp-composer-divider" />
              <ModelPicker call={props.call} manage={props.harnesses} model={bot.provider !== "auto" ? { harness: bot.harness, provider: bot.provider, id: bot.model, name: bot.model || "Provider default" } : inheritedModel.model}
                onPick={async ({ harness, provider, id }) => { props.onModel({ harness, provider, id }); return true; }}
                modelEffort={{ value: bot.thinkingLevel, change: async thinkingLevel => {
                  const model = bot.provider !== "auto" ? { harness: bot.harness, provider: bot.provider, id: bot.model } : inheritedModel.model;
                  if (!model) return false;
                  props.onModel({ harness: model.harness, provider: model.provider, id: model.id, thinkingLevel });
                  return true;
                } }} credentials={props.credentials} open={modelOpen} setOpen={setModelOpen}
                modelLocked={busy || props.sending} useDefault={() => props.onModel()} />
              <ChatAccessMenu value={thread?.permission} inherited={botAccess(bot)} manager={bot.id === controllerBotId}
                disabled={!thread || busy || props.sending || changingAccess} configure={() => props.configureWorker(bot)}
                change={permission => void changeAccess(permission)} />
              <span className="ml-auto" />
              <VoiceComposerControl key={threadId ?? bot.id} ref={voice} composer={composer} disabled={!thread || props.sending}
                onActiveChange={setDictating} openSettings={props.voiceSettings} />
              {canQueue && <Button type="submit" size="icon-sm" variant="secondary" aria-label="Queue message" title="Send after this reply"><QueueIcon /></Button>}
              {busy && thread ? <Button type="button" size="icon-sm" aria-label="Stop response" title="Stop response"
                onClick={() => void props.call({ op: "bot-cancel", threadId: thread.id })}><SquareIcon weight="fill" /></Button>
                : <Button type="submit" size="icon-sm" aria-label={props.sending ? "Sending message" : "Send message"} title={props.sending ? "Sending…" : "Send"} disabled={!sendReady || (!hasDraft && !dictating)}>
                  {props.sending ? <CircleNotchIcon className="animate-spin motion-reduce:animate-none" /> : <ArrowUp />}</Button>}
            </InputGroupAddon>
          </InputGroup>
          <div className="composer-context">
            <span>{busy && hasDraft && !canQueue ? "Attachments can be sent when the reply finishes." : mentions.selected.some(ref => ref.kind === "file") ? "Referenced text is included with this message" : ""}</span>
          </div>
        </form>
      </div>
    </div>
    {thread && panel.state.open && <RightPanel key={thread.id} panel={panel} choices={panelChoices} launch={launchPanel}
      closed={tab => { if (tab.kind === "terminal" && tab.ref) void call({ op: "terminal-close", terminalId: tab.ref }); }}
      render={(tab, { mini, resizing, active }) => {
        if (tab.kind === "terminal") return <Suspense fallback={null}><TerminalPanel key={tab.ref} call={call} id={tab.ref ?? ""} restart={() => void openTerminal(tab.id)}
          openLink={url => void call({ op: "visual-browser-action", scope: `bot-${thread.id}`, action: "new", url }).then(() => panel.show("browser"))} /></Suspense>;
        if (tab.kind === "files") return homePath && <FilesPanel key={homePath} call={call} cwd={homePath} active={active}
          mention={path => { composer.current?.captureText()("`" + path + "` "); composer.current?.focus(); }} />;
        if (tab.kind !== "browser" && tab.kind !== "computer" && tab.kind !== "machine") return null;
        return <VisualSurface scope={`bot-${thread.id}`} surface={tab.kind} attach={props.sending ? undefined : imageDraft.attach} initialMachine={tab.ref}
          openBrowser={() => panel.show("browser")} messages={messages} live={live?.streamActivity} mini={mini} resizing={resizing}
          stopAgent={() => { void call({ op: "bot-cancel", threadId: thread.id }); }} />;
      }} />}
    </div></ShownContext>
  );
}
