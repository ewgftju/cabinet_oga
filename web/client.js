import { assertPointOpen, assertCanReply, draftReady, validateBundle, validateDecision, validateItem } from "./execution.js";

let runtime, fixtures, db;
const profileKey = "saq.oga.demo.profile";
export let isDemo = false;
export let demoProfiles = [];

async function request(path, options) {
  const res = await fetch(path, {
    credentials: "same-origin",
    ...options
  });
  if (!res.ok) {
    const problem = await res.json().catch(() => ({}));
    throw Error(problem.error || "Не удалось загрузить данные. Попробуйте ещё раз.");
  }
  return res;
}
const post = (path, data) => request(path, {
  method: "POST",
  headers: {
    "Content-Type": "application/json"
  },
  body: JSON.stringify(data)
}).then(r => r.json());

function storage() {
  if (!db) db = new Promise((resolve, reject) => {
    const req = indexedDB.open("saq-oga-demo-v1", 2);
    req.onupgradeneeded = ({oldVersion}) => {
      if (oldVersion < 1) {
        req.result.createObjectStore("receipts");
        req.result.createObjectStore("responses", {keyPath: "id"});
      }
      req.result.createObjectStore("work", {keyPath: "id"});
      req.result.createObjectStore("files", {keyPath: "id"});
      req.result.createObjectStore("drafts");
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(Error("Браузер не разрешил сохранить данные демонстрационного кабинета."));
  });
  return db;
}
async function transaction(name, mode, work) {
  const store = await storage();
  return new Promise((resolve, reject) => {
    const tx = store.transaction(name, mode);
    const result = work(tx.objectStore(name));
    tx.oncomplete = () => resolve(result?.result);
    tx.onerror = tx.onabort = () => reject(Error(
      "Данные не сохранены. Проверьте доступное место в браузере."));
  });
}

let active;
export async function initialize() {
  runtime = await (await request("/runtime.json")).json();
  if (runtime.mode !== "demo" && runtime.mode !== "live") throw Error("Неизвестный режим кабинета.");
  isDemo = runtime.mode === "demo";
  if (isDemo) {
    fixtures = await (await request("/demo.json")).json();
    demoProfiles = fixtures.profiles;
    let selected;
    try {
      selected = sessionStorage.getItem(profileKey);
    } catch {}
    const requestedProfile = new URLSearchParams(location.hash.split("?")[1]).get("demoObject");
    const target = demoProfiles.find(p => p.id === requestedProfile) || demoProfiles.find(p => p.id === selected) || demoProfiles[0];
    switchProfile(target.id);
  }
  return loadCabinet();
}
export function switchProfile(id) {
  const profile = isDemo && demoProfiles.find(p => p.id === id);
  if (!profile) throw Error("Карточка объекта не найдена.");
  active = profile;
  try {
    sessionStorage.setItem(profileKey, id);
  } catch {}
}
export async function loadCabinet() {
  if (!isDemo) return (await request("/api/cabinet")).json();
  const profile = active;
  const cases = structuredClone(fixtures.cases.filter(c => c.owner === profile.id));
  const [entries, responses, documents] = await Promise.all([
    transaction("receipts", "readonly", s => s.getAll()),
    transaction("responses", "readonly", s => s.getAll()),
    transaction("work", "readonly", s => s.getAll()),
  ]);
  const receipts = new Map(entries.filter(r => r.owner === profile.id).map(r => [r.doc, r.receipt]));
  const grouped = new Map();
  for (const {
      fileBase64,
      owner,
      doc,
      ...response
    }
    of responses) {
    if (owner !== profile.id) continue;
    if (!grouped.has(doc)) grouped.set(doc, []);
    grouped.get(doc).push(response);
  }
  const work = new Map(documents.filter(x => x.owner === profile.id).map(x => [x.doc, x]));
  for (const c of cases)
    for (const d of c.documents) {
      d.receipt = receipts.get(d.id) || d.receipt;
      const saved = work.get(d.id);
      d.responses = [...(grouped.get(d.id) || []), ...(saved?.responses || [])];
      d.decisions = saved?.decisions || [];
      d.drafts = saved?.drafts || [];
    }
  return {
    profile,
    cases
  };
}

function demoDoc(id) {
  for (const c of fixtures.cases)
    if (c.owner === active.id) {
      const d = c.documents.find(d => d.id === id);
      if (d) return d;
    }
  throw Error("Документ не найден в кабинете объекта.");
}
export async function pdf(id) {
  if (isDemo) demoDoc(id);
  const res = await request(isDemo ? "/prints/" + encodeURIComponent(id) + ".pdf" : "/api/documents/" +
    encodeURIComponent(id) + "/pdf");
  if (!res.headers.get("content-type")?.includes("application/pdf")) throw Error(
    "Печатная форма недоступна.");
  const blob = await res.blob();
  if ((await blob.slice(0, 5).text()) !== "%PDF-") throw Error("Печатная форма повреждена.");
  return URL.createObjectURL(blob);
}
export async function acknowledge(id) {
  if (!isDemo) return post("/api/documents/" + encodeURIComponent(id) + "/acknowledge", {});
  const d = demoDoc(id);
  if (d.receipt) return d.receipt;
  const owner = active.id,
    key = owner + "/" + id;
  const receipt = {
    actor: active.actor,
    at: new Date().toISOString()
  };
  await transaction("receipts", "readwrite", s => {
    const req = s.get(key);
    req.onsuccess = () => {
      if (!req.result) s.add({
        owner,
        doc: id,
        receipt
      }, key);
    };
  });
  return (await transaction("receipts", "readonly", s => s.get(key))).receipt;
}
export async function responseFile(id) {
  if (!isDemo) return "/api/attachments/" + encodeURIComponent(id);
  const r = await transaction("files", "readonly", s => s.get(id)) || await transaction("responses", "readonly", s => s.get(id));
  if (!r || r.owner !== active.id) throw Error("Вложение не найдено.");
  const raw = Uint8Array.from(atob(r.fileBase64), c => c.charCodeAt(0));
  return URL.createObjectURL(new Blob([raw], {
    type: "application/octet-stream"
  }));
}

const documentPath = id => "/api/documents/" + encodeURIComponent(id);

// One IndexedDB transaction serializes changes from all tabs, including attachments and drafts.
async function changeDemo(id, change) {
  const profile = active;
  const original = demoDoc(id);
  const c = fixtures.cases.find(c => c.owner === profile.id && c.documents.some(d => d.id === id));
  const key = profile.id + "/" + id;
  const database = await storage();
  return new Promise((resolve, reject) => {
    const tx = database.transaction(["work", "responses", "receipts", "files", "drafts"], "readwrite");
    const work = tx.objectStore("work"), legacy = tx.objectStore("responses");
    const record = work.get(key), receipt = tx.objectStore("receipts").get(key), old = legacy.getAll();
    let result, failure;
    old.onsuccess = () => {
      try {
        const saved = record.result || {id: key, owner: profile.id, doc: id, responses: [], decisions: [], drafts: [], requests: []};
        const prior = old.result.filter(r => r.owner === profile.id && r.doc === id);
        const d = {...original, receipt: receipt.result?.receipt || original.receipt,
          responses: [...prior, ...saved.responses], decisions: saved.decisions};
        result = change({c, d, saved, tx, prior, profile, key});
        work.put(saved);
      } catch (error) { failure = error; tx.abort(); }
    };
    tx.oncomplete = () => resolve(result);
    tx.onerror = tx.onabort = () => reject(failure || Error("Не удалось сохранить изменения в браузере."));
  });
}
export async function getDraft(id, pointId) {
  if (!isDemo) return (await request(documentPath(id) + "/drafts?point=" + encodeURIComponent(pointId))).json();
  demoDoc(id);
  return transaction("drafts", "readonly", s => s.get([active.id, id, pointId]));
}
export async function saveDraft(id, item) {
  if (!isDemo) return post(documentPath(id) + "/drafts", item);
  validateItem(item, true);
  const ready = draftReady(item);
  return changeDemo(id, ({c, d, saved, tx, profile}) => {
    assertCanReply(c, d, item.pointId, item.expected);
    saved.drafts = saved.drafts.filter(x => x.pointId !== item.pointId);
    saved.drafts.push({pointId: item.pointId, expected: item.expected, ready});
    tx.objectStore("drafts").put(item, [profile.id, id, item.pointId]);
  });
}
export async function sendBundle(id, requestId, items) {
  if (!isDemo) return post(documentPath(id) + "/submissions", {requestId, items});
  validateBundle(items);
  const digestBytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(JSON.stringify(items)));
  const digest = Array.from(new Uint8Array(digestBytes)).join(",");
  return changeDemo(id, ({c, d, saved, tx, profile}) => {
    const prior = saved.requests.find(x => x.id === requestId);
    if (prior) {
      if (prior.digest !== digest) throw Error("Содержимое повторной отправки изменилось.");
      return prior.id;
    }
    const at = new Date().toISOString();
    for (const item of items) {
      const state = assertCanReply(c, d, item.pointId, item.expected);
      const files = item.files.map(f => {
        const fileId = crypto.randomUUID();
        tx.objectStore("files").put({...f, id: fileId, owner: profile.id});
        return {id: fileId, filename: f.filename};
      });
      saved.responses.push({id: crypto.randomUUID(), step: state.nextStep, pointId: item.pointId,
        measures: item.measures.trim(), remaining: item.remaining.trim(), completed: item.completed,
        result: item.result, files, at, actor: profile.actor, bundleId: requestId, bundleSize: items.length});
      saved.drafts = saved.drafts.filter(draft => draft.pointId !== item.pointId);
      tx.objectStore("drafts").delete([profile.id, id, item.pointId]);
    }
    saved.requests.push({id: requestId, digest});
    return requestId;
  });
}
export async function demoDecision(id, input) {
  if (!isDemo) throw Error("Решение принимает проверяющий в исходном модуле.");
  return changeDemo(id, ({c, d, saved}) => {
    const state = assertPointOpen(c, d, input.pointId, input.expected);
    validateDecision(state, input);
    const entry = {id: crypto.randomUUID(), at: new Date().toISOString(), actor: "Аскар Нуров",
      step: state.nextStep, pointId: input.pointId, decision: input.decision, comment: input.comment.trim()};
    if (input.decision === "extend") Object.assign(entry, {previousDeadline: state.deadline, newDeadline: input.newDeadline});
    saved.decisions.push(entry);
  });
}
export async function resetDemoDocument(id) {
  if (!isDemo) throw Error("Повтор доступен только на демонстрационном стенде.");
  return changeDemo(id, ({saved, tx, prior, profile, key}) => {
    for (const r of saved.responses) for (const f of r.files) tx.objectStore("files").delete(f.id);
    for (const draft of saved.drafts) tx.objectStore("drafts").delete([profile.id, id, draft.pointId]);
    for (const r of prior) tx.objectStore("responses").delete(r.id);
    tx.objectStore("receipts").delete(key);
    Object.assign(saved, {responses: [], decisions: [], drafts: [], requests: []});
  });
}
