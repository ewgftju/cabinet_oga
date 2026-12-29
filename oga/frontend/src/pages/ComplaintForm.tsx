import { useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import * as api from "../api";
import { Empty, Tag } from "../components/common";
import { ComplaintPreview } from "../components/ComplaintPaper";
import { Dialog, DialogHeader } from "../components/Dialog";
import { findDocument, latestVersions, useCabinet } from "../context";
import { dateText, filesFit, idLabel, localDay, newId } from "../format";
import type { Dict } from "../i18n";
import { Icon } from "../icons";
import type {
  ComplaintContent, ComplaintDraft, ComplaintKind, ComplaintLang, ComplaintPayload, ComplaintPoint, ComplaintTarget,
  FileRef, Located, Profile,
} from "../types";

interface GroundState {
  id: string;
  pointId: string;
  circumstances: string;
  /** Файлы, уже сохранённые в черновике. */
  saved: FileRef[];
  /** Файлы, выбранные после последнего сохранения. */
  files: File[];
}

interface FormState {
  id: string;
  lang: ComplaintLang;
  postalAddress: string;
  leader: string;
  leaderPosition: string;
  other: string;
  grounds: GroundState[];
}

type Field = "deadline" | "address" | "leader" | "leaderPosition" | "point" | "circumstances" | "files" | "evidence";
type Issue = { field: Field; index?: number };
type Tab = "edit" | "paper";

const HEAD_FIELDS: Field[] = ["address", "leader", "leaderPosition"];
const KINDS: ComplaintKind[] = ["result-act", "prescription"];

const emptyGround = (): GroundState => ({ id: newId(), pointId: "", circumstances: "", saved: [], files: [] });

const fromDraft = (draft: ComplaintDraft): FormState => ({
  id: draft.id,
  lang: draft.lang,
  postalAddress: draft.postalAddress,
  leader: draft.leader,
  leaderPosition: draft.leaderPosition,
  other: draft.other,
  grounds: draft.grounds.length
    ? draft.grounds.map((g) => ({ id: g.id, pointId: g.pointId, circumstances: g.circumstances, saved: g.files, files: [] }))
    : [emptyGround()],
});

/** Реквизиты обжалуемой версии документа для новой формы. */
function targetOf({ c, d }: Located): ComplaintTarget | null {
  const kind = KINDS.find((value) => value === d.kind);
  if (!kind || !d.complaint?.deadline) return null;
  return {
    kind, title: d.title, number: d.number, issuedOn: d.issuedOn ?? "", deadline: d.complaint.deadline,
    documentId: d.id, version: d.version, caseId: c.id, caseNumber: c.number, issuer: c.issuer,
    relatedAct: d.complaint.relatedAct,
  };
}

const allFiles = (form: FormState) => form.grounds.flatMap((g) => [...g.saved, ...g.files]);

/** Проверка перед подписанием: срок, реквизиты заявителя, пункты, доводы и ограничения по файлам. */
function validate(form: FormState, points: ComplaintPoint[], expired: boolean): Issue | null {
  if (expired) return { field: "deadline" };
  if (!form.postalAddress.trim()) return { field: "address" };
  if (!form.leader.trim()) return { field: "leader" };
  if (!form.leaderPosition.trim()) return { field: "leaderPosition" };
  const chosen = new Set<string>();
  for (const [index, ground] of form.grounds.entries()) {
    if (chosen.has(ground.pointId) || !points.some((p) => p.id === ground.pointId)) return { field: "point", index };
    if (!ground.circumstances.trim()) return { field: "circumstances", index };
    if (!ground.saved.length && !ground.files.length) return { field: "evidence", index };
    chosen.add(ground.pointId);
  }
  if (!chosen.size) return { field: "point", index: 0 };
  return filesFit(allFiles(form)) ? null : { field: "files" };
}

/** Форма жалобы на акт о результатах профилактического контроля или предписание: /checks/:id/complaint/:documentId. */
export function ComplaintFormPage() {
  const { id, documentId } = useParams();
  return <ComplaintFormGate key={documentId} caseId={id ?? ""} documentId={documentId ?? ""} />;
}

function ComplaintFormGate({ caseId, documentId }: { caseId: string; documentId: string }) {
  const { data, complaints, t } = useCabinet();
  const k = t.complaint;
  const found = findDocument(data, documentId);
  // Доступность решается при открытии: после сохранения и подачи списки обновляются, форма остаётся на месте
  const [entry] = useState((): { state: "failed" | "open" | "expired" | "unavailable"; draft?: ComplaintDraft } => {
    if (!complaints) return { state: "failed" };
    const located = found && found.c.id === caseId ? found : undefined;
    const draft = complaints.drafts.find((item) => item.target.documentId === documentId || item.documentId === documentId);
    if (located && draft) return { state: "open", draft };
    if (located && !located.latest && located.d.complaint?.available && targetOf(located)) return { state: "open" };
    const deadline = located?.d.complaint?.deadline;
    return { state: deadline && deadline < localDay() ? "expired" : "unavailable" };
  });
  if (entry.state === "failed") return <Empty title={k.readError} detail={k.unavailableHint} back />;
  if (entry.state === "expired") return <Empty title={k.unavailable} detail={k.issues.deadline} back />;
  const target = entry.state === "open" && found ? entry.draft?.target ?? targetOf(found) : null;
  if (!found || !target) return <Empty title={k.unavailable} detail={k.unavailableHint} back />;
  return <ComplaintForm item={found} initialTarget={target} draft={entry.draft} />;
}

function ComplaintForm({ item, initialTarget, draft }: { item: Located; initialTarget: ComplaintTarget; draft?: ComplaintDraft }) {
  const { data, open, notify, refresh, lang, t } = useCabinet();
  const k = t.complaint;
  const navigate = useNavigate();
  const profile = data.profile;
  const points = item.d.complaint?.points ?? [];
  const [form, setForm] = useState<FormState>(() => draft ? fromDraft(draft) : {
    id: newId(), lang, postalAddress: "", leader: "", leaderPosition: "", other: "", grounds: [emptyGround()],
  });
  const [revision, setRevision] = useState(draft?.revision ?? 0);
  const [target, setTarget] = useState(initialTarget);
  const [tab, setTab] = useState<Tab>("edit");
  const [issue, setIssue] = useState<Issue | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [pending, setPending] = useState<"draft" | "signature" | null>(null);
  const [signing, setSigning] = useState(false);
  const [lapsed, setLapsed] = useState(false);
  const sending = useRef(false);
  // Названия пунктов и реквизиты на языке жалобы, если он отличается от языка интерфейса
  const [translated, setTranslated] = useState<{ lang: ComplaintLang; points: ComplaintPoint[]; target: ComplaintTarget | null; profile: Profile } | null>(null);

  const documentId = target.documentId;
  useEffect(() => {
    if (form.lang === lang) return;
    let alive = true;
    const wanted = form.lang;
    api.cabinet(wanted).then((raw) => {
      const other = findDocument(latestVersions(raw), documentId);
      if (alive && other) {
        setTranslated({ lang: wanted, points: other.d.complaint?.points ?? [], target: targetOf(other), profile: raw.profile });
      }
    }, () => undefined);
    return () => {
      alive = false;
    };
  }, [form.lang, lang, documentId]);

  const caseUrl = `/checks/${target.caseId}`;
  const busy = pending !== null;
  const expired = lapsed || target.deadline < localDay();
  const message = failure ?? (issue && issue.index === undefined && !HEAD_FIELDS.includes(issue.field) ? k.issues[issue.field] : null);

  function patch(change: Partial<FormState>) {
    setForm((current) => ({ ...current, ...change }));
    setIssue(null);
    setFailure(null);
  }

  function patchGround(groundId: string, change: Partial<GroundState>) {
    patch({ grounds: form.grounds.map((g) => (g.id === groundId ? { ...g, ...change } : g)) });
  }

  function addFiles(groundId: string, picked: File[]) {
    const index = form.grounds.findIndex((g) => g.id === groundId);
    const present = form.grounds[index].files;
    const fresh = picked.filter((file) =>
      !present.some((f) => f.name === file.name && f.size === file.size && f.lastModified === file.lastModified));
    if (!filesFit([...allFiles(form), ...fresh])) {
      setIssue({ field: "files", index });
      return;
    }
    patchGround(groundId, { files: [...present, ...fresh] });
  }

  function select(next: Tab, scroll = false) {
    setTab(next);
    if (scroll) document.getElementById("complaint-tabs")?.scrollIntoView({ block: "start" });
  }

  function tabKey(event: KeyboardEvent<HTMLElement>) {
    if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const next: Tab = event.key === "Home" ? "edit" : event.key === "End" || tab === "edit" ? "paper" : "edit";
    select(next);
    document.getElementById(`complaint-tab-${next}`)?.focus();
  }

  /** Показать ошибку в электронной форме и перевести фокус на поле, где нужно исправление. */
  function reveal(found: Issue) {
    setIssue(found);
    setTab("edit");
    const ground = found.index === undefined ? undefined : form.grounds[found.index];
    const focusId = HEAD_FIELDS.includes(found.field) ? `complaint-${found.field}`
      : ground ? `complaint-${found.field}-${ground.id}` : "complaint-form-error";
    window.requestAnimationFrame(() => document.getElementById(focusId)?.focus());
  }

  function startSigning(event: FormEvent) {
    event.preventDefault();
    if (sending.current || signing) return;
    const found = validate(form, points, expired);
    if (found) return reveal(found);
    setIssue(null);
    setFailure(null);
    setSigning(true);
  }

  function payload(): [ComplaintPayload, Map<string, File[]>] {
    const files = new Map<string, File[]>();
    for (const ground of form.grounds) if (ground.files.length) files.set(ground.id, ground.files);
    return [{
      id: form.id, revision, lang: form.lang,
      postalAddress: form.postalAddress.trim(), leader: form.leader.trim(), leaderPosition: form.leaderPosition.trim(),
      other: form.other.trim(),
      grounds: form.grounds.map((g) => ({
        id: g.id, pointId: g.pointId, circumstances: g.circumstances.trim(), keep: g.saved.map((file) => file.id),
      })),
    }, files];
  }

  async function send(action: "draft" | "signature") {
    if (sending.current) return;
    sending.current = true;
    setPending(action);
    setFailure(null);
    const [body, files] = payload();
    try {
      if (action === "draft") {
        const { draft: saved } = await api.saveComplaintDraft(documentId, body, files);
        // Состояние формы — ответ сервера: новая редакция и сохранённые файлы вместо выбранных
        setForm(fromDraft(saved));
        setRevision(saved.revision);
        setTarget(saved.target);
        notify(k.draftSaved);
        refresh().catch((e: Error) => notify(e.message));
      } else {
        const { complaint } = await api.submitComplaint(documentId, body, files);
        await refresh().catch(() => undefined);
        navigate(`/complaints/${complaint.id}`, { replace: true });
      }
    } catch (e) {
      const error = e as api.ApiError;
      const known: Record<string, string> = {
        complaint_deadline: k.issues.deadline, draft_conflict: k.draftConflict, already_submitted: k.alreadySubmitted,
      };
      const fields: Record<string, Field> = {
        complaint_address: "address", complaint_leader: "leader", complaint_leader_position: "leaderPosition",
      };
      if (error.code === "complaint_deadline") setLapsed(true);
      if (error.code === "already_submitted") refresh().catch(() => undefined);
      if (fields[error.code]) reveal({ field: fields[error.code] });
      else {
        setFailure(known[error.code] ?? (error.message || k.storageError));
        window.requestAnimationFrame(() => document.getElementById("complaint-form-error")?.focus());
      }
    } finally {
      sending.current = false;
      setPending(null);
    }
  }

  const source = translated?.lang === form.lang ? translated : null;
  const paperPoints = source?.points.length ? source.points : points;
  const applicant = source?.profile ?? profile;
  const content: ComplaintContent = {
    lang: form.lang,
    target: source?.target ? { ...target, title: source.target.title, issuer: source.target.issuer } : target,
    applicant: { id: applicant.id, idType: applicant.idType, name: applicant.name },
    postalAddress: form.postalAddress.trim(),
    leader: form.leader.trim(),
    leaderPosition: form.leaderPosition.trim(),
    other: form.other.trim(),
    grounds: form.grounds.map((g) => ({
      point: paperPoints.find((p) => p.id === g.pointId) ?? null,
      circumstances: g.circumstances.trim(),
      attachments: [...g.saved, ...g.files.map((file, index) => ({ id: `${g.id}:${index}`, filename: file.name, size: file.size }))],
    })),
  };

  return (
    <div className="complaint-page">
      <div className="complaint-screen">
        <div className="detail-top">
          <Tag source={item.c.source} />
          <b>{target.caseNumber}</b>
          {revision > 0 && <span className="tag status execution"><span />{k.draft}</span>}
          <Link className="complaint-back text-button reply-link" to={caseUrl}><Icon name="back" size={14} />{k.backToCase}</Link>
        </div>
        <div className="page-heading detail-heading complaint-heading">
          <h2>{k.headings[target.kind]}</h2>
          <button className="button outline" type="button" onClick={() => open({ kind: "document", id: documentId })}>
            <Icon name="file" size={16} />{k.openPdf}
          </button>
        </div>
        <dl className="facts">
          <div><dt>{k.document}</dt><dd>{k.documentNumber(target.number, target.issuedOn ? dateText(target.issuedOn, lang) : "—")}</dd></div>
          <div><dt>{k.issuer}</dt><dd>{target.issuer}</dd></div>
          <div><dt>{k.deadline}</dt><dd>{dateText(target.deadline, lang)}</dd></div>
          <div>
            <dt><label htmlFor="complaint-language">{k.language}</label></dt>
            <dd>
              <select id="complaint-language" value={form.lang} disabled={busy}
                onChange={(e) => patch({ lang: e.target.value === "kk" ? "kk" : "ru" })}>
                <option value="ru" lang="ru">Русский</option>
                <option value="kk" lang="kk">Қазақша</option>
              </select>
            </dd>
          </div>
        </dl>
        <nav id="complaint-tabs" className="case-tabs" role="tablist" aria-label={k.sections} onKeyDown={tabKey}>
          <button id="complaint-tab-edit" type="button" role="tab" aria-selected={tab === "edit"} tabIndex={tab === "edit" ? 0 : -1}
            aria-controls="complaint-edit-panel" onClick={() => select("edit")}>{k.electronic}</button>
          <button id="complaint-tab-paper" type="button" role="tab" aria-selected={tab === "paper"} tabIndex={tab === "paper" ? 0 : -1}
            aria-controls="complaint-paper-panel" onClick={() => select("paper")}>{k.paper}</button>
        </nav>
      </div>
      <form onSubmit={startSigning} noValidate>
        {tab === "edit" ? (
          <div id="complaint-edit-panel" role="tabpanel" aria-labelledby="complaint-tab-edit" className="complaint-screen">
            <fieldset className="complaint-fields" disabled={busy}>
              <section className="panel">
                <div className="panel-heading"><h2>{k.applicant}</h2></div>
                <dl className="profile-fields">
                  <div><dt>{k.name}</dt><dd>{profile.name}</dd></div>
                  <div><dt>{idLabel(profile, lang)}</dt><dd>{profile.id}</dd></div>
                </dl>
                <div className="profile-fields">
                  <label className="form-field complaint-address">
                    <span>{k.address}<b aria-hidden="true">*</b></span>
                    <input id="complaint-address" value={form.postalAddress} onChange={(e) => patch({ postalAddress: e.target.value })}
                      autoComplete="street-address" placeholder={k.addressHint} maxLength={400} required
                      aria-invalid={issue?.field === "address"} />
                    {issue?.field === "address" && <small className="complaint-error">{k.issues.address}</small>}
                  </label>
                  <label className="form-field">
                    <span>{k.leader}<b aria-hidden="true">*</b></span>
                    <input id="complaint-leader" value={form.leader} onChange={(e) => patch({ leader: e.target.value })}
                      maxLength={200} required aria-invalid={issue?.field === "leader"} />
                    {issue?.field === "leader" && <small className="complaint-error">{k.issues.leader}</small>}
                  </label>
                  <label className="form-field">
                    <span>{k.leaderPosition}<b aria-hidden="true">*</b></span>
                    <input id="complaint-leaderPosition" value={form.leaderPosition} onChange={(e) => patch({ leaderPosition: e.target.value })}
                      maxLength={200} required aria-invalid={issue?.field === "leaderPosition"} />
                    {issue?.field === "leaderPosition" && <small className="complaint-error">{k.issues.leaderPosition}</small>}
                  </label>
                </div>
              </section>
              <section className="panel">
                <div className="panel-heading">
                  <h2>{k.grounds}</h2>
                  <button className="button primary" type="button" disabled={form.grounds.length >= points.length}
                    onClick={() => patch({ grounds: [...form.grounds, emptyGround()] })}>
                    <Icon name="add" size={16} />{k.addPoint}
                  </button>
                </div>
                <div className="execution-points complaint-grounds">
                  {form.grounds.map((ground, index) => (
                    <GroundFields
                      key={ground.id}
                      ground={ground}
                      points={points}
                      targetKind={target.kind}
                      k={k}
                      taken={form.grounds.filter((g) => g.id !== ground.id).map((g) => g.pointId)}
                      issue={issue?.index === index ? issue.field : undefined}
                      patch={(change) => patchGround(ground.id, change)}
                      addFiles={(files) => addFiles(ground.id, files)}
                      remove={form.grounds.length > 1 ? () => patch({ grounds: form.grounds.filter((g) => g.id !== ground.id) }) : undefined}
                    />
                  ))}
                </div>
              </section>
              <section className="panel">
                <div className="panel-heading">
                  <h2 id="complaint-other-title">{k.other}</h2>
                  <small id="complaint-other-hint">{k.ifAvailable}</small>
                </div>
                <div className="profile-fields complaint-other">
                  <div className="form-field">
                    <textarea aria-labelledby="complaint-other-title" aria-describedby="complaint-other-hint" rows={3}
                      value={form.other} onChange={(e) => patch({ other: e.target.value })} maxLength={8000} />
                  </div>
                </div>
              </section>
            </fieldset>
          </div>
        ) : (
          <div id="complaint-paper-panel" role="tabpanel" aria-labelledby="complaint-tab-paper">
            <ComplaintPreview content={content} />
          </div>
        )}
        <div className="panel complaint-screen">
          {message && <p className="form-error" id="complaint-form-error" role="alert" tabIndex={-1}>{message}</p>}
          <div className="panel-heading complaint-submit">
            <small className={"inline" + (expired ? " complaint-error" : "")} role={expired ? "status" : undefined}>
              <Icon name="info" size={16} />{expired ? k.issues.deadline : k.submitNote}
            </small>
            <div className="actions">
              <Link className="button outline" to={caseUrl}>{t.cancel}</Link>
              <button className="button outline" type="button" disabled={busy} onClick={() => send("draft")}>
                {pending === "draft" ? k.savingDraft : k.saveDraft}
              </button>
              {tab === "edit" && (
                <button className="button outline" type="button" onClick={() => select("paper", true)}>{k.paper}</button>
              )}
              <button type="submit" className="button primary" disabled={busy || expired}>
                <Icon name="send" size={16} />{pending === "signature" ? k.signing : k.signAndSubmit}
              </button>
            </div>
          </div>
        </div>
      </form>
      {signing && (
        <Dialog className="response-modal complaint-screen" onClose={() => setSigning(false)}>
          <DialogHeader title={k.signatureTitle} onClose={() => setSigning(false)} />
          <div className="response-body">
            <form onSubmit={(event) => { event.preventDefault(); setSigning(false); send("signature"); }}>
              <p>{k.signatureText}</p>
              <div className="actions">
                <button type="button" className="button outline" onClick={() => setSigning(false)}>{t.cancel}</button>
                <button type="submit" className="button primary">{k.sign}</button>
              </div>
            </form>
          </div>
        </Dialog>
      )}
    </div>
  );
}

function GroundFields({ ground, points, taken, targetKind, k, issue, patch, addFiles, remove }: {
  ground: GroundState;
  points: ComplaintPoint[];
  /** Пункты, уже выбранные в других блоках: повторный выбор блокируется. */
  taken: string[];
  targetKind: ComplaintKind;
  k: Dict["complaint"];
  issue?: Field;
  patch: (change: Partial<GroundState>) => void;
  addFiles: (files: File[]) => void;
  remove?: () => void;
}) {
  const point = points.find((p) => p.id === ground.pointId);
  const option = (p: ComplaintPoint) => (
    <option key={p.id} value={p.id} disabled={taken.includes(p.id)}>{k.pointLabel(p)}{p.title ? ` — ${p.title}` : ""}</option>
  );
  return (
    <div className="execution-form complaint-ground">
      <div className="complaint-ground-choice wide">
        <label className="form-field">
          <span>{k.point}<b aria-hidden="true">*</b></span>
          <select id={`complaint-point-${ground.id}`} value={ground.pointId} onChange={(e) => patch({ pointId: e.target.value })}
            required aria-invalid={issue === "point"}>
            <option value="" disabled>{k.choose}</option>
            {targetKind === "result-act" ? (
              <>
                <optgroup label={k.actPoints}>{points.filter((p) => p.kind === "act-point").map(option)}</optgroup>
                {points.some((p) => p.kind === "violation") && (
                  <optgroup label={k.violations}>{points.filter((p) => p.kind === "violation").map(option)}</optgroup>
                )}
              </>
            ) : points.map(option)}
          </select>
          {issue === "point" && <small className="complaint-error">{k.issues.point}</small>}
        </label>
        {remove && (
          <button type="button" className="iconbtn" aria-label={k.removePoint} title={k.removePoint} onClick={remove}>
            <Icon name="close" size={16} />
          </button>
        )}
      </div>
      {point?.detail && <p className="point-context complaint-ground-detail wide">{point.detail}</p>}
      <label className="form-field wide">
        <span>{k.circumstances}<b aria-hidden="true">*</b></span>
        <textarea id={`complaint-circumstances-${ground.id}`} rows={4} value={ground.circumstances}
          onChange={(e) => patch({ circumstances: e.target.value })} placeholder={k.circumstancesHint} maxLength={8000}
          required aria-invalid={issue === "circumstances"} />
        {issue === "circumstances" && <small className="complaint-error">{k.issues.circumstances}</small>}
      </label>
      <div className="form-field complaint-attachments wide">
        <span>{k.attachments}<b aria-hidden="true">*</b></span>
        <label className="button outline complaint-file-picker">
          <Icon name="attachment" size={16} />{k.attach}
          <input type="file" id={`complaint-files-${ground.id}`} aria-label={k.attach} multiple
            onChange={(e) => { addFiles(Array.from(e.currentTarget.files ?? [])); e.currentTarget.value = ""; }} />
        </label>
        {issue === "files" && <small className="complaint-error">{k.issues.files}</small>}
        {issue === "evidence" && <small className="complaint-error">{k.issues.evidence}</small>}
        {ground.saved.length + ground.files.length > 0 && (
          <ul className="reply-files complaint-files">
            {ground.saved.map((file) => (
              <li className="reply-status" key={file.id}>
                <Icon name="attachment" size={14} />
                <a href={api.complaintFileUrl(file.id)} download={file.filename}>{file.filename}</a>
                <button type="button" className="iconbtn" title={k.removeFile} aria-label={`${k.removeFile} ${file.filename}`}
                  onClick={() => patch({ saved: ground.saved.filter((f) => f.id !== file.id) })}>
                  <Icon name="close" size={14} />
                </button>
              </li>
            ))}
            {ground.files.map((file, index) => (
              <li className="reply-status" key={`${file.name}-${file.lastModified}-${index}`}>
                <Icon name="attachment" size={14} />
                <span>{file.name}</span>
                <button type="button" className="iconbtn" title={k.removeFile} aria-label={`${k.removeFile} ${file.name}`}
                  onClick={() => patch({ files: ground.files.filter((_, i) => i !== index) })}>
                  <Icon name="close" size={14} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
