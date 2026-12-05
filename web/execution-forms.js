import * as client from "./client.js";
import { dateText, localDay } from "./catalog.js";
import { assertCanReply, assertPointOpen, maxFileBytes, pointState, stateLabels, validateFiles, validateItem } from "./execution.js";
import { historyList } from "./execution-view.js";
import { escapeHtml as esc } from "./html.js";

const formError = '<div class="form-error" role="alert" hidden></div>';
function fileData(file) {
  if (!file.size || file.size > maxFileBytes) throw Error("Выберите непустой файл размером до 8 МБ.");
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve({filename: file.name, fileBase64: reader.result.split(",")[1]});
    reader.onerror = () => reject(Error("Не удалось прочитать вложение."));
    reader.readAsDataURL(file);
  });
}
function replyFields(draft, demo) {
  return `<form id="point-reply" novalidate>
    <label>Результат исполнения<select name="result"><option value="full">Выполнено полностью</option>
    <option value="partial"${draft.result === "partial" ? " selected" : ""}>Выполнено частично</option></select></label>
    <label>Принятые меры<textarea name="measures" rows="3" maxlength="8000" required>${esc(draft.measures)}</textarea></label>
    <label id="remaining-label"${draft.result === "partial" ? "" : " hidden"}>Что осталось выполнить<textarea name="remaining" rows="2" maxlength="8000">${esc(draft.remaining)}</textarea></label>
    <label>Дата принятых мер<input type="date" name="completed" value="${esc(draft.completed)}" max="${localDay()}" required></label>
    <div class="work-files"><label>Подтверждающие документы <small>До 8 МБ на файл, до 16 МБ за отправку</small>
    <input type="file" name="upload" multiple></label><ul id="work-files-list"></ul>
    ${demo ? '<button type="button" class="text-button" data-form-action="sample">Приложить демофайл</button>' : ""}</div>
    ${formError}<div class="actions"><button class="button outline" type="submit" value="draft">Сохранить черновик</button>
    <button class="button primary" type="submit" value="send">Направить ответ</button></div></form>`;
}
function reviewFields(state) {
  return `<form id="point-decision"><label>Решение проверяющего<select name="decision" required>
    <option value="">Выберите решение</option>
    ${state.status === "review" ? '<option value="accept">Снять с контроля — исполнено</option><option value="clarify">Запросить дополнительные материалы</option>' : ""}
    <option value="extend">Продлить срок</option><option value="exclude">Исключить пункт по решению</option></select></label>
    <label id="deadline-label" hidden>Новый срок исполнения<input type="date" name="newDeadline" min="${esc(state.deadline)}"></label>
    <label>Комментарий для объекта<textarea name="comment" rows="3" maxlength="4000" required></textarea></label>
    ${formError}<div class="actions"><button class="button primary" type="submit">Направить решение объекту</button></div></form>`;
}

