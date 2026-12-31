import { useFlag } from "@/lib/use-flag";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { errorText } from "@/lib/error-text";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Archive,
  Ban,
  Bell,
  BellOff,
  Check,
  CheckCheck,
  ChevronLeft,
  ExternalLink,
  Flag,
  HandCoins,
  ImageIcon,
  ImagePlus,
  Mail,
  Plus,
  MapPin,
  MessageSquareText,
  MoreVertical,
  Paperclip,
  Pencil,
  Pin,
  PinOff,
  Send,
  ShieldAlert,
  ShieldCheck,
  Search,
  Trash2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import {
  archiveConversation,
  deleteConversation,
  deleteMessage,
  editMessage,
  getThread,
  loadAroundMessage,
  loadOlderMessages,
  markConversationUnread,
  markThreadRead,
  muteConversation,
  pinConversation,
  pollThread,
  reportConversation,
  respondOffer,
  searchMessages,
  sendLocation,
  sendMessage,
  sendOffer,
  sendTyping,
} from "@/lib/server/chat";
import { blockUser, unblockUser } from "@/lib/server/social";
import { RedirectToSignIn } from "@/lib/auth/gates";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { BrandSpinner } from "@/components/brand/BrandSpinner";
import { OfferDialog, ReportDialog, TemplatesDialog } from "@/components/chat/ChatDialogs";
import { ChatAvatar, ConfirmDialog, MenuContent, MenuItem } from "@/components/chat/ChatUi";
import { LocationPicker } from "@/components/chat/LocationPicker";
import { MessageBubble } from "@/components/chat/MessageBubble";
import {
  BUYER_QUICK_REPLIES,
  EDIT_WINDOW_MS,
  previewText,
  SELLER_QUICK_REPLIES,
  type ChatMessage,
} from "@/lib/chat-shared";
import { checkPhotoFile, PHOTO_ACCEPT, photoSrc, preparePhoto } from "@/lib/images";
import { uploadChatPhoto } from "@/lib/listing-photos";
import { subscribeChatStream } from "@/lib/chat-stream";
import { cn, formatPrice, pingInbox, timeAgo } from "@/lib/utils";

export const Route = createFileRoute("/mesajlar/$id")({ component: Thread });

type Thread = Awaited<ReturnType<typeof getThread>>;
type Msg = ChatMessage & { localState?: "pending" | "failed" };

const SAFETY_KEY = "geldesat:chat-safety-dismissed";

/** Photos per send; the server allows 20 chat photos per 10 minutes. */
const MAX_CHAT_PHOTOS = 5;
type StagedPhoto = { key: string; file: File; url: string };
let stagedSeq = 0;
const LISTING_STATE: Record<string, string> = {
  SOLD: "Bu ilan satıldı.",
  INACTIVE: "Bu ilan şu an yayında değil.",
  PENDING: "Bu ilan onay bekliyor.",
  REJECTED: "Bu ilan yayından kaldırıldı.",
  REMOVED: "Bu ilan kaldırıldı.",
};

function dayLabel(iso: string) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return "";
  const today = new Date();
  const yday = new Date();
  yday.setDate(today.getDate() - 1);
  if (d.toDateString() === today.toDateString()) return "Bugün";
  if (d.toDateString() === yday.toDateString()) return "Dün";
  return d.toLocaleDateString("tr-TR", { day: "numeric", month: "long", year: "numeric" });
}

const visible = () => document.visibilityState === "visible";

