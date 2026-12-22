import {
  ArrowUpRightIcon as ArrowUpRight, CheckIcon as Check, QuestionIcon as CircleHelp,
  ShieldWarningIcon as ShieldQuestion,
} from "@phosphor-icons/react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { FormEvent, KeyboardEvent } from "react";
import type { OmpAnswer, OmpDialog } from "../../chat/chat-api";
import { ChoiceSelect } from "../../ui/choice-select";
import { justTyped } from "../../lib/typing-guard";
import { Button } from "../../ui/button";
import { announce } from "../../lib/notice";
import { useSettled } from "../conversation-approval";
import { ToolRequest, toolRequest } from "../tool-request";
import "./dialog.css";

type Field = { name: string; label: string; required: boolean };
type TextField = Field & {
  kind: "text";
  type: string;
  value: string;
  placeholder?: string;
  min?: string;
  max?: string;
  minLength?: string;
  maxLength?: string;
  pattern?: string;
  rows?: number;
};
type Choice = { value: string; label: string; description?: string; checked?: boolean; disabled?: boolean };
type ChoiceField = Field & { kind: "choice"; mode: "radio" | "checkbox" | "select"; multiple: boolean; options: Choice[] };
type CardField = Field & { kind: "card"; yes: string; no: string };
type DialogField = TextField | ChoiceField | CardField;
type FormSchema = { fields: DialogField[]; hidden: [string, string][]; intro: string };

const omittedTags = "audio, video, embed, frame, iframe, link, meta, noscript, object, script, style, svg, template";
const textTypes = new Set(["text", "email", "number", "password", "range", "search", "tel", "url"]);
const omittedInputTypes = new Set(["button", "file", "image", "reset", "submit"]);

function plainText(node: Element | null) {
  return node?.textContent?.replace(/\s+/g, " ").trim() || "";
}

function labelText(label: Element | null) {
  if (!label) return "";
  const copy = label.cloneNode(true) as Element;
  for (const control of copy.querySelectorAll("input, select, textarea, button")) control.remove();
  return plainText(copy);
}

function choiceTitle(control: Element, name: string) {
  const legend = plainText(control.closest("fieldset")?.querySelector("legend") ?? null);
  const before = control.closest("label")?.previousElementSibling ?? control.previousElementSibling;
  return legend || (before?.matches("p,h1,h2,h3,h4") && plainText(before)) || name.replace(/[_-]+/g, " ");
}

