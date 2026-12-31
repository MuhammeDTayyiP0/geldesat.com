import { Client, type Pool } from "pg";
import { z } from "zod";
import { installRelay, receiveRelay, refreshPresence, type RelayEvent } from "./chat-bus";

const id = z.string().min(1).max(256);
const packet = z.object({
  peer: z.string().uuid(),
  events: z
    .array(
      z.discriminatedUnion("type", [
        z.object({ type: z.literal("presence"), userId: id, threads: z.array(id).max(8).nullable() }),
        z.object({ type: z.enum(["inbox_ping", "notification", "disconnect"]), userId: id }),
        z.object({ type: z.literal("sync"), conversationId: id }),
        z.object({ type: z.literal("typing"), conversationId: id, userId: id }),
      ]),
    )
    .max(128),
});

/** Only identifiers and invalidations cross PostgreSQL, never messages or read receipts. */
export function startChatRelay(pool: Pool, connectionString: string) {
  const peer = crypto.randomUUID();
  const pending = new Map<string, RelayEvent>();
  let scheduled = false;
  function flush() {
    scheduled = false;
    let events: RelayEvent[] = [];
    let size = 0;
    function send() {
      if (!events.length) return;
      const payload = JSON.stringify({ peer, events });
      void pool.query("select pg_notify('geldesat_chat_v1',$1)", [payload]).catch(() => console.warn("[chat] relay send failed"));
      events = [];
      size = 0;
    }
    for (const event of pending.values()) {
      const bytes = Buffer.byteLength(JSON.stringify(event)) + 1;
      if (size + bytes > 7400 || events.length >= 128) send();
      if (bytes > 7400) continue;
      events.push(event);
      size += bytes;
    }
    pending.clear();
    send();
  }
  installRelay((event) => {
    const key = event.type === "presence" ? "presence:" + event.userId : JSON.stringify(event);
    pending.set(key, event);
    if (!scheduled) {
      scheduled = true;
      setTimeout(flush, 25).unref();
    }
  });
  // LISTEN needs a persistent session, separate from the shared query pool.
  let delay = 1000;
  const connect = async () => {
    const listener = new Client({ connectionString, connectionTimeoutMillis: 10_000, keepAlive: true });
    let closed = false;
    const retry = () => {
      if (closed) return;
      closed = true;
      console.warn("[chat] relay disconnected, retrying");
      void listener.end().catch(() => undefined);
      setTimeout(connect, delay).unref();
      delay = Math.min(30_000, delay * 2);
    };
    listener.on("error", retry);
    listener.on("end", retry);
    listener.on("notification", ({ channel, payload }) => {
      if (channel !== "geldesat_chat_v1" || !payload) return;
      try {
        const data = packet.safeParse(JSON.parse(payload));
        if (!data.success || data.data.peer === peer) return;
        for (const event of data.data.events) receiveRelay(data.data.peer, event);
      } catch {
        console.warn("[chat] invalid relay event");
      }
    });
    try {
      await listener.connect();
      await listener.query("listen geldesat_chat_v1");
      delay = 1000;
      refreshPresence();
    } catch {
      retry();
    }
  };
  void connect();
  setInterval(refreshPresence, 20_000).unref();
}
