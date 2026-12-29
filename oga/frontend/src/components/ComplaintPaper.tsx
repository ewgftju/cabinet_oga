import type { ReactNode } from "react";
import * as api from "../api";
import { useCabinet } from "../context";
import { dateText, idLabel, stampText } from "../format";
import { dictionaries } from "../i18n";
import { Icon } from "../icons";
import type { ComplaintContent, SubmittedComplaint } from "../types";

/** Печатная форма жалобы по макетам постановки. Язык формы — язык жалобы, а не интерфейса.
 *  До подачи номер и дата жалобы выводятся незаполненными реквизитами. */
export function ComplaintPaper({ content, submitted }: { content: ComplaintContent; submitted?: SubmittedComplaint }) {
  const { lang, applicant, target, grounds, postalAddress, leader, leaderPosition, other } = content;
  const k = dictionaries[lang].complaint;
  const filedOn = submitted ? dateText(submitted.submittedAt, lang) : "________";
  const requisites = k.documentNumber(target.number, target.issuedOn ? dateText(target.issuedOn, lang) : "________");
  const subject = lang === "kk" ? `${requisites} ${k.documentSubject[target.kind]}` : `${k.documentSubject[target.kind]} ${requisites}`;
  return (
    <article className="complaint-paper" lang={lang}>
      <header className="complaint-letter-header"><p><strong>{k.letterTo}</strong></p></header>
      <h2>{k.reportNumber(submitted?.number || "________", filedOn)}</h2>
      <p className="complaint-paper-subject">{subject}</p>
      {target.relatedAct && (
        <p className="complaint-paper-related">
          {k.linkedAct}{" "}
          {k.documentNumber(target.relatedAct.number, target.relatedAct.issuedOn ? dateText(target.relatedAct.issuedOn, lang) : "________")}
        </p>
      )}
      <section>
        <h3>1. {k.printApplicant}</h3>
        <p>{applicant.name}, {idLabel(applicant, lang)}: {applicant.id}, {k.address}: {postalAddress || "—"}</p>
      </section>
      <section>
        <h3>2. {k.printRecipient}</h3>
        <p>{k.commission}</p>
      </section>
      <section>
        <h3>3. {k.printIssuer}</h3>
        <p>{target.issuer}</p>
      </section>
      <section>
        <h3>4. {k.grounds}</h3>
        {grounds.map(({ point, circumstances, attachments }, index) => (
          <div className="complaint-paper-ground" key={point?.id ?? index}>
            <h4>{point ? k.pointLabel(point) : k.point}{point?.title && ` — ${point.title}`}</h4>
            <p className="complaint-paper-text">{circumstances || "—"}</p>
            <p className="complaint-paper-attachment-title"><strong>{k.attachments}:</strong></p>
            {attachments.length ? (
              <ul>
                {attachments.map((file) => (
                  <li key={file.id}>
                    {submitted ? <a href={api.complaintFileUrl(file.id)} download={file.filename}>{file.filename}</a> : file.filename}
                  </li>
                ))}
              </ul>
            ) : <p>—</p>}
          </div>
        ))}
      </section>
      {other.trim() && (
        <section>
          <h3>5. {k.other}</h3>
          <p className="complaint-paper-text">{other}</p>
        </section>
      )}
      <footer className="complaint-paper-signature">
        <strong>{leaderPosition || "____________________"}</strong>
        <strong>{leader || "____________________"}</strong>
        {submitted?.signature && (
          <p>{k.signed} · {submitted.signature.actor} · {stampText(submitted.signature.at, lang)}</p>
        )}
      </footer>
    </article>
  );
}

/** Вкладка «Печатная форма»: бумага и «Печать / PDF». В печать уходит только сама форма. */
export function ComplaintPreview({ content, submitted, actions }:
  { content: ComplaintContent; submitted?: SubmittedComplaint; actions?: ReactNode }) {
  const { t } = useCabinet();
  return (
    <section className="panel complaint-preview">
      <div className="panel-heading complaint-screen complaint-preview-heading">
        <h2>{t.complaint.paper}</h2>
        <div className="actions">
          {actions}
          <button className="button outline" type="button" onClick={() => window.print()}>
            <Icon name="print" size={16} />{t.complaint.print}
          </button>
        </div>
      </div>
      <div className="pdf-pane complaint-print-area">
        <ComplaintPaper content={content} submitted={submitted} />
      </div>
    </section>
  );
}
