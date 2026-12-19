import { beforeEach, describe, expect, it, vi } from "vitest";
import { localDateString } from "~/shared/date";
import type { PublicAttendanceRow } from "~/shared/types";
import {
  autoCloseExpiredSessions,
  loadPublicRows,
} from "../services/attendance";
import {
  LiveHub,
  authorizeUpgrade,
  installLiveBridge,
  resetLiveBridgeForTests,
} from "./hub";
import { resetAllRateLimits } from "./rate-limit";

const settingsMock = vi.hoisted(() => ({
  showPublicAttendance: true,
}));

vi.mock("../services/settings", () => ({
  getSettings: vi.fn(async () => ({
    timezone: "Asia/Tehran",
    showPublicAttendance: settingsMock.showPublicAttendance,
  })),
}));

vi.mock("../services/attendance", () => ({
  loadPublicRows: vi.fn(async () => [] as PublicAttendanceRow[]),
  autoCloseExpiredSessions: vi.fn(async () => 0),
}));

const ROW: PublicAttendanceRow = {
  ref: "student-1",
  firstName: "علی",
  lastName: "رضایی",
  seatNo: 7,
  sortKey: "a-7",
  entry1: "2026-12-08T07:30:00.000Z",
  exit1: null,
  entry2: null,
  exit2: null,
};

function fakeSocket() {
  const sent: string[] = [];
  let onMessage: ((data: string) => void) | undefined;
  let onClose: (() => void) | undefined;
  let failSend = false;

  const socket = {
    send(payload: string) {
      if (failSend) throw new Error("socket gone");
      sent.push(payload);
    },
    close: vi.fn(),
    onMessage(handler: (data: string) => void) {
      onMessage = handler;
    },
    onClose(handler: () => void) {
      onClose = handler;
    },
  };

  return {
    socket,
    sent,
    messages: () => sent.map((raw) => JSON.parse(raw) as Record<string, unknown>),
    receive: (data: string) => onMessage?.(data),
    disconnect: () => onClose?.(),
    failOnSend() {
      failSend = true;
    },
  };
}

const today = () => localDateString(new Date(), "Asia/Tehran");

beforeEach(() => {
  settingsMock.showPublicAttendance = true;
  resetAllRateLimits();
  resetLiveBridgeForTests();
  vi.clearAllMocks();
});

describe("LiveHub", () => {
  it("greets a new board with a snapshot of today", async () => {
    const hub = new LiveHub();
    const board = fakeSocket();
    hub.attach(board.socket);

    await vi.waitFor(() => expect(board.sent).toHaveLength(1));
    const [message] = board.messages();
    expect(message.type).toBe("snapshot");
    expect(message.date).toBe(today());
    expect(message.timeZone).toBe("Asia/Tehran");
    expect(message.rows).toEqual([]);
    hub.closeAll();
  });

  it("answers ping with pong and resync with a fresh snapshot", async () => {
    const hub = new LiveHub();
    const board = fakeSocket();
    hub.attach(board.socket);
    await vi.waitFor(() => expect(board.sent).toHaveLength(1));

    board.receive(JSON.stringify({ type: "ping" }));
    await vi.waitFor(() => expect(board.sent).toHaveLength(2));
    expect(board.messages()[1]).toEqual({ type: "pong" });

    board.receive(JSON.stringify({ type: "resync" }));
    await vi.waitFor(() => expect(board.sent).toHaveLength(3));
    expect(board.messages()[2].type).toBe("snapshot");
    hub.closeAll();
  });

  it("ignores frames that are not a known client message", async () => {
    const hub = new LiveHub();
    const board = fakeSocket();
    hub.attach(board.socket);
    await vi.waitFor(() => expect(board.sent).toHaveLength(1));

    board.receive("not json at all");
    board.receive(JSON.stringify({ type: "nonsense" }));
    await new Promise((resolve) => setTimeout(resolve, 10));
    expect(board.sent).toHaveLength(1);
    hub.closeAll();
  });

  it("fans an incremental change out to every open board", async () => {
    const hub = new LiveHub();
    const first = fakeSocket();
    const second = fakeSocket();
    hub.attach(first.socket);
    hub.attach(second.socket);
    await vi.waitFor(() => {
      expect(first.sent).toHaveLength(1);
      expect(second.sent).toHaveLength(1);
    });

    await hub.publish({ kind: "upsert", date: today(), row: ROW });

    await vi.waitFor(() => {
      expect(first.messages().at(-1)).toMatchObject({
        type: "upsert",
        date: today(),
        row: { ref: "student-1", seatNo: 7 },
      });
      expect(second.messages().at(-1)).toMatchObject({ type: "upsert" });
    });
    expect(hub.connectionCount).toBe(2);
    hub.closeAll();
  });

  it("sends a full snapshot when the change belongs to another date", async () => {
    const hub = new LiveHub();
    const board = fakeSocket();
    hub.attach(board.socket);
    await vi.waitFor(() => expect(board.sent).toHaveLength(1));

    await hub.publish({ kind: "remove", date: "1999-01-01", ref: "student-1" });

    await vi.waitFor(() => expect(board.sent).toHaveLength(2));
    expect(board.messages()[1]).toMatchObject({
      type: "snapshot",
      date: today(),
    });
    hub.closeAll();
  });

  it("does not touch the database when nothing is connected", async () => {
    const hub = new LiveHub();
    await hub.publish({ kind: "upsert", date: today(), row: ROW });
    expect(loadPublicRows).not.toHaveBeenCalled();
    expect(hub.connectionCount).toBe(0);
  });

  it("sweeps expired sessions while boards are connected and stops after the last leaves", async () => {
    vi.useFakeTimers();
    const hub = new LiveHub();
    try {
      const board = fakeSocket();
      hub.attach(board.socket);

      await vi.advanceTimersByTimeAsync(15_000);
      expect(autoCloseExpiredSessions).toHaveBeenCalledTimes(1);
      expect(loadPublicRows).toHaveBeenCalledTimes(1);

      board.disconnect();
      await vi.advanceTimersByTimeAsync(30_000);
      expect(autoCloseExpiredSessions).toHaveBeenCalledTimes(1);
      expect(loadPublicRows).toHaveBeenCalledTimes(1);
    } finally {
      hub.closeAll();
      vi.useRealTimers();
    }
  });

  it("drops a socket whose send throws instead of failing the broadcast", async () => {
    const hub = new LiveHub();
    const healthy = fakeSocket();
    const dying = fakeSocket();
    hub.attach(healthy.socket);
    hub.attach(dying.socket);
    await vi.waitFor(() => {
      expect(healthy.sent).toHaveLength(1);
      expect(dying.sent).toHaveLength(1);
    });

    dying.failOnSend();
    await hub.publish({ kind: "upsert", date: today(), row: ROW });

    await vi.waitFor(() => expect(healthy.sent).toHaveLength(2));
    expect(dying.socket.close).toHaveBeenCalled();
    expect(hub.connectionCount).toBe(1);
    hub.closeAll();
  });

  it("unregisters a board when its socket closes", async () => {
    const hub = new LiveHub();
    const board = fakeSocket();
    hub.attach(board.socket);
    await vi.waitFor(() => expect(hub.connectionCount).toBe(1));

    board.disconnect();
    expect(hub.connectionCount).toBe(0);
    hub.closeAll();
  });

  it("recomputes the board date on connect, so a restart is not stale", async () => {
    const hub = new LiveHub();
    const board = fakeSocket();
    hub.attach(board.socket);
    await vi.waitFor(() => expect(board.sent).toHaveLength(1));

    await hub.publish({ kind: "remove", date: today(), ref: "student-1" });
    await vi.waitFor(() => expect(board.sent).toHaveLength(2));
    expect(board.messages()[1]).toMatchObject({
      type: "remove",
      date: today(),
      ref: "student-1",
    });
    hub.closeAll();
  });
});

