import { EventEmitter } from "node:events";

export type ChatMessagePayload = {
  id: string;
  sender_id: string;
  content: string;
  /** text | image | offer */
  kind?: string;
  meta?: Record<string, unknown> | null;
  deleted?: boolean;
  created_at: string;
  read_at: string | null;
};

export type ChatEvent =
  | { type: "sync"; conversationId: string }
  | {
      type: "message";
      conversationId: string;
      message: ChatMessagePayload;
    }
  | {
      /** An existing message changed: deleted for everyone, or an offer answered. */
      type: "message_update";
      conversationId: string;
      message: ChatMessagePayload;
    }
  | {
      type: "read";
      conversationId: string;
      reads: { id: string; read_at: string }[];
    }
  | {
      type: "typing";
      conversationId: string;
      userId: string;
    };

export type UserInboxEvent =
  | {
      type: "new_message";
      conversationId: string;
      message: ChatMessagePayload;
    }
  | {
      type: "read_update";
      conversationId?: string;
      reads?: { id: string; read_at: string }[];
    }
  | {
      type: "inbox_ping";
      conversationId?: string;
    }
  | {
      /** A new in-app notification: refresh the bell badge. */
      type: "notification";
    };

// Global event bus surviving HMR in development
const globalRef = globalThis as typeof globalThis & {
  __geldesatChatBus__?: EventEmitter;
  __geldesatPeers__?: RemotePresence;
  __geldesatRelay__?: (event: RelayEvent) => void;
  __geldesatPresence__?: { online: Map<string, number>; viewing: Map<string, Map<string, number>> };
  __geldesatSseStreams__?: Map<string, Set<() => void>>;
};

function createBus() {
  const bus = new EventEmitter();
  bus.setMaxListeners(0);
  return bus;
}
// Server functions share modules with the client until tree-shaking.
export const chatBus = import.meta.env?.SSR === false ? undefined : (globalRef.__geldesatChatBus__ ??= createBus());

type PeerStatus = { type: "presence"; userId: string; threads: string[] | null };
export type RelayEvent =
  | PeerStatus
  | { type: "disconnect" | "notification" | "inbox_ping"; userId: string }
  | { type: "sync"; conversationId: string }
  | { type: "typing"; conversationId: string; userId: string };

export const MAX_GLOBAL_SSE_STREAMS = 2000;
let activeStreamCount = 0;

export function broadcastChatMessage(conversationId: string, message: ChatMessagePayload) {
  globalRef.__geldesatRelay__?.({ type: "sync", conversationId });
  chatBus?.emit(`chat:${conversationId}`, {
    type: "message",
    conversationId,
    message,
  });
}

export function broadcastChatUpdate(conversationId: string, message: ChatMessagePayload) {
  globalRef.__geldesatRelay__?.({ type: "sync", conversationId });
  chatBus?.emit(`chat:${conversationId}`, { type: "message_update", conversationId, message });
}

export function broadcastChatRead(conversationId: string, reads: { id: string; read_at: string }[]) {
  globalRef.__geldesatRelay__?.({ type: "sync", conversationId });
  chatBus?.emit(`chat:${conversationId}`, {
    type: "read",
    conversationId,
    reads,
  });
}

export function broadcastTyping(conversationId: string, userId: string) {
  globalRef.__geldesatRelay__?.({ type: "typing", conversationId, userId });
  chatBus?.emit(`chat:${conversationId}`, { type: "typing", conversationId, userId });
}

export function broadcastUserInbox(userId: string, event: UserInboxEvent) {
  globalRef.__geldesatRelay__?.({ type: event.type === "notification" ? "notification" : "inbox_ping", userId });
  chatBus?.emit(`user:${userId}`, event);
}

// Local tab counts are kept separately from expiring remote snapshots.
const presence = (globalRef.__geldesatPresence__ ??= { online: new Map(), viewing: new Map() });

/** Register an open stream; returns the function that unregisters it. */
export function trackPresence(userId: string, conversationId: string | null): () => void {
  presence.online.set(userId, (presence.online.get(userId) ?? 0) + 1);
  if (conversationId) {
    const threads = presence.viewing.get(userId) ?? new Map<string, number>();
    threads.set(conversationId, (threads.get(conversationId) ?? 0) + 1);
    presence.viewing.set(userId, threads);
  }
  announce(userId);
  let done = false;
  return () => {
    if (done) return;
    done = true;
    const n = (presence.online.get(userId) ?? 1) - 1;
    if (n > 0) presence.online.set(userId, n);
    else presence.online.delete(userId);
    if (conversationId) {
      const threads = presence.viewing.get(userId);
      const c = (threads?.get(conversationId) ?? 1) - 1;
      if (threads && c > 0) threads.set(conversationId, c);
      else threads?.delete(conversationId);
      if (threads && !threads.size) presence.viewing.delete(userId);
    }
    announce(userId);
  };
}

