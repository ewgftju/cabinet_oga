/**
 * Текст с оформлением из редактора — тот же формат, что разбирает сервер (backend/apps/core/richtext.py): без
 * оформления — обычный текст как есть; с оформлением — строки через перевод строки, внутри строки `b`, `i`, `u`,
 * `a href`, `span style` (цвет текста или фона), строкой целиком — `h3`, `ul`/`ol` с `li`, символы `&`, `<`, `>`
 * экранированы. Незнакомые теги — просто текст. Файл общий с «Возражениями» и Кабинетом ОГА — править оба.
 */
export interface Marks {
  b?: boolean;
  i?: boolean;
  u?: boolean;
  color?: string;
  background?: string;
  href?: string;
}
export interface Run {
  text: string;
  marks: Marks;
}
export interface Line {
  kind: "p" | "h3" | "ul" | "ol";
  runs: Run[];
}

const TAG =
  /<\/?(?:b|i|u|h3|ul|ol|li)>|<a href="https?:\/\/[^"<>\s]+">|<\/a>|<span style="(?:color|background):#[0-9a-fA-F]{6}">|<\/span>/g;
const BLOCKS = ["h3", "ul", "ol", "li"];

const unescape = (text: string) =>
  text.replace(/&(lt|gt|quot|amp);/g, (_, name: string) => ({ lt: "<", gt: ">", quot: '"', amp: "&" })[name] ?? "");
const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export const isRich = (text: string) => text.search(TAG) >= 0;

/** Строки текста с оформлением; незакрытые и лишние теги не ломают разбор. */
export function richLines(text: string): Line[] {
  if (!isRich(text)) return text.split("\n").map((value) => ({ kind: "p", runs: value ? [{ text: value, marks: {} }] : [] }));
  const lines: Line[] = [{ kind: "p", runs: [] }];
  const inline: { name: string; marks: Marks }[] = [];
  const lists: ("ul" | "ol")[] = [];
  let item = false;
  let pending = false;
  const last = () => lines[lines.length - 1];
  const add = (value: string) =>
    unescape(value)
      .split("\n")
      .forEach((part, index) => {
        if (index) {
          lines.push({ kind: "p", runs: [] });
          pending = false;
        }
        if (!part || (pending && !part.trim())) return;
        if (pending) lines.push({ kind: "p", runs: [] });
        pending = false;
        last().runs.push({ text: part, marks: Object.assign({}, ...inline.map((tag) => tag.marks)) as Marks });
      });
  let position = 0;
  for (const match of text.matchAll(TAG)) {
    add(text.slice(position, match.index));
    position = match.index + match[0].length;
    const tag = match[0];
    const name = /^<\/?(\w+)/.exec(tag)![1];
    const closing = tag.startsWith("</");
    if (!BLOCKS.includes(name)) {
      if (closing) {
        const opened = inline.map((x) => x.name).lastIndexOf(name);
        if (opened >= 0) inline.splice(opened, 1);
      } else if (name === "a") inline.push({ name, marks: { href: unescape(tag.slice(9, -2)) } });
      else if (name === "span") inline.push({ name, marks: { [tag.includes("background") ? "background" : "color"]: tag.slice(-9, -2) } });
      else inline.push({ name, marks: { [name]: true } });
    } else if (closing) {
      if (name === "ul" || name === "ol") lists.pop();
      item = false;
      pending = true;
    } else {
      if (last().runs.length || item) lines.push({ kind: "p", runs: [] });
      pending = false;
      item = name === "li";
      if (name === "h3") last().kind = "h3";
      else if (name === "li") last().kind = lists[lists.length - 1] ?? "ul";
      else lists.push(name as "ul" | "ol");
    }
  }
  add(text.slice(position));
  return lines;
}

/** Текст без оформления — подписи, заголовки, списки выбора. */
export function plainText(text: string): string {
  if (!isRich(text)) return text;
  let number = 0;
  return richLines(text)
    .map((line) => {
      number = line.kind === "ol" ? number + 1 : 0;
      const prefix = line.kind === "ol" ? `${number}. ` : line.kind === "ul" ? "• " : "";
      return prefix + line.runs.map((run) => run.text).join("");
    })
    .join("\n");
}

function runHtml({ text, marks }: Run): string {
  let out = escape(text);
  if (marks.u) out = `<u>${out}</u>`;
  if (marks.i) out = `<i>${out}</i>`;
  if (marks.b) out = `<b>${out}</b>`;
  if (marks.background) out = `<span style="background:${marks.background}">${out}</span>`;
  if (marks.color) out = `<span style="color:${marks.color}">${out}</span>`;
  if (marks.href) out = `<a href="${marks.href}">${out}</a>`;
  return out;
}

/** Строки → текст поля; `empty` — чем заполнить пустую строку, `wrap` — обёртка строки (для самого редактора). */
function join(lines: Line[], separator: string, wrap: (html: string) => string): string {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const { kind, runs } = lines[i];
    const html = runs.map(runHtml).join("");
    if (kind === "ul" || kind === "ol") {
      let items = "";
      for (; i < lines.length && lines[i].kind === kind; i += 1) items += `<li>${lines[i].runs.map(runHtml).join("")}</li>`;
      i -= 1;
      out.push(`<${kind}>${items}</${kind}>`);
    } else out.push(kind === "h3" ? `<h3>${html}</h3>` : wrap(html));
  }
  return out.join(separator);
}

