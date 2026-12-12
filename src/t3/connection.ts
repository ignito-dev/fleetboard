// One live, read-only connection to a T3 Code server. It keeps that machine's thread
// summaries current from the shell stream and polls host load, reconnecting on its own.
//
// The server speaks Effect RPC as JSON over a WebSocket. A bearer token cannot be sent on
// the upgrade, so it is first exchanged over HTTP for a short-lived ticket.

import { setTimeout as sleep } from "node:timers/promises";

import { applyShellItem } from "./shell.ts";
import {
  ORCHESTRATION_PROTOCOL_VERSION,
  type EnvironmentDescriptor,
  type HostResources,
  type ProjectShell,
  type ShellStreamItem,
  type ThreadShell,
} from "./wire.ts";

const HOST_POLL_MS = 15_000;
const REPLY_TIMEOUT_MS = 20_000;
const HTTP_TIMEOUT_MS = 10_000;
const RETRY_MIN_MS = 1_000;
const RETRY_MAX_MS = 30_000;
// A rejected token or a protocol mismatch will not fix itself; check back slowly.
const RETRY_BLOCKED_MS = 5 * 60_000;

const SHELL_REQUEST_ID = "1";

export interface MachineConfig {
  readonly id: string;
  readonly url: string;
  readonly token: string;
  readonly name?: string;
}

export type ConnectionPhase = "connecting" | "online" | "offline" | "unauthorized" | "incompatible";

export interface MachineState {
  readonly id: string;
  environmentId: string | null;
  label: string;
  serverVersion: string | null;
  phase: ConnectionPhase;
  error: string | null;
  lastSeenAt: number | null;
  offlineSince: number | null;
  host: HostResources | null;
  readonly threads: Map<string, ThreadShell>;
  readonly projects: Map<string, ProjectShell>;
}

interface SessionEnd {
  readonly reachedOnline: boolean;
  readonly blocked?: "unauthorized" | "incompatible";
  readonly error?: string;
}

type ServerMessage =
  | { readonly _tag: "Chunk"; readonly requestId: string; readonly values: ReadonlyArray<unknown> }
  | { readonly _tag: "Exit"; readonly requestId: string; readonly exit: RpcExit }
  | { readonly _tag: "Defect"; readonly defect: unknown }
  | { readonly _tag: string };

type RpcExit =
  | { readonly _tag: "Success"; readonly value: unknown }
  | { readonly _tag: "Failure"; readonly cause: unknown };

function describeFailure(cause: unknown): string {
  const first = Array.isArray(cause) ? cause[0] : cause;
  const error = (first as { error?: { message?: string; _tag?: string } } | undefined)?.error;
  return error?.message ?? error?._tag ?? JSON.stringify(cause).slice(0, 200);
}

// fetch reports every network failure as "fetch failed"; the useful part is the cause's code.
function describeNetworkError(cause: unknown): string {
  if (!(cause instanceof Error)) return String(cause);
  const code = (cause.cause as { code?: string } | undefined)?.code;
  return code ?? cause.message;
}

export class MachineConnection {
  readonly state: MachineState;
  readonly #config: MachineConfig;
  readonly #onChange: () => void;
  readonly #stop = new AbortController();
  #socket: WebSocket | null = null;

  constructor(config: MachineConfig, onChange: () => void) {
    this.#config = config;
    this.#onChange = onChange;
    this.state = {
      id: config.id,
      environmentId: null,
      label: config.name ?? config.url,
      serverVersion: null,
      phase: "connecting",
      error: null,
      lastSeenAt: null,
      offlineSince: null,
      host: null,
      threads: new Map(),
      projects: new Map(),
    };
  }

  start(): void {
    void this.#run();
  }

  stop(): void {
    this.#stop.abort();
    this.#socket?.close();
  }