export function isOnline(userId: string): boolean {
  return presence.online.has(userId) || remote.has(userId);
}

/** True while the user has this chat open in some tab (so a notification would be noise). */
export function isViewingConversation(userId: string, conversationId: string): boolean {
  return Boolean(presence.viewing.get(userId)?.has(conversationId)) || remote.has(userId, conversationId);
}

const MAX_SSE_PER_USER = 8;
const userStreams = (globalRef.__geldesatSseStreams__ ??= new Map<string, Set<() => void>>());

/** Track an active SSE stream closer for `userId`, closing the oldest if the per-user cap is exceeded. */
export function registerUserStream(userId: string, close: () => void): (() => void) | null {
  if (activeStreamCount >= MAX_GLOBAL_SSE_STREAMS) return null;
  let set = userStreams.get(userId);
  if (!set) {
    set = new Set();
    userStreams.set(userId, set);
  }
  while (set.size >= MAX_SSE_PER_USER) {
    const oldest = set.values().next().value;
    if (!oldest) break;
    set.delete(oldest);
    activeStreamCount = Math.max(0, activeStreamCount - 1);
    try {
      oldest();
    } catch {
      // already closed
    }
  }
  set.add(close);
  activeStreamCount += 1;
  return () => {
    const current = userStreams.get(userId);
    if (!current || !current.delete(close)) return;
    activeStreamCount = Math.max(0, activeStreamCount - 1);
    if (current.size === 0) userStreams.delete(userId);
  };
}

/** Force-close all active SSE streams for `userId` (e.g. on ban or session revocation). */
export function disconnectUserStreams(userId: string): void {
  globalRef.__geldesatRelay__?.({ type: "disconnect", userId });
  closeLocalStreams(userId);
}

function closeLocalStreams(userId: string): void {
  const set = userStreams.get(userId);
  if (!set) return;
  userStreams.delete(userId);
  activeStreamCount = Math.max(0, activeStreamCount - set.size);
  for (const close of set) {
    try {
      close();
    } catch {
      // already closed
    }
  }
}

export class RemotePresence {
  private entries = new Map<string, Map<string, { until: number; threads: string[] }>>();
  update(peer: string, event: PeerStatus, now = Date.now()) {
    const sessions = this.entries.get(event.userId) ?? new Map();
    if (event.threads) sessions.set(peer, { until: now + 65_000, threads: event.threads });
    else sessions.delete(peer);
    if (sessions.size) this.entries.set(event.userId, sessions);
    else this.entries.delete(event.userId);
  }
  has(userId: string, thread?: string, now = Date.now()) {
    const sessions = this.entries.get(userId);
    if (!sessions) return false;
    let active = false;
    for (const [peer, state] of sessions) {
      if (state.until <= now) sessions.delete(peer);
      else if (!thread || state.threads.includes(thread)) active = true;
    }
    if (!sessions.size) this.entries.delete(userId);
    return active;
  }
  sweep() {
    for (const id of this.entries.keys()) this.has(id);
  }
}

const remote = (globalRef.__geldesatPeers__ ??= new RemotePresence());
function announce(userId: string) {
  globalRef.__geldesatRelay__?.({
    type: "presence",
    userId,
    threads: presence.online.has(userId) ? [...(presence.viewing.get(userId)?.keys() ?? [])] : null,
  });
}
export function refreshPresence() {
  remote.sweep();
  for (const id of presence.online.keys()) announce(id);
}

export function installRelay(send: (event: RelayEvent) => void) {
  globalRef.__geldesatRelay__ = send;
}

// Remote events only invalidate local data. Clients re-read through the authenticated API.
export function receiveRelay(peer: string, event: RelayEvent) {
  switch (event.type) {
    case "presence":
      remote.update(peer, event);
      break;
    case "disconnect":
      closeLocalStreams(event.userId);
      break;
    case "sync":
    case "typing":
      chatBus?.emit(`chat:${event.conversationId}`, event);
      break;
    case "inbox_ping":
    case "notification":
      chatBus?.emit(`user:${event.userId}`, { type: event.type });
      break;
  }
}