/** Содержимое редактора по тексту поля; цвета ставит `paint`: стили прямо в HTML запрещает CSP Кабинета ОГА. */
export const editorHtml = (text: string) =>
  text
    ? join(richLines(text), "", (html) => `<div>${html || "<br>"}</div>`).replace(
        /<span style="(color|background):(#[0-9a-fA-F]{6})">/g,
        '<span data-$1="$2">',
      )
    : "";

export function paint(root: HTMLElement): void {
  root.querySelectorAll<HTMLElement>("span[data-color], span[data-background]").forEach((span) => {
    if (span.dataset.color) span.style.color = span.dataset.color;
    if (span.dataset.background) span.style.backgroundColor = span.dataset.background;
    span.removeAttribute("data-color");
    span.removeAttribute("data-background");
  });
}

function hex(color: string): string {
  const rgb = /^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?/.exec(color);
  if (rgb) return rgb[4] === "0" ? "" : `#${[rgb[1], rgb[2], rgb[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("")}`;
  return /^#[0-9a-f]{6}$/i.test(color) ? color.toLowerCase() : "";
}

/** Серый, чёрный, белый: цвет страницы, с которой вставили текст, — в документах он не нужен. */
const greyish = (color: string, spread: number) => {
  const parts = [1, 3, 5].map((i) => parseInt(color.slice(i, i + 2), 16));
  return Math.max(...parts) - Math.min(...parts) < spread;
};

/** Оформление элемента: теги и стили редактора, в том числе вставленные из Word и с веб-страниц. */
function marksOf(element: HTMLElement, outer: Marks): Marks {
  const marks = { ...outer };
  const { tagName, style } = element;
  // CSP Кабинета ОГА не применяет атрибут style, поставленный командой редактора или вставкой, — применяем сами
  if (!style.length && element.hasAttribute("style")) style.cssText = element.getAttribute("style") ?? "";
  const weight = style.fontWeight;
  if (["B", "STRONG"].includes(tagName) || weight === "bold" || Number(weight) >= 600) marks.b = true;
  if (["I", "EM"].includes(tagName) || style.fontStyle === "italic") marks.i = true;
  if (["U", "INS"].includes(tagName) || (tagName !== "A" && style.textDecoration.includes("underline"))) marks.u = true;
  const color = hex(element.getAttribute("color") ?? "") || hex(style.color);
  if (color) marks.color = greyish(color, 48) ? undefined : color;
  const background = hex(style.backgroundColor);
  if (background) marks.background = greyish(background, 20) ? undefined : background;
  const href = element.getAttribute("href") ?? "";
  if (tagName === "A" && /^https?:\/\/[^"<>\s]+$/.test(href)) marks.href = href;
  return marks;
}

const BLOCK_TAGS = /^(DIV|P|H[1-6]|LI|UL|OL|BLOCKQUOTE|TABLE|TBODY|THEAD|TR|SECTION|ARTICLE|PRE)$/;
const SKIPPED = /^(STYLE|SCRIPT|META|TITLE|HEAD|LINK)$/;

/** Содержимое редактора (или вставляемого HTML) → текст поля. */
export function serialize(root: Node): string {
  const lines: Line[] = [];
  let runs: Run[] = [];
  const push = (kind: Line["kind"]) => {
    lines.push({ kind, runs });
    runs = [];
  };
  const walk = (node: Node, marks: Marks, kind: Line["kind"]) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const text = (node.textContent ?? "").replace(/ /g, " ").replace(/[\r\n\t]+/g, " ");
      const previous = runs[runs.length - 1];
      if (!text) return;
      if (previous && JSON.stringify(previous.marks) === JSON.stringify(marks)) previous.text += text;
      else runs.push({ text, marks });
      return;
    }
    if (!(node instanceof HTMLElement) || SKIPPED.test(node.tagName)) return;
    if (node.tagName === "BR") {
      if (kind === "p") push(kind);
      else if (runs.length) runs.push({ text: " ", marks: {} });
      return;
    }
    const next = marksOf(node, marks);
    if (!BLOCK_TAGS.test(node.tagName)) {
      node.childNodes.forEach((child) => walk(child, next, kind));
      if (/^T[DH]$/.test(node.tagName) && runs.length) runs.push({ text: " ", marks: {} }); // ячейки вставленной таблицы
      return;
    }
    const inner: Line["kind"] = /^H[1-6]$/.test(node.tagName)
      ? "h3"
      : node.tagName === "LI"
        ? node.parentElement?.tagName === "OL"
          ? "ol"
          : "ul"
        : kind;
    if (runs.length) push(kind);
    const before = lines.length;
    if (inner === "h3") delete next.b; // заголовок и так полужирный
    node.childNodes.forEach((child) => walk(child, next, inner));
    if (runs.length || (lines.length === before && inner === "p" && node.tagName !== "UL" && node.tagName !== "OL")) push(inner);
  };
  root.childNodes.forEach((child) => walk(child, {}, "p"));
  if (runs.length) push("p");
  const textOf = (line: Line) => line.runs.map((run) => run.text).join("");
  const kept = lines.filter((line) => line.kind === "p" || textOf(line).trim());
  while (kept.length && !textOf(kept[0]).trim()) kept.shift();
  while (kept.length && !textOf(kept[kept.length - 1]).trim()) kept.pop();
  const rich = kept.some((line) => line.kind !== "p" || line.runs.some((run) => runHtml(run) !== escape(run.text)));
  return rich ? join(kept, "\n", (html) => html) : kept.map(textOf).join("\n");
}
