import { dateText, documentTitle, localDay, stampText } from "./catalog.js";
import { decisionLabels, executionDocs, isCurrent, pointState, stateLabels } from "./execution.js";
import { escapeHtml as esc } from "./html.js";
import { icon } from "./icons.js";

export function executionLink(c, d, {reviewer = false, pointId} = {}) {
  const params = new URLSearchParams();
  if (d) params.set("doc", d.id);
  if (reviewer) params.set("role", "reviewer");
  if (pointId) params.set("point", pointId);
  return "#/checks/" + encodeURIComponent(c.id) + "/execution" + (params.size ? "?" + params : "");
}
export function actionCount(c, d) {
  if (c.status === "closed" || !isCurrent(c, d)) return 0;
  return d.points.filter(p => pointState(d, p).needsAction).length;
}
function pointButton(type, d, p, label, primary = false) {
  return `<button class="button ${primary ? "outline" : "point-link"}" data-work-action="${type}" data-work-doc="${esc(d.id)}" data-point="${esc(p.id)}">${label}</button>`;
}
function executionRow(c, d, p, reviewer, focusPoint, writable) {
  const state = pointState(d, p);
  const draft = d.drafts?.find(x => x.pointId === p.id);
  const needsReceipt = c.source === "vga" && !d.receipt;
  const canReply = writable && !needsReceipt && (state.needsAction || state.canSupplement);
  const canBatch = canReply && draft?.ready && draft.expected === state.cursor;
  const label = !writable && !state.history.length ? "Сведений нет" : stateLabels[state.status];
  let action = pointButton("history", d, p, "История");
  if (reviewer && writable && !state.closed)
    action = pointButton("review", d, p, state.status === "review" ? "Рассмотреть" : "Решение по пункту", true);
  else if (!reviewer && canReply)
    action = pointButton("reply", d, p, draft ? "Открыть черновик" : state.status === "open" ? "Подготовить ответ" : "Дополнить ответ", true);
  else if (state.status === "review" && !reviewer)
    action = pointButton("history", d, p, "Посмотреть ответ");
  const aged = writable && state.needsAction && state.deadline < localDay();
  const extension = state.history.filter(e => e.decision === "extend").at(-1);
  return `<tr data-work-row="${esc(p.id)}"${focusPoint === p.id ? ' class="focus-point" tabindex="-1"' : ""}>
    <td class="point-number">${!reviewer && canBatch ? `<input type="checkbox" data-batch-point="${esc(p.id)}" aria-label="Выбрать пункт ${esc(p.id)}">` : ""}${esc(p.id)}</td>
    <td data-label="Требование" class="point-requirement">${esc(p.text)}</td>
    <td data-label="Срок"><time>${esc(dateText(state.deadline))}</time>${extension ? `<small>Продлён с ${esc(dateText(extension.previousDeadline))}</small>` : ""}
    ${aged ? '<small class="overdue">Срок истёк</small>' : ""}</td>
    <td data-label="Состояние"><span class="point-status status-${state.status}">${esc(label)}</span>
    ${!reviewer && draft && canReply ? '<small>Сохранён черновик</small>' : ""}
    ${state.canSupplement ? '<small>Представлен частичный ответ</small>' : ""}
    ${state.clarification ? `<small class="point-comment">${esc(state.clarification)}</small>` : ""}</td>
    <td class="point-action">${action}</td></tr>`;
}
export function executionWorkspace(c, params, demo) {
  const docs = executionDocs(c).sort((a, b) => b.sentAt.localeCompare(a.sentAt) || b.version - a.version);
  const d = docs.find(doc => doc.id === params.get("doc")) || docs.find(doc => isCurrent(c, doc)) || docs[0];
  if (!d) return '<section class="panel work-empty">В этой проверке пока нет направленных пунктов.</section>';
  const reviewer = demo && params.get("role") === "reviewer", writable = isCurrent(c, d) && c.status !== "closed";
  const states = d.points.map(p => pointState(d, p));
  const closed = states.filter(s => s.closed).length, waiting = states.filter(s => s.status === "review").length;
  const sectionTitle = c.source === "sva" && d.kind === "decision" ? "Пункты решения" : "Пункты предписания";
  const ready = d.drafts?.some(draft => {
    const point = d.points.find(p => p.id === draft.pointId);
    if (!point || !draft.ready) return false;
    const state = pointState(d, point);
    return (state.needsAction || state.canSupplement) && draft.expected === state.cursor;
  });
  const roleSwitch = demo ? `<div class="demo-role" aria-label="Рабочее место на стенде"><span>Роль на стенде</span>
    <a href="${esc(executionLink(c, d))}" ${!reviewer ? 'aria-current="page"' : ""}>Объект</a>
    <a href="${esc(executionLink(c, d, {reviewer: true}))}" ${reviewer ? 'aria-current="page"' : ""}>Проверяющий</a></div>` : "";
  const selector = docs.length > 1 ? `<div class="work-docs">${docs.map(other => `<a href="${esc(executionLink(c, other, {reviewer}))}" ${other.id === d.id ? 'aria-current="page"' : ""}>№ ${esc(other.number)} · ред. ${other.version}</a>`).join("")}</div>` : "";
  return `${selector}<section class="panel work-panel" data-current-doc="${esc(d.id)}">
    <div class="work-heading"><div><div class="work-doc-ref">${esc(documentTitle(c.source, d.kind))} № ${esc(d.number)} · редакция ${d.version}</div>
    <h2>${sectionTitle}</h2></div>${roleSwitch}</div>
    <div class="work-summary"><span><b>${closed} из ${states.length}</b> снято с контроля</span>
    <span><b>${waiting}</b> на рассмотрении</span><span><b>${actionCount(c, d)}</b> требуют ответа</span>
    <button class="text-button" data-doc="${esc(d.id)}">${icon("file", 15)}Печатная форма</button></div>
    ${!writable ? '<div class="work-note">Проверка или редакция закрыта. Доступна история исполнения.</div>' : ""}
    ${writable && !reviewer && c.source === "vga" && !d.receipt ? `<div class="work-note">Для направления ответа подтвердите ознакомление с предписанием. <button class="text-button" data-doc="${esc(d.id)}">Ознакомиться</button></div>` : ""}
    <div class="work-table-wrap"><table class="work-table"><thead><tr><th>Пункт</th><th>Требование</th><th>Срок исполнения</th><th>Состояние</th><th>Действие</th></tr></thead><tbody>
    ${d.points.map(p => executionRow(c, d, p, reviewer, params.get("point"), writable)).join("")}</tbody></table></div>
    ${!reviewer && writable && ready ? `<div class="bulk-actions"><span>Отметьте готовые черновики для общей отправки.</span>
    <button type="button" class="button primary" data-work-action="bundle" data-work-doc="${esc(d.id)}" disabled>Направить выбранные</button></div>` : ""}
    ${demo && c.demoExecution ? `<footer class="work-foot"><button class="text-button" data-work-action="reset" data-work-doc="${esc(d.id)}">Начать пример заново</button></footer>` : ""}
    </section>`;
}
export function historyList(state) {
  if (!state.history.length) return '<p class="work-empty-history">По пункту пока нет отправленных ответов и решений.</p>';
  return `<ol class="point-history">${state.history.slice().reverse().map(e => {
    const files = e.files || (e.filename ? [{id: e.id, filename: e.filename}] : []);
    let title = e.decision ? decisionLabels[e.decision] : e.result === "partial" ? "Ответ о частичном исполнении" : "Ответ о принятых мерах";
    if (e.bundleSize > 1) title += " · в составе общей отправки";
    return `<li><strong>${esc(title)}</strong><small>${esc(stampText(e.at))} · ${esc(e.actor)}</small>
    <p>${esc(e.decision ? e.comment : e.measures)}</p>
    ${e.completed ? `<small>Дата принятых мер · ${esc(dateText(e.completed))}</small>` : ""}
    ${e.remaining ? `<p>Осталось выполнить — ${esc(e.remaining)}</p>` : ""}
    ${e.decision === "extend" ? `<p>${esc(dateText(e.previousDeadline))} → ${esc(dateText(e.newDeadline))}</p>` : ""}
    ${files.map(f => `<button class="text-button" data-attachment="${esc(f.id)}" data-filename="${esc(f.filename)}">${icon("download", 14)}${esc(f.filename)}</button>`).join(" ")}
    </li>`;
  }).join("")}</ol>`;
}