function Thread() {
  const { id } = Route.useParams();
  const { user, isPending } = useCurrentUserState();
  const navigate = useNavigate();
  const userId = user?.id;

  const [info, setInfo] = useState<Thread["conversation"] | null>(null);
  const [messages, setMessages] = useState<Msg[]>([]);
  const [hasMore, setHasMore] = useState(false);
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [firstUnreadId, setFirstUnreadId] = useState<string | null>(null);
  const [searchFailed, setSearchFailed] = useState(false);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const searchSeq = useRef(0);
  const [blockedByMe, setBlockedByMe] = useState(false);
  const [blockedByOther, setBlockedByOther] = useState(false);
  const [online, setOnline] = useState(false);
  const [lastSeen, setLastSeen] = useState<string | null>(null);
  const [showReads, setShowReads] = useState(true);
  const [typingUntil, setTypingUntil] = useState(0);
  const [text, setText] = useState("");
  const [editingMsg, setEditingMsg] = useState<Msg | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [safetyHidden, setSafetyHidden] = useState(true);
  const [uploading, setUploading] = useState(false);
  /** Photos picked but not sent yet; they go out with the next "Gönder". */
  const [staged, setStaged] = useState<StagedPhoto[]>([]);
  const stagedRef = useRef(staged);
  stagedRef.current = staged;
  const mountedRef = useRef(true);
  const timersRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());
  useEffect(() => {
    mountedRef.current = true;
    const timers = timersRef.current;
    return () => {
      mountedRef.current = false;
      for (const t of timers) clearTimeout(t);
      timers.clear();
      stagedRef.current.forEach((p) => URL.revokeObjectURL(p.url));
    };
  }, []);
  const [dialog, setDialog] = useState<
    | null
    | "offer"
    | "location"
    | "templates"
    | "report"
    | "delete-chat"
    | "block"
    | { deleteMessage: string }
    | { reportMessage: string }
    | { counterTo: string }
    | { infoMessageId: string }
  >(null);
  const [replyTo, setReplyTo] = useState<Msg | null>(null);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQ, setSearchQ] = useState("");
  const [searchResults, setSearchResults] = useState<Awaited<
    ReturnType<typeof searchMessages>
  > | null>(null);
  // Set after jumping to an old message: the newest messages are not loaded.
  const [detached, setDetached] = useState(false);
  const [newWhileDetached, setNewWhileDetached] = useState(false);
  const [newBelow, setNewBelow] = useState(false);
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [lightbox, setLightbox] = useState<string | null>(null);
  const [, forceTick] = useState(0);

  const scroller = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const lastRef = useRef<string | undefined>(undefined);
  const paged = useFlag("sohbet_esitleme_v2");
  const syncedFromRef = useRef<string | null>(null);
  const stickRef = useRef(true);
  const lastTypingSent = useRef(0);
  const prependAnchor = useRef<{ height: number; top: number } | null>(null);
  const detachedRef = useRef(false);
  detachedRef.current = detached;

  const canMessage = Boolean(info) && !info?.other_closed && !blockedByMe && !blockedByOther;
  const isSeller = info?.role === "selling";
  const typing = typingUntil > Date.now();

  // Keep the composer above the on-screen keyboard on phones.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const initialHeight = window.innerHeight;
    const sync = () => {
      const root = document.documentElement.style;
      root.setProperty("--chat-viewport-height", `${Math.round(viewport.height)}px`);
      root.setProperty("--chat-viewport-offset", `${Math.round(viewport.offsetTop)}px`);
      const keyboardOpen =
        document.activeElement === box.current && viewport.height < initialHeight - 100;
      root.setProperty(
        "--chat-bottom-inset",
        keyboardOpen ? "0px" : "env(safe-area-inset-bottom, 0px)",
      );
    };
    sync();
    viewport.addEventListener("resize", sync);
    viewport.addEventListener("scroll", sync);
    window.addEventListener("resize", sync);
    return () => {
      viewport.removeEventListener("resize", sync);
      viewport.removeEventListener("scroll", sync);
      window.removeEventListener("resize", sync);
      for (const k of ["--chat-viewport-height", "--chat-viewport-offset", "--chat-bottom-inset"])
        document.documentElement.style.removeProperty(k);
    };
  }, []);

  useEffect(() => {
    try {
      setSafetyHidden(localStorage.getItem(SAFETY_KEY) === "1");
    } catch {
      setSafetyHidden(false);
    }
  }, []);

  /** Merge server messages into the list, replacing optimistic copies and updated versions. */
  const merge = useCallback((incoming: ChatMessage[]) => {
    if (!incoming.length) return;
    setMessages((prev) => {
      const fresh = new Map(incoming.map((m) => [m.id, m]));
      // The live copy can arrive before the send answer: it replaces the pending
      // bubble with the same text instead of showing the message twice.
      const pending = prev.filter((m) => m.localState === "pending");
      const settled = new Set<string>();
      for (const m of incoming) {
        if (m.sender_id !== userId) continue;
        const twin = pending.find((p) => (m.client_id && p.id === m.client_id) || (p.content === m.content && !settled.has(p.id)));
        if (twin && !prev.some((x) => x.id === m.id)) settled.add(twin.id);
      }
      const known = new Set(prev.map((m) => m.id));
      let next: Msg[] = [
        ...prev.filter((m) => !settled.has(m.id)).map((m) => fresh.get(m.id) ?? m),
        ...incoming.filter((m) => !known.has(m.id)),
      ];
      // Answers can arrive out of order; pending bubbles stay last.
      next = [...next].sort((a, b) => {
        if (Boolean(a.localState) !== Boolean(b.localState)) return a.localState ? 1 : -1;
        return a.created_at.localeCompare(b.created_at) || a.id.localeCompare(b.id);
      });
      const last = [...next].reverse().find((m) => !m.localState);
      if (last) lastRef.current = last.created_at;
      return next;
    });
  }, [userId]);

  const markRead = useCallback(
    (messageIds?: string[]) => {
      if (!visible()) return;
      void markThreadRead({ data: { conversationId: id, messageIds } })
        .then(() => pingInbox())
        .catch(() => undefined);
    },
    [id],
  );

  useEffect(() => {
    if (!userId) return;
    let stop = false;
    setMessages([]);
    setInfo(null);
    setError("");
    setLoading(true);
    setTypingUntil(0);
    setDetached(false);
    setNewWhileDetached(false);
    setHasMore(false);
    setShowReads(true);
    setText("");
    setReplyTo(null);
    setStaged((prev) => {
      for (const p of prev) URL.revokeObjectURL(p.url);
      return [];
    });
    lastRef.current = undefined;
    syncedFromRef.current = null;

    getThread({ data: { conversationId: id } })
      .then((t) => {
        if (stop) return;
        setInfo(t.conversation);
        setMessages(t.messages);
        setHasMore(t.hasMore);
        setFirstUnreadId(t.firstUnreadId);
        setShowReads(Boolean(t.showReads));
        setBlockedByMe(t.blockedByMe);
        setBlockedByOther(t.blockedByOther);
        setOnline(t.conversation.other_online);
        setLastSeen(t.conversation.other_last_seen);
        lastRef.current = t.messages.at(-1)?.created_at ?? new Date().toISOString();
        syncedFromRef.current = t.syncFrom ?? new Date(Date.now() - 2 * 60_000).toISOString();
        const startAtUnread = Boolean(t.firstUnreadId && t.firstUnreadId !== t.messages[0]?.id);
        stickRef.current = !startAtUnread;
        setLoading(false);
        if (startAtUnread) {
          requestAnimationFrame(() => document.getElementById(`msg-${t.firstUnreadId}`)?.scrollIntoView({ block: "start" }));
          setNewBelow(true);
        } else markRead();
        if (window.matchMedia("(hover: hover) and (pointer: fine)").matches)
          requestAnimationFrame(() => box.current?.focus());
      })
      .catch((e) => {
        if (stop) return;
        setError(errorText(e, "Sohbet açılamadı"));
        setLoading(false);
      });

    const unsubscribe = subscribeChatStream((data) => {
      if (stop) return;
      if (data.type === "sync" && detachedRef.current) {
        setNewWhileDetached(true);
        return;
      }
      if (data.type === "stream_resumed" || data.type === "sync") {
        onVisible();
        return;
      }
      if ((data.type === "message" || data.type === "message_update") && data.message) {
        const m = data.message as ChatMessage;
        // While an older stretch is shown, new messages would leave a gap; offer a jump back instead.
        if (data.type === "message" && detachedRef.current) setNewWhileDetached(true);
        // An update to a message outside the loaded page must not append it at the bottom.
        else if (data.type === "message_update") setMessages((prev) => prev.map((x) => (x.id === m.id ? m : x)));
        else merge([m]);
        if (data.type === "message") {
          if (m.sender_id !== userId) {
            setTypingUntil(0);
            setOnline(true);
            // Someone reading further up has not seen it: no "Görüldü" until they are down here.
            if (stickRef.current && !detachedRef.current) markRead([m.id]);
            else setNewBelow(true);
          }
        }
      } else if (data.type === "read" && Array.isArray(data.reads)) {
        const map = new Map(
          (data.reads as { id: string; read_at: string }[]).map((r) => [r.id, r.read_at]),
        );
        setMessages((prev) =>
          prev.map((m) => (map.has(m.id) ? { ...m, read_at: map.get(m.id)! } : m)),
        );
      } else if (data.type === "typing" && data.userId !== userId) {
        setTypingUntil(Date.now() + 4000);
        setOnline(true);
      }
    }, id);

    // Catch up first, so "Görüldü" only goes out for messages that are really on screen.
    let pendingSync: Promise<boolean> | undefined;
    const catchUp = () => {
      if (pendingSync) return pendingSync;
      const after = syncedFromRef.current ?? lastRef.current;
      if (!visible() || !after || detachedRef.current) return Promise.resolve(false);
      syncedFromRef.current = after;
      const startedAt = new Date(Date.now() - 2 * 60_000).toISOString();
      const fetchChanges = async () => {
        let cursor: {at:string;id:string} | undefined;
        let next: string | undefined;
        do {
          const extra = await pollThread({ data: { conversationId: id, after, paged, cursor } });
          next ??= extra.syncFrom ?? startedAt;
          if (stop || detachedRef.current || syncedFromRef.current !== after) return false;
          merge(extra.messages);
          if (extra.reads.length) {
            const map = new Map(extra.reads.map((r) => [r.id, r.read_at]));
            setMessages((prev) => prev.map((m) => (map.has(m.id) ? { ...m, read_at: map.get(m.id)! } : m)));
          }
          setOnline(extra.other_online);
          setLastSeen(extra.other_last_seen);
          cursor = paged ? extra.cursor ?? undefined : undefined;
        } while (cursor && !stop);
        if (stop || syncedFromRef.current !== after) return false;
        syncedFromRef.current = next;
        return true;
      };
      pendingSync = fetchChanges().catch(() => false).finally(() => { pendingSync = undefined; });
      return pendingSync;
    };
    const onVisible = () => {
      if (!visible()) return;
      void catchUp().then((complete) => {
        if (complete && visible() && stickRef.current && !detachedRef.current) markRead();
      });
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);

    // Safety net for missed live events (and presence refresh).
    const timer = window.setInterval(() => {
      void catchUp();
    }, 30_000);

    return () => {
      stop = true;
      unsubscribe();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [id, userId, merge, markRead, reloadKey, paged]);

  // Re-render when the typing indicator expires.
  useEffect(() => {
    if (!typingUntil) return;
    const t = setTimeout(() => forceTick((n) => n + 1), Math.max(0, typingUntil - Date.now()) + 50);
    return () => clearTimeout(t);
  }, [typingUntil]);

  // Stick to the bottom for new messages; keep position when older ones are prepended.
  useLayoutEffect(() => {
    const el = scroller.current;
    if (!el) return;
    if (prependAnchor.current) {
      el.scrollTop = el.scrollHeight - prependAnchor.current.height + prependAnchor.current.top;
      prependAnchor.current = null;
    } else if (stickRef.current) {
      el.scrollTop = el.scrollHeight;
    }
  }, [messages, typing]);

  async function loadOlder() {
    if (loadingOlder || !hasMore) return;
    const oldest = messages.find((m) => !m.localState);
    const el = scroller.current;
    if (!oldest || !el) return;
    setLoadingOlder(true);
    try {
      const res = await loadOlderMessages({
        data: { conversationId: id, before: oldest.created_at },
      });
      prependAnchor.current = { height: el.scrollHeight, top: el.scrollTop };
      setMessages((prev) => [
        ...res.messages.filter((m) => !prev.some((p) => p.id === m.id)),
        ...prev,
      ]);
      setHasMore(res.hasMore);
    } catch {
      toast.error("Eski mesajlar yüklenemedi");
    } finally {
      setLoadingOlder(false);
    }
  }

  function onScroll() {
    const el = scroller.current;
    if (!el) return;
    stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 80;
    if (stickRef.current && newBelow) {
      setNewBelow(false);
      markRead();
    }
    if (el.scrollTop < 120) void loadOlder();
  }

  /** Scroll to a message, loading the stretch around it first if needed, and flash it. */
  async function jumpTo(messageId: string) {
    const flash = () => {
      setHighlightId(messageId);
      requestAnimationFrame(() =>
        document
          .getElementById(`msg-${messageId}`)
          ?.scrollIntoView({ block: "center", behavior: "smooth" }),
      );
      setTimeout(() => setHighlightId((h) => (h === messageId ? null : h)), 2200);
    };
    stickRef.current = false;
    if (messages.some((m) => m.id === messageId)) return flash();
    try {
      const res = await loadAroundMessage({ data: { conversationId: id, messageId } });
      setMessages(res.messages);
      setHasMore(res.hasMoreBefore);
      setDetached(res.hasMoreAfter);
      setFirstUnreadId(null);
      setTimeout(flash, 50);
    } catch {
      toast.error("Mesaj bulunamadı");
    }
  }

  function backToLatest() {
    setReloadKey((k) => k + 1);
  }

  function runSearch(q: string) {
    setSearchQ(q);
    setSearchFailed(false);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    const seq = ++searchSeq.current;
    if (q.trim().length < 2) return setSearchResults(null);
    searchTimer.current = setTimeout(() => {
      searchMessages({ data: { conversationId: id, q: q.trim() } })
        .then((found) => {
          if (seq === searchSeq.current) setSearchResults(found);
        })
        .catch(() => {
          if (seq === searchSeq.current) setSearchFailed(true);
        });
    }, 300);
  }

  const nameOf = (senderId: string) =>
    senderId === user?.id ? "Siz" : (info?.other_name ?? "Karşı taraf");

  function grow(el: HTMLTextAreaElement) {
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, 128)}px`;
  }

  function onType(value: string) {
    setText(value);
    if (value && Date.now() - lastTypingSent.current > 3000) {
      lastTypingSent.current = Date.now();
      void sendTyping({ data: { conversationId: id } }).catch(() => undefined);
    }
  }

  /** Optimistic send; several messages can be in flight at once. */
  async function send(
    content: string,
    tempId = `tmp_${crypto.randomUUID().replace(/-/g, "").slice(0, 20)}`,
    quoted: Msg | null = null,
  ) {
    if (!user || !canMessage) return;
    if (detached) backToLatest();
    const optimistic: Msg = {
      id: tempId,
      client_id: tempId,
      sender_id: user.id,
      content,
      kind: "text",
      meta: null,
      deleted: false,
      reply: quoted
        ? { id: quoted.id, sender_id: quoted.sender_id, content: quoted.content, kind: quoted.kind }
        : null,
      created_at: new Date().toISOString(),
      read_at: null,
      localState: "pending",
    };
    stickRef.current = true;
    setFirstUnreadId(null);
    setMessages((prev) => [...prev.filter((m) => m.id !== tempId), optimistic]);
    try {
      const sent = await sendMessage({
        data: { conversationId: id, content, replyTo: quoted?.id, clientId: tempId },
      });
      setMessages((prev) => {
        const without = prev.filter((m) => m.id !== tempId && m.id !== sent.id);
        return [...without, sent];
      });
      lastRef.current = sent.created_at;
      pingInbox();
    } catch (err) {
      setMessages((prev) =>
        prev.map((m) => (m.id === tempId ? { ...m, localState: "failed" } : m)),
      );
      toast.error(errorText(err, "Mesaj gönderilemedi"));
    }
  }

  function submit() {
    const content = text.trim();
    if (editingMsg) {
      if (!content) return;
      const targetId = editingMsg.id;
      setEditingMsg(null);
      setText("");
      if (box.current) box.current.style.height = "auto";
      void editMessage({ data: { messageId: targetId, content } })
        .then((res) => {
          merge([res.message]);
          toast.success("Mesaj düzenlendi");
        })
        .catch((err) => {
          toast.error(errorText(err, "Mesaj düzenlenemedi"));
        });
      return;
    }
    const photos = staged;
    if (!content && !photos.length) return;
    if (photos.length && uploading) return;
    setText("");
    if (box.current) box.current.style.height = "auto";
    // Photos cannot quote a message; a reply waits for the text that goes with them.
    const quoted = content ? replyTo : null;
    if (content) setReplyTo(null);
    if (photos.length) {
      setStaged([]);
      // Photos first, then the text as their caption.
      void sendPhotos(photos.map((p) => p.file)).then((failed) => {
        // What did not go out stays ready to retry, with its caption.
        const kept = photos.filter((p) => failed.includes(p.file));
        photos.filter((p) => !kept.includes(p)).forEach((p) => URL.revokeObjectURL(p.url));
        if (!mountedRef.current) {
          kept.forEach((p) => URL.revokeObjectURL(p.url));
          return;
        }
        if (kept.length) {
          setStaged((prev) => [...kept, ...prev]);
          if (content) setText(content);
          return;
        }
        if (content) void send(content, undefined, quoted);
      });
      return;
    }
    void send(content, undefined, quoted);
  }

  /** Hold picked, pasted or dropped photos above the composer until "Gönder". */
  function stagePhotos(list: FileList | File[] | null) {
    const files = Array.from(list ?? []).filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name));
    if (!files.length) return;
    const room = MAX_CHAT_PHOTOS - staged.length;
    if (room <= 0) {
      toast.warning(`Tek seferde en fazla ${MAX_CHAT_PHOTOS} fotoğraf gönderilebilir.`);
      return;
    }
    if (files.length > room) toast.warning(`Tek seferde en fazla ${MAX_CHAT_PHOTOS} fotoğraf gönderilebilir; ilk ${room} tanesi eklendi.`);
    const next: StagedPhoto[] = [];
    for (const file of files.slice(0, room)) {
      const problem = checkPhotoFile(file);
      if (problem) {
        toast.error(`${file.name}: ${problem}`);
        continue;
      }
      next.push({ key: `s${++stagedSeq}`, file, url: URL.createObjectURL(file) });
    }
    if (next.length) {
      setStaged((prev) => [...prev, ...next]);
      box.current?.focus();
    }
  }

  function unstage(key: string) {
    setStaged((prev) => {
      const gone = prev.find((p) => p.key === key);
      if (gone) URL.revokeObjectURL(gone.url);
      return prev.filter((p) => p.key !== key);
    });
  }

  /** Send photos one after another, in the order picked. */
  async function sendPhotos(files: File[]): Promise<File[]> {
    if (!files.length) return [];
    const failed: File[] = [];
    if (detached) backToLatest();
    setUploading(true);
    try {
      for (const file of files.slice(0, MAX_CHAT_PHOTOS)) {
        try {
          const msg = (await uploadChatPhoto(id, await preparePhoto(file))) as ChatMessage;
          stickRef.current = true;
          merge([msg]);
        } catch (err) {
          failed.push(file);
          toast.error(errorText(err, "Fotoğraf gönderilemedi"));
        }
      }
      pingInbox();
    } finally {
      setUploading(false);
    }
    return failed;
  }

  async function toggleBlock() {
    if (!info) return;
    try {
      if (blockedByMe) {
        await unblockUser({ data: { userId: info.other_id } });
        setBlockedByMe(false);
        toast.success("Engel kaldırıldı");
      } else {
        await blockUser({ data: { userId: info.other_id } });
        setBlockedByMe(true);
        toast.success("Kullanıcı engellendi");
      }
    } catch (e) {
      toast.error(errorText(e, "İşlem başarısız oldu"));
    }
  }

  if (isPending) return <BrandSpinner fullPage text="Sohbet yükleniyor…" />;
  if (!user) return <RedirectToSignIn />;

  const listingNote = info ? LISTING_STATE[info.listing_status] : undefined;
  const statusLine = !info
    ? ""
    : info.other_closed
      ? "Hesap kapatıldı"
      : typing
        ? "yazıyor…"
        : online
          ? "Çevrimiçi"
          : lastSeen
            ? `Son görülme ${timeAgo(lastSeen)}`
            : "";
  const quickReplies = isSeller ? SELLER_QUICK_REPLIES : BUYER_QUICK_REPLIES;

  let lastDay = "";
  let lastSender = "";

  return (
    <div
      className="flex min-h-0 flex-1 flex-col bg-bg"
      style={{ paddingTop: "env(safe-area-inset-top, 0px)" }}
    >
      {/* Header: person, status, actions */}
      <header className="flex items-center gap-2 border-b border-border bg-surface px-2 py-2 sm:px-3">
        <Link
          to="/mesajlar"
          aria-label="Mesajlara dön"
          className="grid size-10 place-items-center rounded-full hover:bg-elevated md:hidden"
        >
          <ChevronLeft className="size-6" />
        </Link>
        {info ? (
          <div className="flex min-w-0 flex-1 items-center gap-3">
            {info.other_closed ? (
              <ChatAvatar src={null} name={info.other_name} closed className="size-10" />
            ) : (
              <Link
                to="/satici/$id"
                params={{ id: info.other_id }}
                aria-label={`${info.other_name} profili`}
              >
                <ChatAvatar
                  src={info.other_avatar}
                  name={info.other_name}
                  online={online}
                  className="size-10"
                />
              </Link>
            )}
            <div className="min-w-0">
              <p className="truncate text-[15px] font-semibold">{info.other_name}</p>
              <p
                className={cn(
                  "truncate text-xs",
                  typing ? "font-medium text-primary" : online ? "text-ok" : "text-muted",
                )}
              >
                {statusLine || " "}
              </p>
            </div>
          </div>
        ) : (
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <div className="size-10 animate-pulse rounded-full bg-elevated" />
            <div className="h-3.5 w-28 animate-pulse rounded bg-elevated" />
          </div>
        )}
        {info ? (
          <button
            type="button"
            aria-label="Sohbette ara"
            aria-pressed={searchOpen}
            onClick={() => {
              setSearchOpen((o) => !o);
              setSearchResults(null);
              setSearchQ("");
            }}
            className={cn(
              "grid size-10 place-items-center rounded-full hover:bg-elevated",
              searchOpen ? "text-primary" : "text-muted hover:text-fg",
            )}
          >
            <Search className="size-5" />
          </button>
        ) : null}
        {info ? (
          <DropdownMenu>
            <DropdownMenuTrigger
              aria-label="Sohbet seçenekleri"
              className="grid size-10 place-items-center rounded-full text-muted hover:bg-elevated hover:text-fg"
            >
              <MoreVertical className="size-5" />
            </DropdownMenuTrigger>
            <MenuContent align="end">
              {info.listing_slug ? (
                <MenuItem
                  onSelect={() =>
                    void navigate({ to: "/ilan/$slug", params: { slug: info.listing_slug } })
                  }
                >
                  <ExternalLink /> İlanı gör
                </MenuItem>
              ) : null}
              <MenuItem
                onSelect={() =>
                  void markConversationUnread({ data: { conversationId: id, unread: true } })
                    .then(() => {
                      pingInbox();
                      void navigate({ to: "/mesajlar" });
                    })
                    .catch((err) => toast.error(errorText(err, "İşlem tamamlanamadı")))
                }
              >
                <Mail /> Okunmadı olarak işaretle
              </MenuItem>
              <MenuItem
                onSelect={() =>
                  void pinConversation({ data: { conversationId: id, pinned: !info.pinned } })
                    .then(() => {
                      setInfo((prev) => (prev ? { ...prev, pinned: !prev.pinned } : prev));
                      toast.success(info.pinned ? "Sabitleme kaldırıldı" : "Sohbet sabitlendi");
                      pingInbox();
                    })
                    .catch((err) => toast.error(errorText(err, "İşlem tamamlanamadı")))
                }
              >
                {info.pinned ? <PinOff /> : <Pin />} {info.pinned ? "Sabitlemeyi kaldır" : "Sabitle"}
              </MenuItem>
              <MenuItem
                onSelect={() =>
                  void muteConversation({ data: { conversationId: id, muted: !info.muted } })
                    .then(() => {
                      setInfo((prev) => (prev ? { ...prev, muted: !prev.muted } : prev));
                      toast.success(info.muted ? "Bildirimler açıldı" : "Sohbet sessize alındı");
                      pingInbox();
                    })
                    .catch((err) => toast.error(errorText(err, "İşlem tamamlanamadı")))
                }
              >
                {info.muted ? <Bell /> : <BellOff />} {info.muted ? "Sesi aç" : "Sessize al"}
              </MenuItem>
              <MenuItem
                onSelect={() =>
                  void archiveConversation({ data: { conversationId: id, archived: true } })
                    .then(() => {
                      toast.success("Sohbet arşivlendi");
                      pingInbox();
                      void navigate({ to: "/mesajlar" });
                    })
                    .catch((err) => toast.error(errorText(err, "Sohbet arşivlenemedi")))
                }
              >
                <Archive /> Arşivle
              </MenuItem>
              <DropdownMenuSeparator className="bg-border" />
              {!info.other_closed ? (
                <MenuItem onSelect={() => (blockedByMe ? void toggleBlock() : setDialog("block"))}>
                  {blockedByMe ? <ShieldCheck /> : <Ban />}{" "}
                  {blockedByMe ? "Engeli kaldır" : "Engelle"}
                </MenuItem>
              ) : null}
              <MenuItem danger onSelect={() => setDialog("report")}>
                <Flag /> Şikayet et
              </MenuItem>
              <MenuItem danger onSelect={() => setDialog("delete-chat")}>
                <Trash2 /> Sohbeti sil
              </MenuItem>
            </MenuContent>
          </DropdownMenu>
        ) : null}
      </header>

      {searchOpen ? (
        <div className="relative border-b border-border bg-surface px-3 py-2">
          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-subtle" />
            <input
              autoFocus
              value={searchQ}
              onChange={(e) => void runSearch(e.target.value)}
              placeholder="Bu sohbette ara"
              aria-label="Bu sohbette ara"
              className="h-10 w-full rounded-xl border border-border bg-bg pl-9 pr-3 text-base outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 md:text-sm"
            />
          </div>
          {searchResults ? (
            <ul className="absolute inset-x-3 top-full z-20 mt-1 max-h-72 overflow-auto rounded-xl border border-border bg-surface shadow-lift">
              {searchResults.length === 0 ? (
                <li className="px-3 py-3 text-sm text-muted">{searchFailed ? "Arama yapılamadı. Biraz sonra tekrar deneyin." : "Sonuç yok."}</li>
              ) : (
                searchResults.map((r) => (
                  <li key={r.id}>
                    <button
                      type="button"
                      onClick={() => {
                        setSearchOpen(false);
                        setSearchResults(null);
                        void jumpTo(r.id);
                      }}
                      className="block w-full border-b border-border/60 px-3 py-2 text-left hover:bg-elevated"
                    >
                      <span className="flex justify-between gap-2 text-xs text-muted">
                        <span className="font-semibold">{nameOf(r.sender_id)}</span>
                        <span>{new Date(r.created_at).toLocaleDateString("tr-TR")}</span>
                      </span>
                      <span className="line-clamp-2 text-sm">{r.content}</span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          ) : null}
        </div>
      ) : null}

      {/* Listing strip */}
      {info && (info.listing_slug || info.listing_title) ? (
        <div className="flex items-center gap-3 border-b border-border/70 bg-surface/95 px-3 py-2">
          {info.listing_slug ? (
            <Link
              to="/ilan/$slug"
              params={{ slug: info.listing_slug }}
              className="flex min-w-0 flex-1 items-center gap-3 rounded-lg transition-colors hover:opacity-85"
            >
              {info.listing_image ? (
                <img
                  src={photoSrc(info.listing_image, 240)}
                  alt=""
                  className="size-10 shrink-0 rounded-lg object-cover ring-1 ring-border"
                />
              ) : (
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-elevated text-muted">
                  <ImageIcon className="size-4" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{info.listing_title}</p>
                <p className="text-xs">
                  {info.listing_price != null ? (
                    <span className="font-semibold tabular-nums text-primary">
                      {formatPrice(info.listing_price, info.listing_currency)}
                    </span>
                  ) : null}
                  <span className="text-muted">
                    {" "}
                    · {isSeller ? "Sizin ilanınız" : "Satıcıyla yazışıyorsunuz"}
                  </span>
                </p>
              </div>
            </Link>
          ) : (
            <>
              {info.listing_image ? (
                <img
                  src={photoSrc(info.listing_image, 240)}
                  alt=""
                  className="size-10 shrink-0 rounded-lg object-cover ring-1 ring-border"
                />
              ) : (
                <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-elevated text-muted">
                  <ImageIcon className="size-4" />
                </span>
              )}
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{info.listing_title}</p>
                <p className="text-xs">
                  {info.listing_price != null ? (
                    <span className="font-semibold tabular-nums text-primary">
                      {formatPrice(info.listing_price, info.listing_currency)}
                    </span>
                  ) : null}
                  <span className="text-muted">
                    {" "}
                    · {isSeller ? "Sizin ilanınız" : "Satıcıyla yazışıyorsunuz"}
                  </span>
                </p>
              </div>
            </>
          )}
          {info.listing_slug ? (
            <Link
              to="/ilan/$slug"
              params={{ slug: info.listing_slug }}
              className="hidden shrink-0 items-center gap-1 rounded-lg border border-border px-2.5 py-1.5 text-xs font-medium hover:bg-elevated sm:inline-flex"
            >
              İlanı gör <ExternalLink className="size-3" />
            </Link>
          ) : null}
        </div>
      ) : null}
      {listingNote ? (
        <p className="border-b border-warn/30 bg-warn/8 px-4 py-1.5 text-center text-xs font-medium text-warn">
          {listingNote}
        </p>
      ) : null}

      {/* Messages */}
      <div
        ref={scroller}
        onScroll={onScroll}
        className="min-h-0 flex-1 overflow-auto px-2 py-3 sm:px-5"
        role="log"
        aria-live="polite"
        aria-relevant="additions"
        aria-label="Mesajlar"
      >
        {!safetyHidden && info ? (
          <div className="mx-auto mb-3 flex max-w-lg items-start gap-2 rounded-xl border border-warn/30 bg-warn/8 px-3 py-2 text-xs text-warn">
            <ShieldAlert className="mt-0.5 size-4 shrink-0" />
            <span className="flex-1">
              Ürünü görmeden kapora göndermeyin, ödemeyi ve yazışmayı GeldeSat dışına taşımayın.
            </span>
            <button
              type="button"
              onClick={() => {
                setSafetyHidden(true);
                try {
                  localStorage.setItem(SAFETY_KEY, "1");
                } catch {
                  /* private mode */
                }
              }}
              className="-m-1 rounded p-1 hover:bg-warn/15"
              aria-label="Uyarıyı kapat"
            >
              <X className="size-3.5" />
            </button>
          </div>
        ) : null}

        {hasMore ? (
          <div className="flex justify-center py-2">
            <button
              type="button"
              onClick={() => void loadOlder()}
              disabled={loadingOlder}
              className="rounded-full bg-elevated px-3 py-1 text-xs font-medium text-muted hover:text-fg"
            >
              {loadingOlder ? "Yükleniyor…" : "Önceki mesajları yükle"}
            </button>
          </div>
        ) : null}

        {loading ? (
          <div className="flex min-h-56 items-center justify-center">
            <BrandSpinner size="md" text="Mesajlar yükleniyor…" />
          </div>
        ) : error ? (
          <div className="py-16 text-center">
            <p className="text-sm text-danger">{error}</p>
            <Link
              to="/mesajlar"
              className="mt-3 inline-block text-sm font-medium text-primary hover:underline"
            >
              Mesajlara dön
            </Link>
          </div>
        ) : messages.length === 0 ? (
          <p className="py-16 text-center text-sm text-muted">
            Henüz mesaj yok. Aşağıdan yazmaya başlayabilirsiniz.
          </p>
        ) : (
          messages.map((m) => {
            const mine = m.sender_id === user.id;
            const day = dayLabel(m.created_at);
            const showDay = day !== lastDay;
            const clustered = !showDay && lastSender === m.sender_id;
            lastDay = day;
            lastSender = m.sender_id;
            return (
              <div key={m.id} id={`msg-${m.id}`} className={clustered ? "mt-1" : "mt-3"}>
                {showDay ? (
                  <div className="my-3 flex justify-center">
                    <span className="rounded-full bg-elevated px-3 py-0.5 text-[11px] font-semibold text-muted">
                      {day}
                    </span>
                  </div>
                ) : null}
                {m.id === firstUnreadId && !detached ? (
                  <div className="my-3 flex items-center gap-3 text-[11px] font-semibold text-primary">
                    <span className="h-px flex-1 bg-primary/30" /> Yeni mesajlar{" "}
                    <span className="h-px flex-1 bg-primary/30" />
                  </div>
                ) : null}
                <MessageBubble
                  m={m}
                  mine={mine}
                  showReads={showReads}
                  currency={info?.listing_currency}
                  pending={m.localState === "pending"}
                  failed={m.localState === "failed"}
                  highlighted={highlightId === m.id}
                  listingImage={info?.listing_image ? photoSrc(info.listing_image, 800) : null}
                  nameOf={nameOf}
                  onReply={() => {
                    setReplyTo(m);
                    box.current?.focus();
                  }}
                  onInfo={mine && !m.deleted && !m.localState ? () => setDialog({ infoMessageId: m.id }) : undefined}
                  onJumpTo={(target) => void jumpTo(target)}
                  onEdit={
                    mine &&
                    !m.deleted &&
                    !m.localState &&
                    m.kind === "text" &&
                    Date.now() - new Date(m.created_at).getTime() <= EDIT_WINDOW_MS
                      ? () => {
                          setReplyTo(null);
                          setEditingMsg(m);
                          setText(m.content);
                          box.current?.focus();
                        }
                      : undefined
                  }
                  onCounterOffer={() => setDialog({ counterTo: m.id })}
                  onDelete={() => setDialog({ deleteMessage: m.id })}
                  onReport={() => setDialog({ reportMessage: m.id })}
                  onRespondOffer={async (accept) => {
                    try {
                      merge([await respondOffer({ data: { messageId: m.id, accept } })]);
                      toast.success(accept ? "Teklif kabul edildi" : "Teklif reddedildi");
                    } catch (e) {
                      toast.error(errorText(e, "İşlem başarısız oldu"));
                    }
                  }}
                  onRetry={() =>
                    void send(
                      m.content,
                      m.id,
                      m.reply ? (messages.find((x) => x.id === m.reply!.id) ?? null) : null,
                    )
                  }
                  onOpenImage={setLightbox}
                />
              </div>
            );
          })
        )}
        {typing ? (
          <div className="mt-3 flex">
            <span
              className="inline-flex items-center gap-1 rounded-2xl rounded-bl-md border border-border/80 bg-surface px-3.5 py-3"
              aria-label="yazıyor"
            >
              {[0, 1, 2].map((i) => (
                <span
                  key={i}
                  className="size-1.5 animate-bounce rounded-full bg-subtle"
                  style={{ animationDelay: `${i * 120}ms` }}
                />
              ))}
            </span>
          </div>
        ) : null}
      </div>

      {newBelow && !detached ? (
        <div className="flex justify-center border-t border-border/50 bg-surface/60 py-2">
          <button
            type="button"
            onClick={() => scroller.current?.scrollTo({ top: scroller.current.scrollHeight, behavior: "smooth" })}
            className="rounded-full bg-primary-solid px-4 py-1.5 text-xs font-semibold text-primary-fg shadow"
          >
            Yeni mesajlar · Aşağı in
          </button>
        </div>
      ) : null}

      {detached ? (
        <div className="flex justify-center border-t border-border/50 bg-surface/60 py-2">
          <button
            type="button"
            onClick={backToLatest}
            className="rounded-full bg-primary-solid px-4 py-1.5 text-xs font-semibold text-primary-fg shadow"
          >
            {newWhileDetached ? "Yeni mesajlar var · En yeniye git" : "En yeni mesajlara git"}
          </button>
        </div>
      ) : null}

      {/* Quick replies */}
      {canMessage && messages.length <= 3 && !loading && !detached && info?.listing_status === "ACTIVE" ? (
        <div className="flex gap-1.5 overflow-x-auto border-t border-border/50 bg-surface/60 px-3 py-2 [scrollbar-width:none]">
          {quickReplies.map((q) => (
            <button
              key={q}
              type="button"
              onClick={() => void send(q)}
              className="shrink-0 rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-medium hover:border-primary/40 hover:bg-elevated"
            >
              {q}
            </button>
          ))}
        </div>
      ) : null}

      {/* Composer, or why you can't write */}
      {!info || loading ? null : info.other_closed ? (
        <p className="border-t border-border bg-surface px-4 py-4 text-center text-sm text-muted">
          Bu kullanıcı hesabını kapattı. Yeni mesaj gönderilemez.
        </p>
      ) : blockedByMe ? (
        <div className="flex flex-col items-center gap-2 border-t border-border bg-surface px-4 py-4 text-center">
          <p className="text-sm text-muted">Bu kullanıcıyı engellediniz.</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void toggleBlock()}>
            Engeli kaldır
          </Button>
        </div>
      ) : blockedByOther ? (
        <p className="border-t border-border bg-surface px-4 py-4 text-center text-sm text-muted">
          Bu kullanıcı sizinle iletişimi kısıtladı.
        </p>
      ) : (
        <div className="border-t border-border bg-surface">
          {editingMsg ? (
            <div className="flex items-center gap-2 border-b border-border/60 bg-primary/5 px-3 py-2">
              <Pencil className="size-4 shrink-0 text-primary" />
              <div className="min-w-0 flex-1 text-xs">
                <p className="font-semibold text-primary">Mesaj düzenleniyor</p>
                <p className="truncate text-muted">{editingMsg.content}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setEditingMsg(null);
                  setText("");
                }}
                aria-label="Düzenlemeyi iptal et"
                className="grid size-8 place-items-center rounded-full text-muted hover:bg-elevated"
              >
                <X className="size-4" />
              </button>
            </div>
          ) : null}
          {replyTo ? (
            <div className="flex items-center gap-2 border-b border-border/60 px-3 py-2">
              <div className="min-w-0 flex-1 border-l-4 border-primary pl-2 text-xs">
                <p className="font-semibold text-primary">
                  {nameOf(replyTo.sender_id)} yanıtlanıyor
                </p>
                <p className="truncate text-muted">
                  {previewText(replyTo.kind, replyTo.content, replyTo.deleted)}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setReplyTo(null)}
                aria-label="Yanıtı iptal et"
                className="grid size-8 place-items-center rounded-full text-muted hover:bg-elevated"
              >
                <X className="size-4" />
              </button>
            </div>
          ) : null}
          {staged.length ? (
            <div className="border-b border-border/60 px-3 pb-2 pt-2.5">
              <div className="flex gap-2 overflow-x-auto pb-1 [scrollbar-width:thin]">
                {staged.map((p) => (
                  <div key={p.key} className="relative size-16 shrink-0 overflow-hidden rounded-lg border border-border bg-elevated">
                    <img src={p.url} alt="" className="size-full object-cover" />
                    <button
                      type="button"
                      onClick={() => unstage(p.key)}
                      aria-label="Fotoğrafı kaldır"
                      className="absolute right-0.5 top-0.5 grid size-6 place-items-center rounded-full bg-ink/70 text-white hover:bg-ink"
                    >
                      <X className="size-3.5" />
                    </button>
                  </div>
                ))}
                {staged.length < MAX_CHAT_PHOTOS ? (
                  <button
                    type="button"
                    onClick={() => fileRef.current?.click()}
                    aria-label="Fotoğraf ekle"
                    className="grid size-16 shrink-0 place-items-center rounded-lg border border-dashed border-border text-muted hover:border-primary/40 hover:text-fg"
                  >
                    <Plus className="size-5" />
                  </button>
                ) : null}
              </div>
              <p className="mt-1 text-xs text-muted">
                {staged.length} fotoğraf hazır, henüz gönderilmedi. İsterseniz açıklama yazın, sonra gönderin.
              </p>
            </div>
          ) : null}
          <form
            className="chat-composer flex items-end gap-2 p-2.5"
            onSubmit={(e) => {
              e.preventDefault();
              submit();
            }}
            onDragOver={(e) => {
              if (e.dataTransfer.types.includes("Files")) e.preventDefault();
            }}
            onDrop={(e) => {
              if (!e.dataTransfer.files.length) return;
              e.preventDefault();
              stagePhotos(e.dataTransfer.files);
            }}
          >
            <input
              ref={fileRef}
              type="file"
              accept={PHOTO_ACCEPT}
              multiple
              className="hidden"
              onChange={(e) => {
                stagePhotos(e.target.files);
                e.target.value = "";
              }}
            />
            <DropdownMenu>
              <DropdownMenuTrigger
                aria-label="Ekle"
                disabled={uploading}
                className="grid size-11 shrink-0 place-items-center rounded-xl border border-border text-muted hover:bg-elevated hover:text-fg disabled:opacity-50"
              >
                {uploading ? (
                  <span className="size-4 animate-spin rounded-full border-2 border-muted border-t-transparent" />
                ) : (
                  <Paperclip className="size-5" />
                )}
              </DropdownMenuTrigger>
              <MenuContent align="start" side="top">
                <MenuItem onSelect={() => fileRef.current?.click()}>
                  <ImagePlus /> Fotoğraf ekle
                </MenuItem>
                <MenuItem onSelect={() => setDialog("location")}>
                  <MapPin /> Konum paylaş
                </MenuItem>
                <MenuItem onSelect={() => setDialog("templates")}>
                  <MessageSquareText /> Hazır cevaplar
                </MenuItem>
                {!isSeller && info.listing_status === "ACTIVE" ? (
                  <MenuItem onSelect={() => setDialog("offer")}>
                    <HandCoins /> Fiyat teklifi ver
                  </MenuItem>
                ) : null}
              </MenuContent>
            </DropdownMenu>
            <textarea
              ref={box}
              value={text}
              onChange={(e) => {
                onType(e.target.value);
                grow(e.target);
              }}
              onFocus={() => {
                if (!stickRef.current) return;
                setTimeout(
                  () =>
                    scroller.current?.scrollTo({
                      top: scroller.current.scrollHeight,
                      behavior: "smooth",
                    }),
                  180,
                );
              }}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                // Phone keyboards have no Shift+Enter: there Enter is a new line and the button sends.
                if (e.key === "Enter" && !e.shiftKey && !window.matchMedia("(pointer: coarse)").matches) {
                  e.preventDefault();
                  submit();
                }
              }}
              onPaste={(e) => {
                const files = Array.from(e.clipboardData.files);
                // Office and browsers put a picture of copied text on the clipboard too: text wins.
                if (!files.length || e.clipboardData.getData("text/plain").trim()) return;
                e.preventDefault();
                stagePhotos(files);
              }}
              placeholder={staged.length ? "Açıklama ekleyin (isteğe bağlı)…" : "Mesaj yazın…"}
              aria-label="Mesaj"
              maxLength={2000}
              rows={1}
              className="max-h-32 min-h-11 flex-1 resize-none rounded-xl border border-border bg-bg px-3.5 py-2.5 text-base leading-relaxed outline-none focus:border-primary focus:ring-2 focus:ring-primary/20 md:text-sm"
            />
            <Button
              type="submit"
              size="icon"
              disabled={staged.length ? uploading : !text.trim()}
              aria-label={staged.length ? `${staged.length} fotoğrafı gönder` : "Gönder"}
              className="size-11 shrink-0 rounded-xl"
            >
              <Send className="size-4" />
            </Button>
          </form>
        </div>
      )}

      {info ? (
        <OfferDialog
          open={
            dialog === "offer" ||
            (typeof dialog === "object" && dialog !== null && "counterTo" in dialog)
          }
          counter={typeof dialog === "object" && dialog !== null && "counterTo" in dialog}
          onOpenChange={(o) => !o && setDialog(null)}
          listingPrice={info.listing_price}
          listingCurrency={info.listing_currency}
          onSend={async (amount) => {
            const counterTo =
              typeof dialog === "object" && dialog && "counterTo" in dialog
                ? dialog.counterTo
                : undefined;
            const msg = await sendOffer({ data: { conversationId: id, amount, counterTo } });
            stickRef.current = true;
            merge([msg]);
            pingInbox();
            toast.success("Teklifiniz gönderildi");
          }}
        />
      ) : null}

      <LocationPicker
        open={dialog === "location"}
        onOpenChange={(o) => !o && setDialog(null)}
        onSend={async (place) => {
          const msg = await sendLocation({ data: { conversationId: id, ...place } });
          stickRef.current = true;
          merge([msg]);
          pingInbox();
        }}
      />

      <TemplatesDialog
        open={dialog === "templates"}
        onOpenChange={(o) => !o && setDialog(null)}
        onPick={(t) => {
          setText((current) => (current.trim() ? `${current.trimEnd()} ${t}` : t));
          setDialog(null);
          requestAnimationFrame(() => {
            if (box.current) {
              box.current.focus();
              grow(box.current);
            }
          });
        }}
      />

      <ReportDialog
        open={
          dialog === "report" ||
          (typeof dialog === "object" && dialog !== null && "reportMessage" in dialog)
        }
        onOpenChange={(o) => !o && setDialog(null)}
        onSend={async (reason, details) => {
          const messageId =
            typeof dialog === "object" && dialog && "reportMessage" in dialog
              ? dialog.reportMessage
              : undefined;
          await reportConversation({ data: { conversationId: id, messageId, reason, details } });
          toast.success("Şikayetiniz incelemeye alındı");
        }}
      />

      <ConfirmDialog
        open={dialog === "delete-chat"}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Sohbet silinsin mi?"
        body="Sohbet sadece sizin mesaj kutunuzdan kalkar; karşı taraf görmeye devam eder."
        confirmLabel="Sohbeti sil"
        danger
        onConfirm={async () => {
          try {
            await deleteConversation({ data: { conversationId: id } });
            pingInbox();
            toast.success("Sohbet silindi");
            void navigate({ to: "/mesajlar" });
          } catch (e) {
            toast.error(errorText(e, "Sohbet silinemedi"));
          }
        }}
      />

      <ConfirmDialog
        open={dialog === "block"}
        onOpenChange={(o) => !o && setDialog(null)}
        title={`${info?.other_name ?? "Kullanıcı"} engellensin mi?`}
        body="Birbirinize mesaj gönderemezsiniz. Engeli istediğiniz zaman Ayarlar › Engellenenler'den kaldırabilirsiniz."
        confirmLabel="Engelle"
        danger
        onConfirm={toggleBlock}
      />

      <ConfirmDialog
        open={typeof dialog === "object" && dialog !== null && "deleteMessage" in dialog}
        onOpenChange={(o) => !o && setDialog(null)}
        title="Mesaj herkesten silinsin mi?"
        body="Mesaj iki taraf için de “Bu mesaj silindi” olarak görünür."
        confirmLabel="Herkesten sil"
        danger
        onConfirm={async () => {
          if (typeof dialog !== "object" || !dialog || !("deleteMessage" in dialog)) return;
          try {
            merge([await deleteMessage({ data: { messageId: dialog.deleteMessage } })]);
          } catch (e) {
            toast.error(errorText(e, "Mesaj silinemedi"));
          }
        }}
      />

      <Dialog
        open={typeof dialog === "object" && dialog !== null && "infoMessageId" in dialog}
        onOpenChange={(o) => !o && setDialog(null)}
      >
        <DialogContent className="border-border bg-surface sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Mesaj bilgisi</DialogTitle>
            <DialogDescription className="sr-only">Mesajın gönderilme ve okunma zamanı</DialogDescription>
          </DialogHeader>
          {(() => {
            const infoMsg =
              typeof dialog === "object" && dialog !== null && "infoMessageId" in dialog
                ? messages.find((m) => m.id === dialog.infoMessageId) ?? null
                : null;
            if (!infoMsg) return null;
            return (
              <div className="space-y-3 text-sm">
                <p className="rounded-xl bg-elevated px-3.5 py-2.5 text-fg line-clamp-4">
                  {previewText(infoMsg.kind, infoMsg.content, infoMsg.deleted)}
                </p>
                <dl className="divide-y divide-border overflow-hidden rounded-xl border border-border">
                  <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <dt className="flex items-center gap-2 text-muted">
                      <Check className="size-4 text-primary" aria-hidden="true" /> Gönderildi
                    </dt>
                    <dd className="font-medium tabular-nums">
                      {dayLabel(infoMsg.created_at)}{" "}
                      {new Date(infoMsg.created_at).toLocaleTimeString("tr-TR", {
                        hour: "2-digit",
                        minute: "2-digit",
                      })}
                    </dd>
                  </div>
                  <div className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                    <dt className="flex items-center gap-2 text-muted">
                      <CheckCheck className="size-4 text-primary" aria-hidden="true" /> Okundu
                    </dt>
                    <dd className="font-medium tabular-nums">
                      {!showReads
                        ? "Okundu bilgisi kapalı"
                        : infoMsg.read_at
                          ? `${dayLabel(infoMsg.read_at)} ${new Date(infoMsg.read_at).toLocaleTimeString("tr-TR", {
                              hour: "2-digit",
                              minute: "2-digit",
                            })}`
                          : "Henüz okunmadı"}
                    </dd>
                  </div>
                </dl>
              </div>
            );
          })()}
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(lightbox)} onOpenChange={(o) => !o && setLightbox(null)}>
        <DialogContent className="max-w-[calc(100%-1rem)] border-0 bg-transparent p-0 shadow-none sm:max-w-3xl">
          <DialogTitle className="sr-only">Fotoğraf</DialogTitle>
          <DialogDescription className="sr-only">Sohbet fotoğrafı büyük önizlemesi</DialogDescription>
          {lightbox ? (
            <img src={lightbox} alt="" className="max-h-[85dvh] w-full rounded-xl object-contain" />
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}
