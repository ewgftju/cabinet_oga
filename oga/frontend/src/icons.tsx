import {
  Activity, ArrowRight, Bell, Building, Building2, Calendar, Check, CheckCheck, ChevronDown, ChevronLeft, ChevronRight,
  CircleCheck, Clock, Download, ExternalLink, FileText, FolderOpen, Inbox, Info, LogOut, MapPin, Menu, RefreshCw, Reply,
  Paperclip, Plus, Printer, Search, Send, SlidersHorizontal, User, X,
} from "lucide-react";

// Прежние имена значков кабинета → значки Lucide, как в ЭВГА.
const symbols = {
  folders: FolderOpen,
  inbox: Inbox,
  building: Building2,
  city: Building,
  menu: Menu,
  back: ChevronLeft,
  next: ChevronRight,
  down: ChevronDown,
  arrow: ArrowRight,
  external: ExternalLink,
  search: Search,
  calendar: Calendar,
  clock: Clock,
  check: Check,
  checkCircle: CircleCheck,
  file: FileText,
  pin: MapPin,
  person: User,
  download: Download,
  close: X,
  reply: Reply,
  sliders: SlidersHorizontal,
  active: Activity,
  info: Info,
  logout: LogOut,
  bell: Bell,
  refresh: RefreshCw,
  checks: CheckCheck,
  send: Send,
  add: Plus,
  attachment: Paperclip,
  print: Printer,
};

export type IconName = keyof typeof symbols;

export function Icon({ name, size = 18, className }: { name: IconName; size?: number; className?: string }) {
  const Symbol = symbols[name];
  return <Symbol className={className} size={size} strokeWidth={1.75} aria-hidden="true" />;
}
