/** Текст с оформлением: показ (RichText) и поле ввода с панелью инструментов (RichTextEditor, замечание 17.12.2026).
 * Файл общий с «Возражениями» и Кабинетом ОГА; подписи кнопок — richTextLabels.ts каждого модуля. */
import {
  Baseline,
  Bold,
  Heading,
  Highlighter,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Maximize2,
  Minimize2,
  RemoveFormatting,
  Underline,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { ClipboardEvent, ReactNode } from "react";
import { editorHtml, paint, richLines, serialize } from "../utils/richtext";
import type { Line, Run } from "../utils/richtext";
import { richTextLabels } from "./richTextLabels";
import "./richText.css";

function inline({ text, marks }: Run, key: number): ReactNode {
  let out: ReactNode = text;
  if (marks.u) out = <u>{out}</u>;
  if (marks.i) out = <i>{out}</i>;
  if (marks.b) out = <b>{out}</b>;
  if (marks.color || marks.background) out = <span style={{ color: marks.color, background: marks.background }}>{out}</span>;
  if (marks.href)
    out = (
      <a href={marks.href} target="_blank" rel="noopener noreferrer">
        {out}
      </a>
    );
  return <span key={key}>{out}</span>;
}

/** Показ текста поля: строки, списки и заголовки; обычный текст — как есть. */
export function RichText({ text }: { text: string }) {
  const lines = richLines(text ?? "");
  const out: ReactNode[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const { kind, runs } = lines[i];
    if (kind === "ul" || kind === "ol") {
      const items: Line[] = [];
      for (; i < lines.length && lines[i].kind === kind; i += 1) items.push(lines[i]);
      i -= 1;
      const Tag = kind;
      out.push(
        <Tag key={i} className="rich-list">
          {items.map((item, index) => (
            <li key={index}>{item.runs.map(inline)}</li>
          ))}
        </Tag>,
      );
    } else {
      const content = runs.map(inline);
      const block = out.length > 0 && typeof out[out.length - 1] === "object";
      out.push(kind === "h3" ? <strong key={i} className="rich-heading">{content}</strong> : <span key={i} className="rich-line">{runs.length ? content : block ? <br /> : null}</span>);
    }
  }
  return <span className="rich-text">{out}</span>;
}

const COLORS = ["#1a2230", "#a13c37", "#986924", "#457e58", "#1f4e9b", "#7860a6"];
const BACKGROUNDS = ["#ffffff", "#fff2a8", "#cdebd3", "#cfe3fa", "#f7d3d1", "#e4dcf3"];

export function RichTextEditor({
  value,
  onChange,
  rows = 4,
  ariaLabel,
  invalid,
  disabled = false,
  placeholder,
}: {
  value: string;
  onChange: (value: string) => void;
  rows?: number;
  ariaLabel?: string;
  invalid?: boolean;
  disabled?: boolean;
  placeholder?: string;
}) {
  const box = useRef<HTMLDivElement>(null);
  const emitted = useRef<string | null>(null);
  const range = useRef<Range | null>(null);
  const [panel, setPanel] = useState<"color" | "background" | "link" | null>(null);
  const [link, setLink] = useState("https://");
  const [full, setFull] = useState(false);
  const [active, setActive] = useState<string[]>([]);
  const t = richTextLabels();

  // Значение пришло снаружи (открытие окна, смена языка) — в поле; своё же — нет: сбилась бы каретка
  useEffect(() => {
    if (!box.current || value === emitted.current) return;
    box.current.innerHTML = editorHtml(value);
    paint(box.current);
    emitted.current = value;
  }, [value]);

  const emit = () => {
    const next = serialize(box.current!);
    if (next === emitted.current) return;
    emitted.current = next;
    onChange(next);
  };
  const refresh = () =>
    setActive(["bold", "italic", "underline", "insertUnorderedList", "insertOrderedList"].filter((c) => document.queryCommandState(c)));
  const remember = () => {
    const selection = window.getSelection();
    if (selection?.rangeCount && box.current?.contains(selection.anchorNode)) range.current = selection.getRangeAt(0).cloneRange();
  };
  const run = (command: string, argument?: string) => {
    const selection = window.getSelection();
    if (!box.current?.contains(selection?.anchorNode ?? null)) {
      box.current?.focus();
      if (range.current) {
        selection?.removeAllRanges();
        selection?.addRange(range.current);
      }
    }
    // execCommand помечен устаревшим, но замены нет и его поддерживают все браузеры; разметку всё равно собирает serialize
    document.execCommand("defaultParagraphSeparator", false, "div");
    document.execCommand("styleWithCSS", false, command === "hiliteColor" ? "true" : "false");
    document.execCommand(command, false, argument);
    setPanel(null);
    emit();
    refresh();
  };
  const paste = (event: ClipboardEvent) => {
    event.preventDefault();
    const html = event.clipboardData.getData("text/html");
    // Вставка сразу приводится к оформлению, которое поле умеет хранить
    const text = html ? serialize(new DOMParser().parseFromString(html, "text/html").body) : event.clipboardData.getData("text/plain").replace(/\r/g, "");
    if (text.includes("\n") || text.startsWith("<")) document.execCommand("insertHTML", false, editorHtml(text));
    else document.execCommand("insertHTML", false, editorHtml(text).replace(/^<div>|<\/div>$/g, ""));
    paint(box.current!);
    emit();
  };
  const button = (label: string, icon: ReactNode, onPress: () => void, pressed?: boolean, expanded?: boolean) => (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={pressed}
      aria-expanded={expanded}
      disabled={disabled}
      onMouseDown={(event) => event.preventDefault()}
      onClick={onPress}
    >
      {icon}
    </button>
  );
  const open = (name: typeof panel) => () => {
    remember();
    setPanel((current) => (current === name ? null : name));
  };
  const swatches = (command: string, colors: string[]) => (
    <div className="rich-panel" role="group">
      {colors.map((color) => (
        <button
          key={color}
          type="button"
          className="rich-swatch"
          style={{ background: color }}
          aria-label={`${command === "foreColor" ? t.color : t.background} ${color}`}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => run(command, color)}
        />
      ))}
    </div>
  );
  const size = 15;
  return (
    <div className={`rich-editor${full ? " is-full" : ""}${disabled ? " is-disabled" : ""}`} data-invalid={invalid || undefined}>
      <div className="rich-toolbar" role="toolbar" aria-label={t.toolbar}>
        {button(t.bold, <Bold size={size} />, () => run("bold"), active.includes("bold"))}
        {button(t.italic, <Italic size={size} />, () => run("italic"), active.includes("italic"))}
        {button(t.underline, <Underline size={size} />, () => run("underline"), active.includes("underline"))}
        <i aria-hidden="true" />
        {button(t.color, <Baseline size={size} />, open("color"), undefined, panel === "color")}
        {button(t.background, <Highlighter size={size} />, open("background"), undefined, panel === "background")}
        <i aria-hidden="true" />
        {button(t.numbered, <ListOrdered size={size} />, () => run("insertOrderedList"), active.includes("insertOrderedList"))}
        {button(t.bulleted, <List size={size} />, () => run("insertUnorderedList"), active.includes("insertUnorderedList"))}
        {button(t.heading, <Heading size={size} />, () =>
          run("formatBlock", document.queryCommandValue("formatBlock").toLowerCase() === "h3" ? "div" : "h3"),
        )}
        {button(t.link, <LinkIcon size={size} />, open("link"), undefined, panel === "link")}
        {button(t.clear, <RemoveFormatting size={size} />, () => run("removeFormat"))}
        {button(full ? t.collapse : t.expand, full ? <Minimize2 size={size} /> : <Maximize2 size={size} />, () => setFull((x) => !x), full)}
        {panel === "color" && swatches("foreColor", COLORS)}
        {panel === "background" && swatches("hiliteColor", BACKGROUNDS)}
        {panel === "link" && (
          <div className="rich-panel">
            <input
              type="url"
              value={link}
              aria-label={t.link}
              autoFocus
              onChange={(event) => setLink(event.target.value)}
              onKeyDown={(event) => {
                if (event.key !== "Enter") return;
                event.preventDefault();
                if (/^https?:\/\/[^"<>\s]+$/.test(link)) run("createLink", link);
              }}
            />
            <button type="button" disabled={!/^https?:\/\/[^"<>\s]+$/.test(link)} onClick={() => run("createLink", link)}>
              {t.apply}
            </button>
          </div>
        )}
      </div>
      <div
        ref={box}
        className="rich-input"
        role="textbox"
        aria-multiline="true"
        aria-label={ariaLabel}
        aria-invalid={invalid}
        aria-disabled={disabled}
        contentEditable={!disabled}
        suppressContentEditableWarning
        data-placeholder={value ? undefined : placeholder}
        style={{ minHeight: `${rows * 1.5 + 1.2}em` }}
        onInput={emit}
        onPaste={paste}
        onKeyUp={refresh}
        onMouseUp={refresh}
        onBlur={remember}
        onKeyDown={(event) => {
          if (event.key === "Escape" && full) {
            event.preventDefault();
            event.stopPropagation();
            setFull(false);
          }
        }}
      />
    </div>
  );
}
