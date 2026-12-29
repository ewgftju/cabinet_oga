import { Link, useSearchParams } from "react-router-dom";
import { DocLine, Empty } from "../components/common";
import { canRespond, isPending, needsReceipt, useCabinet } from "../context";
import type { Located } from "../types";

export function Inbox() {
  const { data, t } = useCabinet();
  const [params] = useSearchParams();
  // Документы по рассмотрению жалоб тоже входящие: их строки ведут в карточку жалобы
  const all: Located[] = data.cases
    .flatMap((c) => c.documents.map((d) => ({ c, d })))
    .sort((a, b) => b.d.sentAt.localeCompare(a.d.sentAt) || b.d.version - a.d.version);
  const views = [
    { key: "all", label: t.filterAll, docs: all },
    { key: "pending", label: t.filterPending, docs: all.filter(needsReceipt) },
    { key: "acknowledged", label: t.filterRead, docs: all.filter(({ d }) => d.receipt) },
  ];
  // «Для ответа» — если хотя бы один модуль ждёт от объекта ответа по документу
  if (all.some(canRespond)) views.push({ key: "reply", label: t.filterReply, docs: all.filter(isPending) });
  const current = views.find((view) => view.key === params.get("filter")) || views[0];
  return (
    <>
      <section className="panel">
        <nav className="inbox-filters" aria-label={t.inboxFilters}>
          {views.map((view) => (
            <Link key={view.key} to={view.key === "all" ? "/inbox" : "/inbox?filter=" + view.key}
              aria-current={view === current ? "page" : undefined}>
              {view.label} <span>{view.docs.length}</span>
            </Link>
          ))}
        </nav>
        {current.docs.length ? current.docs.map((item) => <DocLine key={item.d.id} item={item} showCase />)
          : all.length ? <Empty title={t.filterEmpty} detail={t.filterEmptyHint} />
          : <Empty title={t.inboxEmpty} detail={t.inboxEmptyHint} />}
      </section>
    </>
  );
}