export function bindExecution({modal, findDocument, openModal, header, close, refresh, notice, showError}) {
  let editor, serial = 0;
  const isReviewer = () => client.isDemo && new URLSearchParams(location.hash.split("?")[1]).get("role") === "reviewer";
  modal.addEventListener("close", () => { serial++; editor = null; });
  function drawFiles() {
    const list = modal.querySelector("#work-files-list");
    if (!list || !editor) return;
    list.innerHTML = editor.files.map((f, i) => `<li><span>${esc(f.filename)}</span>
      <button type="button" class="text-button" data-remove-file="${i}" aria-label="Убрать ${esc(f.filename)}">Убрать</button></li>`).join("");
  }
  async function edit(mode, c, d, p) {
    const state = pointState(d, p);
    const token = ++serial;
    const reviewer = isReviewer();
    if (mode === "review" && !reviewer) return;
    if (mode === "reply" && reviewer) return;
    let draft = {result: "full", measures: "", remaining: "", completed: "", files: []};
    if (mode === "reply") {
      assertCanReply(c, d, p.id, state.cursor);
      draft = await client.getDraft(d.id, p.id) || draft;
      if (token !== serial) return;
    }
    if (mode === "review") assertPointOpen(c, d, p.id, state.cursor);
    const title = mode === "review" ? "Рассмотрение пункта" : mode === "history" ? "История исполнения" :
      c.source === "sva" ? "Ответ о принятых мерах" : "Ответ по пункту";
    editor = {mode, c, d, p, expected: state.cursor, requestId: crypto.randomUUID(), files: [...draft.files], pending: false};
    const history = `<section class="work-history"><h3>История пункта</h3>${historyList(state)}</section>`;
    const stale = draft.expected !== undefined && draft.expected !== state.cursor;
    openModal("response-modal work-modal", header(title, `${c.number} · № ${d.number} · Пункт ${p.id}`) +
      `<div class="response-body"><div class="work-context"><strong>${esc(p.text)}</strong><div>Срок — ${esc(dateText(state.deadline))} · ${esc(stateLabels[state.status])}</div>
      ${state.clarification ? `<p>Комментарий проверяющего — ${esc(state.clarification)}</p>` : ""}</div>
      ${stale ? '<p class="work-note">После сохранения черновика поступило новое решение. Проверьте материалы перед отправкой.</p>' : ""}
      ${mode === "review" ? history + reviewFields(state) : mode === "reply" ? replyFields(draft, client.isDemo) + (state.history.length ? history : "") : history}</div>`);
    drawFiles();
  }
  async function finish(message, session) {
    if (!session || editor === session) close();
    await refresh();
    notice(message);
  }
  function openBundle(button, d, c) {
    const ids = [...button.closest(".work-panel").querySelectorAll("[data-batch-point]:checked")].map(x => x.dataset.batchPoint);
    if (!ids.length) return;
    editor = {mode: "bundle", d, ids, expected: ids.map(id => pointState(d, d.points.find(p => p.id === id)).cursor), requestId: crypto.randomUUID()};
    openModal("response-modal work-modal", header("Общая отправка", c.number + " · № " + d.number) +
      `<div class="response-body"><form id="point-bundle"><p>Пункты войдут в один ответ. Материалы каждого пункта сохранятся отдельно.</p>
      <ul class="bundle-list">${ids.map(id => `<li><b>Пункт ${esc(id)}</b> · ${esc(d.points.find(p => p.id === id).text)}</li>`).join("")}</ul>${formError}
      <div class="actions"><button type="button" class="button outline" data-action="close">Отмена</button>
      <button class="button primary" type="submit">Направить ответ по выбранным пунктам</button></div></form></div>`);
  }
  document.addEventListener("click", async e => {
    const button = e.target.closest("[data-work-action],[data-remove-file],[data-form-action]");
    if (!button) return;
    try {
      if (button.hasAttribute("data-remove-file") && editor && !editor.pending) {
        editor.files.splice(Number(button.dataset.removeFile), 1); drawFiles(); return;
      }
      if (button.dataset.formAction === "sample" && client.isDemo && editor && !editor.pending) {
        const text = "Демонстрационный документ SAQ\n" + editor.c.number + "\nПункт " + editor.p.id + ". " + editor.p.text +
          "\nПодтверждающие материалы для демонстрации исполнения.";
        const name = "Справка-пункт-" + editor.p.id + ".txt";
        if (!editor.files.some(f => f.filename === name)) {
          const current = editor;
          const sample = await fileData(new File([text], name, {type: "text/plain;charset=utf-8"}));
          if (editor === current) { validateFiles([...editor.files, sample]); editor.files.push(sample); }
        }
        drawFiles(); return;
      }
      const found = findDocument(button.dataset.workDoc);
      if (!found) return;
      const {c, d} = found, action = button.dataset.workAction;
      if (action === "bundle" && !isReviewer()) return openBundle(button, d, c);
      if (action === "reset" && client.isDemo && c.demoExecution) {
        editor = {mode: "reset", d};
        return openModal("response-modal work-modal", header("Начать пример заново?", c.number) +
          `<div class="response-body"><form id="point-reset"><p>Будут очищены черновики, ответы и решения этого демонстрационного предписания в вашем браузере.</p>
          ${formError}<div class="actions"><button type="button" class="button outline" data-action="close">Отмена</button><button class="button primary" type="submit">Начать заново</button></div></form></div>`);
      }
      const p = d.points.find(p => p.id === button.dataset.point);
      if (p) await edit(action, c, d, p);
    } catch (err) { modal.open ? showError(err.message) : notice(err.message); }
  });
  document.addEventListener("change", async e => {
    const el = e.target;
    if (el.matches("[data-batch-point]")) {
      const panel = el.closest(".work-panel"), selected = panel.querySelectorAll("[data-batch-point]:checked").length;
      const send = panel.querySelector('[data-work-action="bundle"]');
      send.disabled = !selected;
      send.textContent = selected ? "Направить выбранные (" + selected + ")" : "Направить выбранные";
    }
    if (!editor) return;
    if (el.matches('#point-reply [name="result"]')) modal.querySelector("#remaining-label").hidden = el.value !== "partial";
    if (el.matches('#point-decision [name="decision"]')) {
      modal.querySelector("#deadline-label").hidden = el.value !== "extend";
      el.form.elements.newDeadline.required = el.value === "extend";
    }
    if (el.matches('#point-reply [name="upload"]')) {
      const current = editor, buttons = [...el.form.querySelectorAll("button")];
      current.pending = true;
      buttons.forEach(b => b.disabled = true);
      el.disabled = true;
      try {
        const files = await Promise.all(Array.from(el.files, fileData));
        validateFiles([...current.files, ...files]);
        if (editor === current) { current.files.push(...files); drawFiles(); }
      } catch (err) { if (editor === current) showError(err.message); }
      finally { current.pending = false; buttons.forEach(b => b.disabled = false); el.disabled = false; el.value = ""; }
    }
  });
  document.addEventListener("submit", async e => {
    const form = e.target;
    if (!["point-reply", "point-bundle", "point-decision", "point-reset"].includes(form.id)) return;
    e.preventDefault();
    const current = editor;
    if (!current || current.pending) return;
    const controls = [...form.querySelectorAll("button")];
    current.pending = true;
    controls.forEach(button => button.disabled = true);
    try {
      const fields = form.elements, id = current.d.id;
      if (form.id === "point-reset") {
        await client.resetDemoDocument(id);
        await finish("Пример готов для нового прохождения", current);
      } else if (form.id === "point-bundle") {
        const items = await Promise.all(current.ids.map(point => client.getDraft(id, point)));
        if (items.some((item, index) => !item || item.expected !== current.expected[index])) throw Error("Черновики изменились. Откройте пункты ещё раз.");
        await client.sendBundle(id, current.requestId, items);
        await finish("Общий ответ направлен проверяющему", current);
      } else if (form.id === "point-decision") {
        await client.demoDecision(id, {pointId: current.p.id, expected: current.expected, decision: fields.decision.value,
          comment: fields.comment.value, newDeadline: fields.newDeadline.value});
        await finish("Решение направлено в кабинет объекта", current);
      } else {
        const item = {pointId: current.p.id, expected: current.expected, result: fields.result.value,
          completed: fields.completed.value, measures: fields.measures.value.trim(),
          remaining: fields.result.value === "partial" ? fields.remaining.value.trim() : "", files: current.files};
        const draft = e.submitter?.value === "draft";
        validateItem(item, draft);
        if (draft) await client.saveDraft(id, item);
        else await client.sendBundle(id, current.requestId, [item]);
        await finish(draft ? "Черновик сохранён" : "Ответ направлен проверяющему", current);
      }
    } catch (err) { if (editor === current) showError(err.message); await refresh().catch(() => {}); }
    finally { current.pending = false; controls.forEach(button => button.disabled = false); }
  });
}
