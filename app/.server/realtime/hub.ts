import { localDateString, nextLocalMidnightUtc } from "~/shared/date";
import type { LiveEvent, LiveServerMessage } from "~/shared/types";
import { autoCloseExpiredSessions, loadPublicRows } from "../services/attendance";
import { getSettings } from "../services/settings";
import { consumeRateLimit } from "./rate-limit";
import { setLivePublisher } from "./publish";

/**
 * The WebSocket half of the live attendance board.
 *
 * On Cloudflare this lived in `LiveAttendanceDO`: the Durable Object accepted
 * the upgrade, held the open sockets and ran a per-object alarm at local
 * midnight. Self-hosted there is no isolate to own the sockets, so the state
 * lives here instead and `server.mjs` hands us the sockets it accepts:
 *
 *   server.mjs  --upgrade-->  globalThis.__campLiveBridge.attach(socket)
 *   attendance  --publish-->  setLivePublisher(hub)  -->  every socket
 *
 * The bridge is installed on `globalThis` because the two sides meet across a
 * module boundary: `server.mjs` is plain Node ESM and cannot import the app's
 * aliased TypeScript, while the hub needs the app's database and settings.
 * One process, one global, no shared import.
 */

/** The transport-neutral socket the Node server hands over. */
export type LiveSocket = {
  send(payload: string): void;
  /** Bytes queued but not yet flushed, when the transport exposes it. */
  bufferedAmount?: () => number;
  close(code?: number, reason?: string): void;
  onMessage(handler: (data: string) => void): void;
  onClose(handler: () => void): void;
};

export type UpgradeCheck = {
  /** `Origin` header, or null when the client did not send one. */
  origin: string | null;
  /** `Host` header the request arrived with. */
  host: string | null;
  ip: string;
};

export type UpgradeVerdict =
  | { ok: true }
  | {
      ok: false;
      status: number;
      message: string;
      retryAfterSeconds?: number;
    };

/**
 * What the Node server is allowed to reach through the global: the bridge
 * itself, plus the hub behind it for diagnostics and tests.
 */
export type LiveBridge = {
  attach(socket: LiveSocket): void;
  authorize(check: UpgradeCheck): Promise<UpgradeVerdict>;
};


/** Mirrors the Durable Object's limit: 60 new sockets per IP per minute. */
const CONNECT_LIMIT = 60;
const CONNECT_WINDOW_MS = 60_000;

function hostOf(origin: string): string | null {
  try {
    return new URL(origin).host;
  } catch {
    return null;
  }
}

/**
 * Same two gates the Cloudflare route applied before it handed the socket to
 * the Durable Object: same-origin, then the connection budget.
 */
export async function authorizeUpgrade(
  check: UpgradeCheck,
): Promise<UpgradeVerdict> {
  if (check.origin) {
    const originHost = hostOf(check.origin);
    // A client that sends an unparseable Origin gets refused rather than
    // waved through — nothing legitimate does that.
    if (!originHost) {
      return {
        ok: false,
        status: 403,
        message: "اتصال از مبدأ مجاز نیست.",
      };
    }
    if (check.host && originHost !== check.host) {
      return {
        ok: false,
        status: 403,
        message: "اتصال از مبدأ مجاز نیست.",
      };
    }
  }

  const limit = await consumeRateLimit(
    `public:live:${check.ip}`,
    CONNECT_LIMIT,
    CONNECT_WINDOW_MS,
  );
  if (!limit.allowed) {
    return {
      ok: false,
      status: 429,
      message: "تعداد اتصال‌ها زیاد است.",
      retryAfterSeconds: Math.max(1, Math.ceil(limit.retryAfterMs / 1000)),
    };
  }
  return { ok: true };
}

/** Client messages, as understood by the original Durable Object. */
function parseClientMessage(raw: string): { type?: string } | null {
  if (raw.length > 4_096) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object") return null;
    return parsed as { type?: string };
  } catch {
    return null;
  }
}

const MAX_SOCKETS = 500;
const MAX_BUFFERED_BYTES = 1_048_576;
const RESYNC_MIN_INTERVAL_MS = 5_000;
const PING_MIN_INTERVAL_MS = 1_000;
/** How often connected boards check for open sessions past their window end. */
const AUTO_CLOSE_SWEEP_MS = 15_000;