describe("LiveHub public-board toggle", () => {
  it("streams no rows and clears boards when switched off", async () => {
    const hub = new LiveHub();
    const board = fakeSocket();
    hub.attach(board.socket);
    await vi.waitFor(() => expect(board.sent).toHaveLength(1));

    settingsMock.showPublicAttendance = false;
    await hub.publish({ kind: "upsert", date: today(), row: ROW });

    await vi.waitFor(() => expect(board.sent.length).toBeGreaterThan(1));
    const last = board.messages().at(-1) as { type: string; rows: unknown[] };
    expect(last.type).toBe("snapshot");
    expect(last.rows).toEqual([]);
    hub.closeAll();
  });
});

describe("authorizeUpgrade", () => {
  it("allows a same-origin connection", async () => {
    const verdict = await authorizeUpgrade({
      origin: "http://46.105.244.191:3000",
      host: "46.105.244.191:3000",
      ip: "203.0.113.9",
    });
    expect(verdict).toEqual({ ok: true });
  });

  it("allows a client that sends no Origin, such as curl", async () => {
    const verdict = await authorizeUpgrade({
      origin: null,
      host: "46.105.244.191:3000",
      ip: "203.0.113.9",
    });
    expect(verdict).toEqual({ ok: true });
  });

  it("refuses another origin", async () => {
    const verdict = await authorizeUpgrade({
      origin: "https://evil.example",
      host: "46.105.244.191:3000",
      ip: "203.0.113.9",
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.status).toBe(403);
  });

  it("refuses an Origin it cannot even parse", async () => {
    const verdict = await authorizeUpgrade({
      origin: "not a url",
      host: "46.105.244.191:3000",
      ip: "203.0.113.9",
    });
    expect(verdict.ok).toBe(false);
    if (!verdict.ok) expect(verdict.status).toBe(403);
  });

  it("cuts off an IP that opens sockets faster than the budget allows", async () => {
    const ip = "198.51.100.4";
    for (let i = 0; i < 60; i += 1) {
      const verdict = await authorizeUpgrade({ origin: null, host: null, ip });
      expect(verdict.ok).toBe(true);
    }
    const blocked = await authorizeUpgrade({ origin: null, host: null, ip });
    expect(blocked.ok).toBe(false);
    if (!blocked.ok) {
      expect(blocked.status).toBe(429);
      expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
    }
    // A different IP is unaffected.
    const other = await authorizeUpgrade({
      origin: null,
      host: null,
      ip: "198.51.100.5",
    });
    expect(other).toEqual({ ok: true });
  });
});

describe("installLiveBridge", () => {
  it("publishes through the hub the bridge points at", async () => {
    const bridge = installLiveBridge();
    expect(typeof bridge.attach).toBe("function");
    expect(typeof bridge.authorize).toBe("function");

    const board = fakeSocket();
    bridge.attach(board.socket);
    await vi.waitFor(() => expect(board.sent).toHaveLength(1));
    expect(board.messages()[0].type).toBe("snapshot");
  });

  it("installs exactly once", () => {
    const first = installLiveBridge();
    expect(installLiveBridge()).toBe(first);
  });

  it("clears the global on reset", () => {
    installLiveBridge();
    resetLiveBridgeForTests();
    expect(
      (globalThis as { __campLiveState?: unknown }).__campLiveState,
    ).toBeUndefined();
  });
});
