import { localDay } from "./catalog.js";

export const decisionLabels = {
  accept: "Исполнено",
  clarify: "Запрошены материалы",
  extend: "Срок продлён",
  exclude: "Исключён по решению"
};
export const stateLabels = {
  open: "Требуется ответ", review: "На рассмотрении", clarify: "Запрошены материалы",
  accept: "Исполнено", exclude: "Исключён по решению"
};
export const maxFileBytes = 8 * 1024 * 1024;
export const maxBundleBytes = 16 * 1024 * 1024;

export class ExecutionError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}
function requireThat(condition, message, status) {
  if (!condition) throw new ExecutionError(message, status);
}
export function isExecutionKind(source, kind) {
  return kind === "prescription" || (source === "sva" && kind === "decision");
}
export function executionDocs(c) {
  return c.documents.filter(d => d.points?.length && isExecutionKind(c.source, d.kind));
}
export function isCurrent(c, d) {
  return !c.documents.some(other => other.sourceId === d.sourceId && other.version > d.version);
}
export function pointState(d, p) {
  const history = [...(d.responses || []), ...(d.decisions || [])].filter(e => e.pointId === p.id)
    .sort((a, b) => (a.step || 0) - (b.step || 0) || a.at.localeCompare(b.at));
  let status = "open", deadline = p.deadline, latestReply, clarification;
  for (const event of history) {
    if (!event.decision) {
      status = "review";
      latestReply = event;
      clarification = null;
    } else if (event.decision === "extend") {
      deadline = event.newDeadline;
    } else {
      status = event.decision;
      clarification = status === "clarify" ? event.comment : null;
    }
  }
  const last = history.at(-1);
  return { history, status, deadline, latestReply, clarification, cursor: last?.id ?? null,
    nextStep: (last?.step || 0) + 1, closed: status === "accept" || status === "exclude",
    needsAction: status === "open" || status === "clarify",
    canSupplement: status === "review" && latestReply?.result === "partial" };
}
export function assertPointOpen(c, d, pointId, expected) {
  const p = d.points?.find(item => item.id === pointId);
  requireThat(p && isExecutionKind(c.source, d.kind), "Пункт не найден.");
  requireThat(c.status !== "closed" && isCurrent(c, d), "Проверка завершена или получена новая редакция.", 409);
  const state = pointState(d, p);
  requireThat(!state.closed, "Пункт уже снят с контроля.", 409);
  if (expected !== undefined) requireThat(expected === state.cursor,
    "Сведения по пункту изменились. Обновите карточку и проверьте ответ.", 409);
  return state;
}
export function assertCanReply(c, d, pointId, expected) {
  const state = assertPointOpen(c, d, pointId, expected);
  requireThat(c.source !== "vga" || d.receipt, "Сначала подтвердите ознакомление с предписанием.", 409);
  requireThat(state.needsAction || state.canSupplement, "Материалы уже направлены на рассмотрение.", 409);
  return state;
}
export function validDay(value) {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}
export function sizedText(value, max) {
  return typeof value === "string" && !!value.trim() && value.length <= max;
}
export function validateFiles(files) {
  requireThat(Array.isArray(files), "Проверьте список вложений.");
  let total = 0;
  for (const f of files) {
    requireThat(f && sizedText(f.filename, 255) && typeof f.fileBase64 === "string" &&
      f.fileBase64.length > 0 && f.fileBase64.length <= 4 * Math.ceil(maxFileBytes / 3) &&
      f.fileBase64.length % 4 === 0 && /^[A-Za-z0-9+/]+={0,2}$/.test(f.fileBase64), "Проверьте файл. Допустимый размер — до 8 МБ.");
    const bytes = f.fileBase64.length / 4 * 3 - (f.fileBase64.match(/=*$/)[0].length);
    requireThat(bytes > 0 && bytes <= maxFileBytes, "Файл должен занимать от 1 байта до 8 МБ.");
    total += bytes;
  }
  requireThat(total <= maxBundleBytes, "Суммарный размер вложений одной отправки — до 16 МБ.");
  return total;
}
export function validateItem(item, draft = false) {
  requireThat(item && sizedText(item.pointId, 80) && (item.expected === null || sizedText(item.expected, 280)) &&
    ["full", "partial"].includes(item.result), "Проверьте пункт и результат исполнения.");
  requireThat(typeof item.measures === "string" && item.measures.length <= 8000 &&
    typeof item.remaining === "string" && item.remaining.length <= 8000, "Текст должен содержать до 8000 символов.");
  requireThat((draft && !item.completed) || (validDay(item.completed) && item.completed <= localDay()), "Проверьте фактическую дату принятых мер.");
  const bytes = validateFiles(item.files);
  if (!draft) {
    requireThat(item.measures.trim(), "Опишите принятые меры.");
    requireThat(item.result !== "partial" || item.remaining.trim(), "Укажите, что осталось выполнить.");
    requireThat(item.files.length, "Приложите подтверждающий документ.");
  }
  return bytes;
}
export function draftReady(item) {
  try { validateItem(item); return true; } catch { return false; }
}
export function validateBundle(items) {
  requireThat(Array.isArray(items) && items.length && items.every(x => x && typeof x === "object") &&
    new Set(items.map(x => x.pointId)).size === items.length, "Выберите разные пункты одного документа.");
  const total = items.reduce((sum, item) => sum + validateItem(item), 0);
  requireThat(total <= maxBundleBytes, "Суммарный размер вложений одной отправки — до 16 МБ.");
}
export function validateDecision(state, input) {
  requireThat(Object.hasOwn(decisionLabels, input.decision) && sizedText(input.comment, 4000), "Укажите решение и его основание.");
  if (input.decision === "accept" || input.decision === "clarify")
    requireThat(state.status === "review", "Для этого решения требуется поступивший ответ.", 409);
  if (input.decision === "extend")
    requireThat(validDay(input.newDeadline) && input.newDeadline > state.deadline, "Новый срок должен быть позже действующего.");
}