export class LiveHub {
  private readonly sockets = new Set<LiveSocket>();
  private readonly lastResyncAt = new WeakMap<LiveSocket, number>();
  private readonly lastPingAt = new WeakMap<LiveSocket, number>();
  /** The local date every open board is currently showing. */
  private currentDate: string | null = null;
  private midnightTimer: ReturnType<typeof setTimeout> | undefined;
  private autoCloseTimer: ReturnType<typeof setInterval> | undefined;
  /** Set while the midnight task is running so attaches do not double-arm it. */
  private arming = false;

  get connectionCount(): number {
    return this.sockets.size;
  }

  attach(socket: LiveSocket): void {
    if (this.sockets.size >= MAX_SOCKETS) {
      this.safeClose(socket, 1013, "too many connections");
      return;
    }
    this.sockets.add(socket);
    socket.onMessage((data) => {
      void this.onClientMessage(socket, data);
    });
    socket.onClose(() => {
      this.sockets.delete(socket);
      if (this.sockets.size === 0) this.clearAutoClose();
    });

    void this.sendSnapshot(socket);
    // Re-arm on every attach: `getSettings` reads the timezone from the
    // database, so an admin who changed it is picked up by the next board
    // that connects instead of waiting for the old midnight.
    void this.armMidnight();
    this.armAutoClose();
  }

  async publish(event: LiveEvent): Promise<void> {
    // Nothing to keep fresh. The next connection takes a full snapshot, so
    // skipping the read here costs nothing and keeps idle servers off the DB.
    if (this.sockets.size === 0) return;

    // Public board switched off: never stream rows; clear open boards with an
    // empty snapshot instead so a toggle-off takes effect immediately.
    const settings = await getSettings(true);
    if (!settings.showPublicAttendance) {
      this.broadcast(await this.buildSnapshot());
      return;
    }

    try {
      if (this.currentDate !== event.date || (event.kind === "remove" && event.ref === "__settings__")) {
        this.broadcast(await this.buildSnapshot());
        return;
      }
      if (event.kind === "upsert") {
        this.broadcast({
          type: "upsert",
          date: event.date,
          row: event.row,
        });
      } else {
        this.broadcast({
          type: "remove",
          date: event.date,
          ref: event.ref,
        });
      }
    } catch (error) {
      // A failed incremental publish must not leave every open board stale:
      // fall back to a full snapshot on the next successful attempt.
      console.error("live publish failed, sending snapshot", error);
      try {
        this.broadcast(await this.buildSnapshot());
      } catch (snapshotError) {
        console.error("live snapshot recovery failed", snapshotError);
      }
    }
  }

  /** Closes every socket — used on shutdown and between test cases. */
  closeAll(code = 1001, reason = "server shutting down"): void {
    for (const socket of [...this.sockets]) {
      this.sockets.delete(socket);
      this.safeClose(socket, code, reason);
    }
    this.clearMidnight();
    this.clearAutoClose();
    this.currentDate = null;
  }

  private armAutoClose(): void {
    if (this.autoCloseTimer !== undefined) return;
    this.autoCloseTimer = setInterval(() => {
      if (this.sockets.size === 0) {
        this.clearAutoClose();
        return;
      }
      void (async () => {
        try {
          await autoCloseExpiredSessions();
        } catch (error) {
          console.error("live auto-close sweep failed", error);
        }
      })();
    }, AUTO_CLOSE_SWEEP_MS);
    // Connected boards may keep the hub alive; the timer itself must not hold
    // the Node process open on its own.
    (this.autoCloseTimer as { unref?: () => void }).unref?.();
  }

  private clearAutoClose(): void {
    if (this.autoCloseTimer !== undefined) {
      clearInterval(this.autoCloseTimer);
      this.autoCloseTimer = undefined;
    }
  }

  private async onClientMessage(
    socket: LiveSocket,
    raw: string,
  ): Promise<void> {
    const message = parseClientMessage(raw);
    if (!message) return;
    const now = Date.now();
    if (message.type === "ping") {
      if (now - (this.lastPingAt.get(socket) ?? 0) < PING_MIN_INTERVAL_MS) {
        return;
      }
      this.lastPingAt.set(socket, now);
      this.safeSend(socket, JSON.stringify({ type: "pong" }));
    } else if (message.type === "resync") {
      // A snapshot is a DB read + full serialization; one socket must not be
      // able to force that work in a tight loop.
      if (now - (this.lastResyncAt.get(socket) ?? 0) < RESYNC_MIN_INTERVAL_MS) {
        return;
      }
      this.lastResyncAt.set(socket, now);
      await this.sendSnapshot(socket);
    }
  }