function parseForm(html: string): FormSchema {
  // Keep the supplied document inside inert template content, including resource elements.
  const source = html.replace(/<\/template(?=[\t\n\f\r />])/gi, "&lt;/template");
  const document = new DOMParser().parseFromString(`<template>${source}</template>`, "text/html");
  const fragment = document.querySelector("template")!.content;
  for (const ignored of fragment.querySelectorAll(omittedTags)) ignored.remove();
  const form = fragment.querySelector("form") ?? fragment;
  const labelById = new Map(Array.from(form.querySelectorAll("label[for]"), label => [label.getAttribute("for"), labelText(label)]));
  const labelFor = (control: Element) => labelText(control.closest("label")) || labelById.get(control.id)
    || control.getAttribute("aria-label") || control.getAttribute("title") || "";
  const fields: DialogField[] = [];
  const hidden: [string, string][] = [];
  const groups = new Map<string, ChoiceField>();

  for (const control of form.querySelectorAll("input, select, textarea, booldeck card")) {
    const name = control.getAttribute("name") || "";
    if (!name) continue;
    const type = control.getAttribute("type")?.toLowerCase() || "text";
    const value = control.getAttribute("value");
    const required = control.hasAttribute("required");
    const label = labelFor(control);
    if (control.localName === "card") {
      fields.push({ kind: "card", name, label: plainText(control) || label || name, required: false,
        yes: control.getAttribute("yes") || control.closest("booldeck")?.getAttribute("yes") || "Yes",
        no: control.getAttribute("no") || control.closest("booldeck")?.getAttribute("no") || "No" });
    } else if (control.closest("booldeck card")) {
      continue;
    } else if (control.localName === "select") {
      const options = Array.from(control.querySelectorAll("option"), option => ({
        value: option.getAttribute("value") ?? plainText(option), label: plainText(option),
        checked: option.hasAttribute("selected"), disabled: option.hasAttribute("disabled"),
      }));
      fields.push({ kind: "choice", name, label: label || name, mode: "select",
        multiple: control.hasAttribute("multiple"), required, options });
    } else if (control.localName === "input" && (type === "radio" || type === "checkbox")) {
      const key = `${type}\0${name}`;
      let group = groups.get(key);
      if (!group) {
        group = { kind: "choice", name, label: choiceTitle(control, name), mode: type,
          multiple: type === "checkbox", required, options: [] };
        groups.set(key, group);
        fields.push(group);
      }
      group.required ||= required;
      group.options.push({ value: value ?? "on", label: label || value || name, checked: control.hasAttribute("checked"),
        disabled: control.hasAttribute("disabled") });
    } else if (control.localName === "input" && type === "hidden") {
      hidden.push([name, value ?? ""]);
    } else if (control.localName !== "input" || !omittedInputTypes.has(type)) {
      const multiline = control.localName === "textarea";
      fields.push({ kind: "text", name, label: label || name.replace(/[_-]+/g, " "), required,
        type: textTypes.has(type) ? type : "text", value: multiline ? control.textContent ?? "" : value ?? "",
        placeholder: control.getAttribute("placeholder") ?? undefined,
        min: control.getAttribute("min") ?? undefined, max: control.getAttribute("max") ?? undefined,
        minLength: control.getAttribute("minlength") ?? undefined, maxLength: control.getAttribute("maxlength") ?? undefined,
        pattern: control.getAttribute("pattern") || undefined,
        rows: multiline ? Math.max(2, Math.min(7, Number(control.getAttribute("rows")) || 3)) : undefined });
    }
  }
  const statement = form.querySelector("h1,h2,h3,p");
  const intro = statement?.closest("booldeck card") ? "" : plainText(statement ?? null);
  return { fields, hidden, intro: fields.some(field => field.label === intro) ? "" : intro };
}

function ChoiceRows({ id, title, options, multiple, other }: {
  id: string; title: string; options: Choice[]; multiple: boolean; other: boolean;
}) {
  const [custom, setCustom] = useState(false);
  const firstChecked = options.findIndex(option => option.checked && !option.disabled);
  return <fieldset className="omp-dialog-field">
    <legend>{title}</legend>
    <div className="omp-dialog-choices">
      {options.map((option, index) => <label className="omp-dialog-choice" key={index}>
        <input type={multiple ? "checkbox" : "radio"} name={id} value={index}
          defaultChecked={multiple ? option.checked : index === firstChecked} disabled={option.disabled}
          onChange={multiple ? undefined : () => setCustom(false)} />
        <span>{option.label}{option.description && <small>{option.description}</small>}</span>
      </label>)}
      {other && <label className="omp-dialog-choice">
        <input type={multiple ? "checkbox" : "radio"} name={id} value="other" checked={custom}
          onChange={event => setCustom(event.target.checked)} />
        <span>Other</span>
      </label>}
    </div>
    {custom && <input className="omp-dialog-control" name={`${id}-other`} placeholder="Your answer" aria-label={`Other answer for ${title}`} />}
  </fieldset>;
}

function readChoice(data: FormData, id: string, options: Choice[]) {
  const indices = data.getAll(id);
  const selected = indices.flatMap(index => {
    const choice = options[Number(index)];
    return choice && !choice.disabled ? [choice.value] : [];
  });
  const custom = indices.includes("other") ? String(data.get(`${id}-other`) ?? "").trim() : "";
  return { selected: [...new Set(selected)], custom };
}

