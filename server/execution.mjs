import { createHash, randomUUID } from "node:crypto";
import { assertPointOpen, assertCanReply, draftReady, ExecutionError, sizedText, validateBundle, validateDecision, validateItem } from "../web/execution.js";

export function createExecutionTables(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS point_entries (
      id TEXT PRIMARY KEY, document_id TEXT NOT NULL REFERENCES documents(id), point_id TEXT NOT NULL,
      step INTEGER NOT NULL, meta TEXT NOT NULL, UNIQUE(document_id,point_id,step));
    CREATE TABLE IF NOT EXISTS point_files (
      id TEXT PRIMARY KEY, entry_id TEXT NOT NULL REFERENCES point_entries(id), filename TEXT NOT NULL, file BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS point_drafts (
      document_id TEXT NOT NULL REFERENCES documents(id), actor_id TEXT NOT NULL, point_id TEXT NOT NULL,
      summary TEXT NOT NULL, body TEXT NOT NULL, PRIMARY KEY(document_id,actor_id,point_id));
    CREATE TABLE IF NOT EXISTS point_requests (
      document_id TEXT NOT NULL REFERENCES documents(id), actor_id TEXT NOT NULL, request_id TEXT NOT NULL,
      digest TEXT NOT NULL, result TEXT NOT NULL, PRIMARY KEY(document_id,actor_id,request_id));
  `);
}

export function pointRecords(db, owner, actorId) {
  const join = " JOIN documents d ON d.id=p.document_id JOIN inspections c ON c.id=d.case_id WHERE c.owner=?";
  const entries = db.prepare("SELECT p.document_id,p.meta FROM point_entries p" + join + " ORDER BY p.rowid").all(owner);
  const drafts = db.prepare("SELECT p.document_id,p.summary AS meta FROM point_drafts p" + join + " AND p.actor_id=?").all(owner, actorId);
  const grouped = rows => Map.groupBy(rows.map(row => ({documentId: row.document_id, ...JSON.parse(row.meta)})), row => row.documentId);
  return { entries: grouped(entries), drafts: grouped(drafts) };
}
function context(registry, owner, id) {
  for (const c of registry.list(owner)) {
    const d = c.documents.find(doc => doc.id === id);
    if (d) return { c, d };
  }
  throw new ExecutionError("Документ не найден.", 404);
}
function once(registry, id, owner, requestId, input, operation) {
  if (!sizedText(requestId, 100)) throw new ExecutionError("Требуется идентификатор отправки.");
  const digest = createHash("sha256").update(JSON.stringify(input)).digest("hex");
  const db = registry.db;
  return registry.transaction(() => {
    const prior = db.prepare("SELECT digest,result FROM point_requests WHERE document_id=? AND actor_id=? AND request_id=?").get(id, owner, requestId);
    if (prior) {
      if (prior.digest !== digest) throw new ExecutionError("С этим идентификатором уже зарегистрирована другая отправка.", 409);
      return JSON.parse(prior.result);
    }
    const result = operation();
    db.prepare("INSERT INTO point_requests VALUES(?,?,?,?,?)").run(id, owner, requestId, digest, JSON.stringify(result));
    return result;
  });
}
function addEntry(db, id, entry) {
  db.prepare("INSERT INTO point_entries VALUES(?,?,?,?,?)").run(entry.id, id, entry.pointId, entry.step, JSON.stringify(entry));
}
export function getDraft(registry, owner, id, actorId, pointId) {
  registry.findDoc(owner, id);
  const row = registry.db.prepare("SELECT body FROM point_drafts WHERE document_id=? AND actor_id=? AND point_id=?").get(id, actorId, pointId || "");
  return row ? JSON.parse(row.body) : null;
}
export function saveDraft(registry, owner, id, actor, item) {
  validateItem(item, true);
  return registry.transaction(() => {
    const {c, d} = context(registry, owner, id);
    assertCanReply(c, d, item.pointId, item.expected);
    const summary = {pointId: item.pointId, expected: item.expected, ready: draftReady(item)};
    registry.db.prepare("INSERT INTO point_drafts VALUES(?,?,?,?,?) ON CONFLICT(document_id,actor_id,point_id) DO UPDATE SET summary=excluded.summary,body=excluded.body")
      .run(id, actor.id, item.pointId, JSON.stringify(summary), JSON.stringify(item));
    return summary;
  });
}
export function submitBundle(registry, owner, id, actor, packet, legacy = false) {
  const entryDoc = registry.findDoc(owner, id);
  validateBundle(packet.items);
  return once(registry, id, "rep:" + actor.id, packet.requestId, packet.items, () => {
    const {c, d} = context(registry, owner, id);
    const bundleId = randomUUID(), at = new Date().toISOString();
    const items = packet.items;
    const ids = [];
    for (const item of items) {
      const state = legacy ? assertPointOpen(c, d, item.pointId) : assertCanReply(c, d, item.pointId, item.expected);
      const entryId = randomUUID();
      const files = item.files.map((f, i) => ({id: i ? randomUUID() : entryId, filename: f.filename}));
      const entry = {id: entryId, pointId: item.pointId, step: state.nextStep, at, actor: actor.name,
        measures: item.measures.trim(), completed: item.completed, result: item.result, remaining: item.remaining.trim(),
        bundleId, bundleSize: items.length, filename: files[0].filename, files};
      addEntry(registry.db, id, entry);
      files.forEach((f, i) => registry.db.prepare("INSERT INTO point_files VALUES(?,?,?,?)").run(f.id, entryId, f.filename, Buffer.from(item.files[i].fileBase64, "base64")));
      registry.db.prepare("DELETE FROM point_drafts WHERE document_id=? AND actor_id=? AND point_id=?").run(id, actor.id, item.pointId);
      registry.publish(entryDoc, "execution-response", {...entry, actorId: actor.id});
      ids.push(entryId);
    }
    return {id: ids[0], bundleId, ids};
  });
}
export function receiveDecision(registry, source, input) {
  if (![input.recipient, input.caseId, input.documentId, input.pointId].every(x => sizedText(x, 160)) ||
    !Number.isSafeInteger(input.version) || input.version < 1 ||
    !(input.expected === null || sizedText(input.expected, 280))) throw new ExecutionError("Проверьте адресата, пункт, редакцию и последнюю запись.");
  const row = registry.db.prepare(`SELECT d.id FROM documents d JOIN inspections c ON c.id=d.case_id
    WHERE c.source=? AND c.owner=? AND c.source_id=? AND d.source_id=? AND d.version=?`)
    .get(source, input.recipient ?? "", input.caseId ?? "", input.documentId ?? "", input.version ?? 0);
  if (!row) throw new ExecutionError("Адресат или редакция документа не найдены.", 404);
  return once(registry, row.id, "source:" + source, input.requestId, input, () => {
    if (!sizedText(input.actor, 255) || input.expected === undefined) throw new ExecutionError("Укажите автора и последнюю запись пункта.");
    const {c, d} = context(registry, input.recipient, row.id);
    const state = assertPointOpen(c, d, input.pointId, input.expected);
    validateDecision(state, input);
    const decision = {id: randomUUID(), at: new Date().toISOString(), pointId: input.pointId, step: state.nextStep,
      actor: input.actor, decision: input.decision, comment: input.comment.trim()};
    if (input.decision === "extend") Object.assign(decision, {previousDeadline: state.deadline, newDeadline: input.newDeadline});
    addEntry(registry.db, row.id, decision);
    return decision;
  });
}
