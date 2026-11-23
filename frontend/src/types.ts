export type Direction = "vga" | "sva" | "prof" | "sur" | "objections";
export type ActionType = "points" | "reply" | "decision";
export type ReplyStatus = "submitted" | "accepted" | "returned";
export type CaseStatus = "active" | "execution" | "closed";

export interface Profile {
  id: string;
  idType: "bin" | "iin";
  sector: "state" | "quasi" | "private";
  category: string | null;
  name: string;
  region: string | null;
  directions: Direction[];
  actor: string;
}

export interface Receipt {
  actor: string;
  at: string;
}

export interface Point {
  id: string;
  text: string;
  deadline: string;
}

export interface Attachment {
  id: string;
  filename: string;
  size: number;
}

export interface Reply {
  id: string;
  type: ActionType;
  pointId: string | null;
  decision: string | null;
  text: string;
  completed: string | null;
  actor: string;
  at: string;
  status: ReplyStatus;
  reviewReason: string | null;
  reviewedAt: string | null;
  attachments: Attachment[];
}

export interface DocumentAction {
  type: ActionType;
  deadline: string | null;
  options: string[];
  allowRefusal: boolean;
  pending: boolean;
}

export interface CabinetDocument {
  id: string;
  sourceId: string;
  version: number;
  kind: string;
  title: string;
  number: string;
  sentAt: string;
  points: Point[];
  action: DocumentAction | null;
  receipt: Receipt | null;
  replies: Reply[];
}

export interface Inspection {
  id: string;
  source: Direction;
  category: string | null;
  number: string;
  title: string;
  issuer: string;
  start: string;
  end: string | null;
  status: CaseStatus;
  documents: CabinetDocument[];
}

export interface Cabinet {
  profile: Profile;
  cases: Inspection[];
}

export interface Catalog {
  directions: Record<Direction, { short: string; name: string }>;
  sectors: Record<string, string>;
  professions: Record<string, string>;
  caseStatuses: Record<CaseStatus, string>;
  kinds: Record<Direction, Record<string, string>>;
  actions: Record<ActionType, string>;
  replyDecisions: Record<string, string>;
  decisions: Record<string, string>;
  replyStatuses: Record<ReplyStatus, string>;
}

export interface Methods {
  keycloak: boolean;
}

export interface FeedItem {
  id: string;
  event_type: string;
  sender: string;
  title: string;
  message: string;
  target_url: string;
  created_at: string;
  is_read: boolean;
}

export interface FeedPage {
  count: number;
  results: FeedItem[];
}

export interface Located {
  c: Inspection;
  d: CabinetDocument;
}