function FormField({ field, id }: { field: DialogField; id: string }) {
  if (field.kind === "card") {
    return <ChoiceRows id={id} title={field.label} options={[{ value: "yes", label: field.yes }, { value: "no", label: field.no }]}
      multiple={false} other={false} />;
  }
  if (field.kind === "choice" && field.mode !== "select") {
    const other = field.options.length > 1 && !field.options.some(option => /^\s*other\b/i.test(option.label));
    return <ChoiceRows id={id} title={field.label} options={field.options} multiple={field.multiple} other={other} />;
  }
  if (field.kind === "choice") {
    if (field.multiple) return <ChoiceRows id={id} title={field.label} options={field.options} multiple other={false} />;
    const chosen = field.options.findIndex(option => option.checked && !option.disabled);
    const initial = chosen >= 0 ? chosen : field.options.findIndex(option => !option.disabled);
    return <label className="omp-dialog-field">
      <span>{field.label}</span>
      <ChoiceSelect aria-label={field.label} name={id} disabled={initial < 0} defaultValue={initial}>
        {field.options.map((option, index) => <option key={index} value={index} disabled={option.disabled}>{option.label}</option>)}
      </ChoiceSelect>
    </label>;
  }
  return <label className="omp-dialog-field">
    <span>{field.label}</span>
    {field.rows ? <textarea className="omp-dialog-control" name={id} rows={field.rows} defaultValue={field.value}
      placeholder={field.placeholder} /> : <input className="omp-dialog-control" name={id} type={field.type}
      min={field.min} max={field.max} step={field.type === "number" ? "any" : undefined}
      defaultValue={field.value} autoComplete="off" placeholder={field.placeholder} />}
  </label>;
}