  async #run(): Promise<void> {
    let retryMs = RETRY_MIN_MS;
    while (!this.#stop.signal.aborted) {
      const end = await this.#session().catch(
        (cause: unknown): SessionEnd => ({
          reachedOnline: false,
          error: `could not reach the machine (${describeNetworkError(cause)})`,
        }),
      );
      if (this.#stop.signal.aborted) return;

      // Rows from before the drop stay readable; the phase says they are no longer live.
      const phase = end.blocked ?? "offline";
      this.state.phase = phase;
      this.state.error = end.error ?? null;
      this.state.offlineSince = phase === "offline" ? (this.state.offlineSince ?? Date.now()) : null;
      this.#onChange();

      if (end.reachedOnline) retryMs = RETRY_MIN_MS;
      const wait = end.blocked ? RETRY_BLOCKED_MS : retryMs;
      retryMs = Math.min(retryMs * 2, RETRY_MAX_MS);
      await sleep(wait, undefined, { signal: this.#stop.signal }).catch(() => undefined);
    }
  }

  async #session(): Promise<SessionEnd> {
    const base = this.#config.url.replace(/\/+$/, "");

    const descriptorResponse = await fetch(`${base}/.well-known/t3/environment`, {
      signal: AbortSignal.any([this.#stop.signal, AbortSignal.timeout(HTTP_TIMEOUT_MS)]),
      redirect: "error",
    });
    if (!descriptorResponse.ok) {
      return { reachedOnline: false, error: `descriptor answered ${descriptorResponse.status}` };
    }
    const descriptor = (await descriptorResponse.json()) as EnvironmentDescriptor;
    this.state.environmentId = descriptor.environmentId ?? null;
    this.state.label = this.#config.name ?? descriptor.label;
    this.state.serverVersion = descriptor.serverVersion;
    const protocol = descriptor.orchestrationProtocolVersion;
    if (protocol !== undefined && protocol !== ORCHESTRATION_PROTOCOL_VERSION) {
      return {
        reachedOnline: false,
        blocked: "incompatible",
        error: `server speaks protocol ${protocol}; this hub speaks ${ORCHESTRATION_PROTOCOL_VERSION}`,
      };
    }

    const ticketResponse = await fetch(`${base}/api/auth/websocket-ticket/rpc`, {
      method: "POST",
      headers: { authorization: `Bearer ${this.#config.token}` },
      signal: AbortSignal.any([this.#stop.signal, AbortSignal.timeout(HTTP_TIMEOUT_MS)]),
      redirect: "error",
    });
    if (ticketResponse.status === 401 || ticketResponse.status === 403) {
      return {
        reachedOnline: false,
        blocked: "unauthorized",
        error: "token rejected; issue a new one on this machine",
      };
    }
    if (!ticketResponse.ok) {
      return { reachedOnline: false, error: `ticket request answered ${ticketResponse.status}` };
    }
    const { ticket } = (await ticketResponse.json()) as { ticket: string };

    const socketUrl = new URL("/ws", base);
    socketUrl.protocol = socketUrl.protocol === "https:" ? "wss:" : "ws:";
    socketUrl.searchParams.set("orchestrationProtocol", String(ORCHESTRATION_PROTOCOL_VERSION));
    socketUrl.searchParams.set("wsTicket", ticket);

    this.#stop.signal.throwIfAborted();
    return this.#socketSession(socketUrl);
  }

  #socketSession(socketUrl: URL): Promise<SessionEnd> {
    return new Promise((resolve) => {
      const socket = new WebSocket(socketUrl);
      socket.binaryType = "arraybuffer";
      this.#socket = socket;

      let reachedOnline = false;
      let error: string | undefined;
      let blocked: SessionEnd["blocked"];
      let nextRequestId = 2;
      let pollTimer: NodeJS.Timeout | undefined;
      const replyTimers = new Map<string, NodeJS.Timeout>();

      const send = (message: unknown) => socket.send(JSON.stringify(message));
      const fail = (reason: string) => {
        error = reason;
        socket.close();
      };

      // The load poll doubles as the liveness check: a half-open socket never answers it.
      const pollHost = () => {
        const id = String(nextRequestId++);
        replyTimers.set(
          id,
          setTimeout(() => fail("server stopped answering"), REPLY_TIMEOUT_MS),
        );
        send({ _tag: "Request", id, tag: "server.getHostResources", payload: {}, headers: [] });
      };

      socket.addEventListener("open", () => {
        send({
          _tag: "Request",
          id: SHELL_REQUEST_ID,
          tag: "orchestration.subscribeShell",
          payload: { omitIdleSubagents: true, omitOlderSettled: true },
          headers: [],
        });
        pollHost();
        pollTimer = setInterval(pollHost, HOST_POLL_MS);
      });

      socket.addEventListener("message", (event) => {
        const text =
          typeof event.data === "string"
            ? event.data
            : Buffer.from(event.data as ArrayBuffer).toString("utf8");
        let parsed: unknown;
        try {
          parsed = JSON.parse(text);
        } catch {
          return fail("server sent a frame that is not JSON");
        }
        for (const message of (Array.isArray(parsed) ? parsed : [parsed]) as ServerMessage[]) {
          if (message._tag === "Chunk" && "values" in message) {
            if (message.requestId !== SHELL_REQUEST_ID) continue;
            for (const item of message.values as ShellStreamItem[]) {
              if (item.kind === "snapshot-required") return fail("server asked for a fresh snapshot");
              if (item.kind === "snapshot" && item.resolvedRepositoryIdentityRoots === undefined) {
                reachedOnline = true;
                this.state.phase = "online";
                this.state.error = null;
                this.state.offlineSince = null;
              }
              applyShellItem(this.state, item);
            }
            send({ _tag: "Ack", requestId: message.requestId });
            this.state.lastSeenAt = Date.now();
            this.#onChange();
          } else if (message._tag === "Exit" && "exit" in message) {
            clearTimeout(replyTimers.get(message.requestId));
            replyTimers.delete(message.requestId);
            const failure =
              message.exit._tag === "Failure" ? describeFailure(message.exit.cause) : null;
            if (message.requestId === SHELL_REQUEST_ID) {
              if (failure?.includes("scope")) blocked = "unauthorized";
              return fail(failure ?? "thread stream ended");
            }
            if (message.exit._tag === "Success") {
              this.state.host = message.exit.value as HostResources;
              this.state.lastSeenAt = Date.now();
              this.#onChange();
            }
          } else if (message._tag === "Defect") {
            return fail("server reported a protocol defect");
          }
        }
      });

      socket.addEventListener("close", () => {
        clearInterval(pollTimer);
        for (const timer of replyTimers.values()) clearTimeout(timer);
        this.#socket = null;
        resolve({
          reachedOnline,
          ...(blocked ? { blocked } : {}),
          error: error ?? (reachedOnline ? "connection closed" : "could not open the connection"),
        });
      });
    });
  }
}