  private async sendSnapshot(socket: LiveSocket): Promise<void> {
    try {
      this.safeSend(socket, JSON.stringify(await this.buildSnapshot()));
    } catch (error) {
      console.error("live snapshot failed", error);
      this.safeClose(socket, 1011, "snapshot failed");
    }
  }

  private async buildSnapshot(): Promise<LiveServerMessage> {
    const settings = await getSettings(true);
    const date = localDateString(new Date(), settings.timezone);
    const rows = settings.showPublicAttendance ? await loadPublicRows(date) : [];
    this.currentDate = date;
    return { type: "snapshot", date, timeZone: settings.timezone, rows };
  }

  private broadcast(message: LiveServerMessage): void {
    const payload = JSON.stringify(message);
    for (const socket of [...this.sockets]) {
      this.safeSend(socket, payload);
    }
  }

  private safeSend(socket: LiveSocket, payload: string): void {
    try {
      if ((socket.bufferedAmount?.() ?? 0) > MAX_BUFFERED_BYTES) {
        this.sockets.delete(socket);
        this.safeClose(socket, 1011, "client too slow");
        return;
      }
      socket.send(payload);
    } catch {
      this.sockets.delete(socket);
      this.safeClose(socket, 1011, "send failed");
    }
  }

  private safeClose(socket: LiveSocket, code: number, reason: string): void {
    try {
      socket.close(code, reason);
    } catch {
      // already closed
    }
  }

  private async armMidnight(): Promise<void> {
    if (this.arming) return;
    this.arming = true;
    try {
      const settings = await getSettings(true);
      const target = nextLocalMidnightUtc(settings.timezone) + 2_000;
      const delay = Math.max(1_000, target - Date.now());
      this.clearMidnight();
      this.midnightTimer = setTimeout(() => {
        this.midnightTimer = undefined;
        void this.rollToMidnight();
      }, delay);
      // An idle board must not hold the Node process open on its own. The
      // cast keeps this compiling under both the DOM and Node timer types.
      (this.midnightTimer as { unref?: () => void }).unref?.();
    } catch (error) {
      console.error("live midnight scheduling failed", error);
    } finally {
      this.arming = false;
    }
  }

  private clearMidnight(): void {
    if (this.midnightTimer !== undefined) {
      clearTimeout(this.midnightTimer);
      this.midnightTimer = undefined;
    }
  }

  private async rollToMidnight(): Promise<void> {
    try {
      const settings = await getSettings(true);
      const date = localDateString(new Date(), settings.timezone);
      this.currentDate = date;
      this.broadcast({
        type: "reset",
        date,
        timeZone: settings.timezone,
      });
    } catch (error) {
      console.error("live midnight reset failed", error);
    } finally {
      if (this.sockets.size > 0) void this.armMidnight();
    }
  }
}

type BridgeState = {
  hub: LiveHub;
  bridge: LiveBridge;
};

function state(): BridgeState {
  // Plain property name so `server.mjs` can read it with a typed literal; it
  // is set once, when the server bundle loads.
  const scope = globalThis as unknown as {
    __campLiveState?: BridgeState;
  };
  let existing = scope.__campLiveState;
  if (!existing) {
    const hub = new LiveHub();
    const bridge: LiveBridge = {
      attach: (socket) => hub.attach(socket),
      authorize: authorizeUpgrade,
    };
    existing = { hub, bridge };
    scope.__campLiveState = existing;
    // Fan-out point for the services that change attendance.
    setLivePublisher({ publish: (event) => hub.publish(event) });
  }
  return existing;
}

/**
 * Installs the bridge on `globalThis` and points `publishLive` at the hub.
 * Called once from `entry.server.tsx` when the server bundle loads.
 */
export function installLiveBridge(): LiveBridge {
  return state().bridge;
}

/** The hub behind the bridge — exported for tests and diagnostics. */
export function getLiveHub(): LiveHub {
  return state().hub;
}

/**
 * Replaces the bridge with a fresh hub. Only for tests: production code
 * installs once at boot and keeps that instance for the life of the process.
 */
export function resetLiveBridgeForTests(): void {
  const scope = globalThis as unknown as { __campLiveState?: BridgeState };
  scope.__campLiveState?.hub.closeAll(1001, "test reset");
  delete scope.__campLiveState;
  setLivePublisher(null);
}