function patternMatches(pattern: string, value: string) {
  try {
    // Keep dynamic regexes on the UI thread to a short, single-pass subset.
    if (pattern.length > 128 || value.length > 1000 || /[()|]/.test(pattern)
      || (pattern.match(/[*+?{]/g) ?? []).length > 1) return true;
    return new RegExp(`^(?:${pattern})$`, "v").test(value);
  } catch {
    return true;
  }
}

function textIssue(field: TextField, value: string) {
  if (!value.trim()) return field.required ? "Enter a value." : "";
  const numeric = field.type === "number" || field.type === "range";
  if (numeric && field.min && Number(value) < Number(field.min)) return `Enter at least ${field.min}.`;
  if (numeric && field.max && Number(value) > Number(field.max)) return `Enter at most ${field.max}.`;
  if (field.minLength && value.length < Number(field.minLength)) return `Enter at least ${field.minLength} characters.`;
  if (field.maxLength && value.length > Number(field.maxLength)) return `Enter at most ${field.maxLength} characters.`;
  if (field.type === "email" && !/^[^\s@]+@[^\s@]+$/.test(value)) return "Enter an email address.";
  if (field.type === "url" && !URL.canParse(value)) return "Enter a full URL.";
  if (field.pattern && !patternMatches(field.pattern, value)) return "Match the requested format.";
  return "";
}

function readForm(schema: FormSchema, form: HTMLFormElement): { data: NonNullable<OmpAnswer["data"]>; error?: string; index?: number } {
  const collected = new FormData(form);
  const data: NonNullable<OmpAnswer["data"]> = Object.assign(Object.create(null), Object.fromEntries(schema.hidden));
  for (const [index, field] of schema.fields.entries()) {
    const id = `field-${index}`;
    const value = String(collected.get(id) ?? "");
    if (field.kind === "card") {
      if (value === "0" || value === "1") data[field.name] = value === "0";
    } else if (field.kind === "choice") {
      const { selected, custom } = readChoice(collected, id, field.options);
      const values = custom && !selected.includes(custom) ? [...selected, custom] : selected;
      const multiple = field.multiple && field.options.length > 1;
      if (field.required && !values.length) return { data, error: `${field.label}: Choose an answer.`, index };
      if (multiple || values.length) data[field.name] = multiple ? values : values[0];
    } else {
      const issue = textIssue(field, value);
      if (issue) return { data, error: `${field.label}: ${issue}`, index };
      data[field.name] = value;
    }
  }
  return { data };
}

interface OmpDialogViewProps {
  dialog: OmpDialog;
  ryoni: boolean;
  answer(answer: OmpAnswer): Promise<boolean>;
  openLink(): Promise<boolean>;
}

export function OmpDialogView(props: OmpDialogViewProps) {
  return <OmpDialogBody key={props.dialog.id} {...props} />;
}

function OmpDialogBody({ dialog, ryoni, answer, openLink }: OmpDialogViewProps) {
  const titleId = useId();
  const panel = useRef<HTMLElement>(null);
  const pending = useRef(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const mayAnswer = useSettled(dialog.id);
  const schema = useMemo(() => dialog.kind === "form" ? parseForm(dialog.html || "") : undefined, [dialog.kind, dialog.html]);

  useEffect(() => {
    const body = panel.current;
    if (dialog.approval || justTyped() || body?.contains(document.activeElement)) return;
    const preferred = body?.querySelector<HTMLElement>("[data-omp-preferred]");
    preferred?.focus({ preventScroll: true });
  }, [dialog.approval]);

  async function run(callback: () => Promise<boolean>, failure: string) {
    if (pending.current) return;
    pending.current = true;
    setSending(true);
    setError("");
    try {
      if (!await callback()) setError(failure);
    } catch {
      setError(failure);
    } finally {
      pending.current = false;
      setSending(false);
    }
  }

  function respond(reply: OmpAnswer) {
    if (dialog.approval && (reply.value === "Deny" || reply.value === false)) announce("Denied");
    void run(() => answer(reply), "The conversation did not receive your answer. Try again.");
  }

  function handleKey(event: KeyboardEvent<HTMLElement>) {
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      respond({ cancelled: true });
    }
    if (dialog.kind !== "select" || !["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)
      || !(event.target as HTMLElement).matches(".omp-dialog-option")) return;
    const options = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>(".omp-dialog-option"));
    const index = options.indexOf(event.target as HTMLButtonElement);
    const next = event.key === "Home" ? 0 : event.key === "End" ? options.length - 1
      : (index + (event.key === "ArrowDown" ? 1 : -1) + options.length) % options.length;
    event.preventDefault();
    options[next]?.focus();
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    if (schema) {
      const reply = readForm(schema, form);
      if (reply.error) {
        setError(reply.error);
        form.querySelector<HTMLElement>(`[name="field-${reply.index}"]`)?.focus();
        return;
      }
      return respond({ data: reply.data });
    }
    const data = new FormData(form);
    if (dialog.kind === "ask") {
      const answers = (dialog.questions ?? []).map((question, index) => {
        const options = (question.options ?? []).map(option => ({ label: option.label, value: option.label }));
        const id = `question-${index}`;
        const { selected, custom } = readChoice(data, id, options);
        const typed = options.length ? custom : String(data.get(id) ?? "").trim();
        return { id: question.id, selectedOptions: selected, customInput: typed || undefined };
      });
      return respond({ answers });
    }
    respond({ value: String(data.get("response") ?? "") });
  }

  const request = ryoni && dialog.approval && dialog.kind === "select" && dialog.options?.includes("Deny")
    ? toolRequest(dialog.title, dialog.text) : undefined;
  const formStyle = dialog.kind === "input" || dialog.kind === "editor" || dialog.kind === "ask" || dialog.kind === "form";
  const Icon = dialog.approval ? ShieldQuestion : dialog.kind === "open_url" ? ArrowUpRight : CircleHelp;
  return <section className="omp-dialog" data-approval={dialog.approval || undefined} ref={panel}
    role="group" aria-labelledby={titleId} aria-busy={sending} onKeyDown={handleKey}
    onClickCapture={event => { if ((event.target as Element).closest("button") && !mayAnswer(event)) { event.preventDefault(); event.stopPropagation(); } }}>
    <header className="omp-dialog-title">
      <Icon size={15} aria-hidden="true" />
      <h3 id={titleId}>{request?.title || dialog.title || (dialog.kind === "form" || dialog.kind === "ask" ? "Questions" : "Reply to agent")}</h3>
    </header>
    {request ? <ToolRequest request={request} raw={dialog.title + "\n" + dialog.text} />
      : dialog.text && dialog.kind !== "editor" && <p className="omp-dialog-description">{dialog.text}</p>}
    {dialog.kind === "open_url" && dialog.url && <p className="omp-dialog-url">{dialog.url}</p>}
    {dialog.kind === "select" && <div className="omp-dialog-options" data-tool={request ? "" : undefined}>
      {(dialog.options ?? []).map((label, index) => <Button key={index}
        variant={!request ? "ghost-muted" : label === "Approve Once" ? "default" : label === "Deny" ? "outline" : "ghost-muted"}
        size="sm-multiline"
        className="omp-dialog-option" disabled={sending} onClick={() => respond({ value: label })}
        data-omp-preferred={index === (dialog.initialIndex ?? 0) ? "" : undefined}>
        <span>{request && label === "Approve Once" ? "Allow once" : request && label === "Approve for This Chat" ? request.scope : label}{dialog.descriptions?.[index] && <small>{dialog.descriptions[index]}</small>}</span>
        {dialog.selectionMarker && index < (dialog.markableCount ?? Infinity)
          && dialog.checkedIndices?.includes(index) && <Check size={14} aria-label="Selected" />}
      </Button>)}
    </div>}
    <form onSubmit={submit} noValidate>
      {formStyle && <div className="omp-dialog-fields">
        {dialog.kind === "input" && <input className="omp-dialog-control" name="response" type={dialog.secret ? "password" : "text"}
          placeholder={dialog.placeholder} aria-labelledby={titleId} data-omp-preferred="" autoComplete="off" />}
        {dialog.kind === "editor" && <textarea className="omp-dialog-control" name="response" rows={3}
          defaultValue={"prefill" in dialog && typeof dialog.prefill === "string" ? dialog.prefill : dialog.text}
          placeholder={dialog.placeholder} aria-labelledby={titleId} data-omp-preferred="" />}
        {dialog.kind === "ask" && dialog.questions?.map((question, index) => question.options?.length
          ? <ChoiceRows key={question.id} id={`question-${index}`} title={question.question}
            options={question.options.map(option => ({ ...option, value: option.label }))} multiple={Boolean(question.multi)} other />
          : <label className="omp-dialog-field" key={question.id}><span>{question.question}</span>
            <input className="omp-dialog-control" name={`question-${index}`} />
          </label>)}
        {schema?.intro && <p className="omp-dialog-description">{schema.intro}</p>}
        {schema?.fields.map((field, index) => <FormField key={index} field={field} id={`field-${index}`} />)}
      </div>}
      {!request && <div className="omp-dialog-actions">
        <Button size="xs" variant="ghost-muted" disabled={sending} onClick={() => respond(
          dialog.kind === "confirm" ? { value: false } : { cancelled: true },
        )}>{dialog.kind === "confirm" ? dialog.approval ? "Deny" : "No" : dialog.kind === "open_url" ? "Dismiss" : "Cancel"}</Button>
        {dialog.kind === "confirm" && <Button size="xs" disabled={sending} onClick={() => respond({ value: true })}>
          {dialog.approval ? "Approve" : "Yes"}
        </Button>}
        {dialog.kind === "open_url" && <Button size="xs" disabled={sending}
          onClick={() => void run(openLink, "The browser could not open the link. Try again.")}>Open browser <ArrowUpRight /></Button>}
        {formStyle && <Button size="xs" type="submit" disabled={sending}>Send answer</Button>}
      </div>}
      {error && <p className="omp-dialog-error" role="alert">{error}</p>}
    </form>
  </section>;
}
