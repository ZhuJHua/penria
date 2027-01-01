import { type ChildProcess, spawn } from "node:child_process";
import {
  accessSync,
  constants,
  type Dirent,
  existsSync,
  mkdtempSync,
  readdirSync,
  rmSync,
} from "node:fs";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import vue from "@vitejs/plugin-vue";
import { createServer, type Plugin, type ViteDevServer } from "vite";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const ROOT = resolve(import.meta.dirname, "../..");
const HARNESS_ENTRY_URL = "/@confirm-dialog-browser-harness.ts";
const HARNESS_VIRTUAL_ID = "\0confirm-dialog-browser-harness.ts";

const HARNESS_HTML = `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <title>ConfirmDialog Browser Test</title>
    <style>
      body { margin: 0; font-family: sans-serif; }
      [data-dialog-backdrop] { position: fixed; inset: 0; z-index: 10; background: rgba(0, 0, 0, 0.25); }
      [data-dialog-surface] { position: fixed; top: 80px; left: 80px; width: 420px; padding: 24px; background: #fff; z-index: 20; }
      button { padding: 8px 16px; min-width: 80px; min-height: 36px; margin-right: 8px; }
    </style>
  </head>
  <body>
    <div id="app"></div>
    <script type="module" src="${HARNESS_ENTRY_URL}"></script>
  </body>
</html>`;

const HARNESS_MODULE = `
import { createPinia } from "pinia";
import { ConfigProvider } from "reka-ui";
import { createApp, defineComponent, h } from "vue";
import ConfirmDialog from "~/components/ui/ConfirmDialog.vue";
import { useLeaveConfirm } from "~/composables/useLeaveConfirm";

const events = [];
let settled = false;
let result = null;
let leave = null;

const App = defineComponent({
  setup() {
    leave = useLeaveConfirm();
    return () =>
      h(ConfigProvider, null, () =>
        h(ConfirmDialog, {
          open: leave.confirmOpen.value,
          title: "Leave editor?",
          message: "Unsaved changes will be lost.",
          destructive: true,
          confirmLabel: "Leave",
          cancelLabel: "Stay",
          onConfirm: () => {
            events.push("confirm");
            leave.confirmLeave();
          },
          onClose: () => {
            events.push("close");
            leave.cancelLeave();
          },
        }),
      );
  },
});

const app = createApp(App);
app.use(createPinia());
app.mount("#app");

window.__confirmHarness = {
  open() {
    events.length = 0;
    settled = false;
    result = null;
    leave.requestConfirm().then((allowed) => {
      result = allowed;
      settled = true;
    });
  },
  getState() {
    const active = document.activeElement;
    let activeRole = null;
    if (active instanceof HTMLElement) {
      if (active.hasAttribute("data-confirm-cancel")) activeRole = "cancel";
      else if (active.hasAttribute("data-confirm-action")) activeRole = "confirm";
      else if (active.hasAttribute("data-dialog-close")) activeRole = "close";
      else activeRole = active.tagName.toLowerCase();
    }
    return {
      open: leave.confirmOpen.value,
      dialogMounted: document.querySelector('[role="alertdialog"]') !== null,
      events: [...events],
      settled,
      result,
      activeRole,
    };
  },
  getCenter(selector) {
    const el = document.querySelector(selector);
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    return {
      x: rect.left + rect.width / 2,
      y: rect.top + rect.height / 2,
    };
  },
};
`;

interface HarnessState {
  open: boolean;
  dialogMounted: boolean;
  events: string[];
  settled: boolean;
  result: boolean | null;
  activeRole: string | null;
}

interface Point {
  x: number;
  y: number;
}

function isExecutable(filePath: string): boolean {
  try {
    accessSync(filePath, constants.X_OK);
    return true;
  } catch {
    return false;
  }
}

function findInPath(names: readonly string[]): string | null {
  const pathEnv = process.env.PATH ?? "";
  for (const dir of pathEnv.split(delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const candidate = join(dir, name);
      if (isExecutable(candidate)) return candidate;
    }
  }
  return null;
}

function findCachedChromium(cacheRoots: readonly string[]): string | null {
  const binaryNames = new Set(["Google Chrome for Testing", "Chromium", "chrome"]);

  const scan = (dir: string, depth: number): string | null => {
    if (depth > 5 || !existsSync(dir)) return null;
    let entries: Dirent[];
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return null;
    }
    // Prefer newer revisions (descending order) and full Chromium over headless shell.
    const sorted = [...entries].sort((a, b) => b.name.localeCompare(a.name));
    for (const entry of sorted) {
      const full = join(dir, entry.name);
      if (entry.isFile() && binaryNames.has(entry.name) && isExecutable(full)) {
        return full;
      }
      if (entry.isDirectory() && !entry.name.startsWith("chromium_headless_shell")) {
        const nested = scan(full, depth + 1);
        if (nested) return nested;
      }
    }
    return null;
  };

  for (const root of cacheRoots) {
    const found = scan(root, 0);
    if (found) return found;
  }
  return null;
}

function detectChromeBinary(): string | null {
  const envChrome = process.env.CHROME_PATH?.trim();
  if (envChrome && isExecutable(envChrome)) return envChrome;

  const fixedCandidates = [
    "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
    "/Applications/Chromium.app/Contents/MacOS/Chromium",
    "/Applications/Google Chrome Canary.app/Contents/MacOS/Google Chrome Canary",
    "/usr/bin/google-chrome",
    "/usr/bin/google-chrome-stable",
    "/usr/bin/chromium",
    "/usr/bin/chromium-browser",
  ];
  for (const candidate of fixedCandidates) {
    if (isExecutable(candidate)) return candidate;
  }

  const fromPath = findInPath([
    "google-chrome",
    "google-chrome-stable",
    "chromium",
    "chromium-browser",
  ]);
  if (fromPath) return fromPath;

  const home = homedir();
  const fromCache = findCachedChromium([
    join(home, ".cache", "puppeteer"),
    join(home, "Library", "Caches", "puppeteer"),
    join(home, ".cache", "ms-playwright"),
    join(home, "Library", "Caches", "ms-playwright"),
  ]);
  if (fromCache) return fromCache;

  const fallbackBrowsers = [
    "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
    "/Applications/Brave Browser.app/Contents/MacOS/Brave Browser",
  ];
  for (const candidate of fallbackBrowsers) {
    if (isExecutable(candidate)) return candidate;
  }

  return findInPath(["microsoft-edge", "microsoft-edge-stable", "brave-browser"]);
}

function createHarnessPlugin(): Plugin {
  return {
    name: "confirm-dialog-browser-harness",
    resolveId(id) {
      if (id === HARNESS_ENTRY_URL) return HARNESS_VIRTUAL_ID;
      return null;
    },
    load(id) {
      if (id === HARNESS_VIRTUAL_ID) return HARNESS_MODULE;
      return null;
    },
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        if (req.url === "/" || req.url === "/index.html") {
          res.statusCode = 200;
          res.setHeader("Content-Type", "text/html; charset=utf-8");
          res.end(HARNESS_HTML);
          return;
        }
        next();
      });
    },
  };
}

class CdpClient {
  private readonly ws: WebSocket;
  private nextId = 1;
  private readonly pending = new Map<
    number,
    { resolve: (value: unknown) => void; reject: (reason: unknown) => void }
  >();
  private readonly exceptions: string[] = [];

  private constructor(ws: WebSocket) {
    this.ws = ws;
    ws.addEventListener("message", (event) => {
      const raw = typeof event.data === "string" ? event.data : String(event.data);
      const msg = JSON.parse(raw) as {
        id?: number;
        result?: unknown;
        error?: { code: number; message: string };
        method?: string;
        params?: {
          exceptionDetails?: { text?: string; exception?: { description?: string } };
        };
      };
      if (msg.method === "Runtime.exceptionThrown") {
        const details = msg.params?.exceptionDetails;
        this.exceptions.push(details?.exception?.description ?? details?.text ?? "Runtime error");
      }
      if (msg.id !== undefined) {
        const entry = this.pending.get(msg.id);
        if (entry) {
          this.pending.delete(msg.id);
          if (msg.error) {
            entry.reject(new Error(`CDP ${msg.error.code}: ${msg.error.message}`));
          } else {
            entry.resolve(msg.result);
          }
        }
      }
    });
  }

  static async connect(wsUrl: string): Promise<CdpClient> {
    const ws = new WebSocket(wsUrl);
    await new Promise<void>((resolveReady, rejectReady) => {
      ws.addEventListener("open", () => resolveReady(), { once: true });
      ws.addEventListener("error", (err) => rejectReady(err), { once: true });
    });
    return new CdpClient(ws);
  }

  send<T = Record<string, unknown>>(
    method: string,
    params: Record<string, unknown> = {},
  ): Promise<T> {
    const id = this.nextId++;
    return new Promise<T>((resolveResult, rejectResult) => {
      this.pending.set(id, {
        resolve: resolveResult as (value: unknown) => void,
        reject: rejectResult,
      });
      this.ws.send(JSON.stringify({ id, method, params }));
    });
  }

  async evalJson<T>(expression: string): Promise<T> {
    const res = await this.send<{
      result?: { value?: T };
      exceptionDetails?: { text?: string; exception?: { description?: string } };
    }>("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (res.exceptionDetails) {
      throw new Error(
        res.exceptionDetails.exception?.description ??
          res.exceptionDetails.text ??
          "Page evaluation failed",
      );
    }
    return res.result?.value as T;
  }

  takeExceptions(): string[] {
    return this.exceptions.splice(0);
  }

  close(): void {
    for (const entry of this.pending.values()) {
      entry.reject(new Error("CDP connection closed"));
    }
    this.pending.clear();
    if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
      this.ws.close();
    }
  }
}

async function launchHeadlessChrome(binaryPath: string): Promise<{
  proc: ChildProcess;
  userDataDir: string;
  pageWsUrl: string;
}> {
  const userDataDir = mkdtempSync(join(tmpdir(), "penria-confirm-cdp-"));
  const proc = spawn(
    binaryPath,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      "--disable-dev-shm-usage",
      "--disable-extensions",
      "--no-first-run",
      "--no-default-browser-check",
      "--remote-debugging-port=0",
      `--user-data-dir=${userDataDir}`,
      "about:blank",
    ],
    { stdio: ["ignore", "pipe", "pipe"] },
  );

  const port = await new Promise<number>((resolvePort, rejectPort) => {
    let stderrBuf = "";
    const cleanupAndReject = (err: Error) => {
      proc.kill("SIGKILL");
      rmSync(userDataDir, { recursive: true, force: true });
      rejectPort(err);
    };
    const timer = setTimeout(() => {
      cleanupAndReject(new Error(`Timed out waiting for Chrome DevTools port.\n${stderrBuf}`));
    }, 15_000);

    const onData = (chunk: Buffer) => {
      stderrBuf += chunk.toString("utf8");
      const match = stderrBuf.match(/DevTools listening on ws:\/\/[^:]+:(\d+)\//);
      if (match?.[1]) {
        clearTimeout(timer);
        proc.stderr?.off("data", onData);
        resolvePort(Number(match[1]));
      }
    };

    proc.stderr?.on("data", onData);
    proc.once("exit", (code, signal) => {
      clearTimeout(timer);
      cleanupAndReject(
        new Error(
          `Chrome exited early (code=${String(code)}, signal=${String(signal)}).\n${stderrBuf}`,
        ),
      );
    });
  });

  const deadline = Date.now() + 10_000;
  let pageWsUrl: string | null = null;
  while (Date.now() < deadline) {
    const res = await fetch(`http://127.0.0.1:${port}/json/list`);
    if (res.ok) {
      const targets = (await res.json()) as Array<{ type?: string; webSocketDebuggerUrl?: string }>;
      const page = targets.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page?.webSocketDebuggerUrl) {
        pageWsUrl = page.webSocketDebuggerUrl;
        break;
      }
    }
    await new Promise((r) => setTimeout(r, 50));
  }

  if (!pageWsUrl) {
    proc.kill("SIGKILL");
    rmSync(userDataDir, { recursive: true, force: true });
    throw new Error(`No inspectable Chrome page target found on port ${port}`);
  }

  return { proc, userDataDir, pageWsUrl };
}

async function waitFor<T>(
  check: () => Promise<T | null | false | undefined>,
  label: string,
  timeoutMs = 5_000,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await new Promise((r) => setTimeout(r, 25));
  }
  throw new Error(`Timed out waiting for: ${label}`);
}

async function clickCenter(cdp: CdpClient, selector: string): Promise<void> {
  const point = await waitFor(
    () =>
      cdp.evalJson<Point | null>(`window.__confirmHarness.getCenter(${JSON.stringify(selector)})`),
    `visible center of ${selector}`,
  );
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mouseMoved",
    x: point.x,
    y: point.y,
    button: "none",
  });
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mousePressed",
    x: point.x,
    y: point.y,
    button: "left",
    buttons: 1,
    clickCount: 1,
  });
  await cdp.send("Input.dispatchMouseEvent", {
    type: "mouseReleased",
    x: point.x,
    y: point.y,
    button: "left",
    buttons: 0,
    clickCount: 1,
  });
}

async function pressKey(
  cdp: CdpClient,
  key: { key: string; code: string; keyCode: number; text?: string },
): Promise<void> {
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyDown",
    key: key.key,
    code: key.code,
    windowsVirtualKeyCode: key.keyCode,
    nativeVirtualKeyCode: key.keyCode,
    ...(key.text ? { text: key.text, unmodifiedText: key.text } : {}),
  });
  await cdp.send("Input.dispatchKeyEvent", {
    type: "keyUp",
    key: key.key,
    code: key.code,
    windowsVirtualKeyCode: key.keyCode,
    nativeVirtualKeyCode: key.keyCode,
  });
}

const CHROME_BIN = detectChromeBinary();

describe.skipIf(!CHROME_BIN)("ConfirmDialog real Chromium microtask & input verification", () => {
  let viteServer: ViteDevServer | null = null;
  let chromeProc: ChildProcess | null = null;
  let userDataDir: string | null = null;
  let cdp: CdpClient | null = null;

  const getState = () => cdp!.evalJson<HarnessState>("window.__confirmHarness.getState()");

  async function openDialogAndWaitForFocus(): Promise<void> {
    await cdp!.evalJson("window.__confirmHarness.open()");
    await waitFor(async () => {
      const state = await getState();
      return state.open && state.dialogMounted && state.activeRole === "cancel" ? state : null;
    }, "ConfirmDialog open with focus on [data-confirm-cancel]");
  }

  async function waitForSettled(): Promise<HarnessState> {
    await waitFor(async () => {
      const current = await getState();
      return current.settled && !current.dialogMounted ? current : null;
    }, "ConfirmDialog to settle and close");
    // Allow an extra animation frame so any trailing duplicate close/confirm events surface.
    await cdp!.evalJson(
      "new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))",
    );
    return getState();
  }

  beforeAll(async () => {
    viteServer = await createServer({
      root: ROOT,
      configFile: false,
      logLevel: "silent",
      plugins: [vue(), createHarnessPlugin()],
      resolve: {
        alias: {
          "#shared": resolve(ROOT, "shared"),
          "~": resolve(ROOT, "app"),
          "@": resolve(ROOT, "app"),
          "~~": ROOT,
          "@@": ROOT,
        },
      },
      server: {
        host: "127.0.0.1",
        port: 0,
        strictPort: false,
      },
    });
    await viteServer.listen();
    const addr = viteServer.httpServer?.address() as AddressInfo | null;
    if (!addr) throw new Error("Failed to determine Vite server port");

    const launched = await launchHeadlessChrome(CHROME_BIN!);
    chromeProc = launched.proc;
    userDataDir = launched.userDataDir;

    cdp = await CdpClient.connect(launched.pageWsUrl);
    await cdp.send("Page.enable");
    await cdp.send("Runtime.enable");
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: 1280,
      height: 800,
      deviceScaleFactor: 1,
      mobile: false,
    });
    await cdp.send("Page.bringToFront");
    await cdp.send("Page.navigate", { url: `http://127.0.0.1:${addr.port}/` });

    await waitFor(
      () => cdp!.evalJson<boolean>("Boolean(window.__confirmHarness)"),
      "ConfirmDialog harness mount",
      15_000,
    );
  }, 30_000);

  afterAll(async () => {
    cdp?.close();
    cdp = null;

    if (chromeProc) {
      const proc = chromeProc;
      chromeProc = null;
      if (proc.exitCode === null && proc.signalCode === null) {
        const exited = new Promise<void>((resolveExit) => {
          proc.once("exit", () => resolveExit());
        });
        proc.kill("SIGTERM");
        const timeout = setTimeout(() => {
          if (proc.exitCode === null && proc.signalCode === null) {
            proc.kill("SIGKILL");
          }
        }, 3_000);
        await exited;
        clearTimeout(timeout);
      }
    }

    if (viteServer) {
      await viteServer.close();
      viteServer = null;
    }

    if (userDataDir) {
      rmSync(userDataDir, { recursive: true, force: true });
      userDataDir = null;
    }
  });

  it("emits ONLY ['confirm'] and resolves requestConfirm() to true on real mouse click", async () => {
    await openDialogAndWaitForFocus();
    await clickCenter(cdp!, "[data-confirm-action]");

    const state = await waitForSettled();
    expect(cdp!.takeExceptions()).toEqual([]);
    expect({ events: state.events, result: state.result }).toEqual({
      events: ["confirm"],
      result: true,
    });
  }, 15_000);

  it("moves focus with real Tab to [data-confirm-action], emits ONLY ['confirm'], and resolves true on real Enter", async () => {
    await openDialogAndWaitForFocus();

    await pressKey(cdp!, { key: "Tab", code: "Tab", keyCode: 9 });
    const focused = await waitFor(async () => {
      const current = await getState();
      return current.activeRole === "confirm" ? current : null;
    }, "Tab to move focus to [data-confirm-action]");
    expect(focused.activeRole).toBe("confirm");

    await pressKey(cdp!, { key: "Enter", code: "Enter", keyCode: 13, text: "\r" });

    const state = await waitForSettled();
    expect(cdp!.takeExceptions()).toEqual([]);
    expect({ events: state.events, result: state.result }).toEqual({
      events: ["confirm"],
      result: true,
    });
  }, 15_000);

  it("emits ['close'] and resolves requestConfirm() to false on real Cancel click and Escape key", async () => {
    // 1. Real mouse click on [data-confirm-cancel].
    await openDialogAndWaitForFocus();
    await clickCenter(cdp!, "[data-confirm-cancel]");

    const cancelState = await waitForSettled();
    expect(cdp!.takeExceptions()).toEqual([]);
    expect({ events: cancelState.events, result: cancelState.result }).toEqual({
      events: ["close"],
      result: false,
    });

    // 2. Real Escape key press.
    await openDialogAndWaitForFocus();
    await pressKey(cdp!, { key: "Escape", code: "Escape", keyCode: 27 });

    const escapeState = await waitForSettled();
    expect(cdp!.takeExceptions()).toEqual([]);
    expect({ events: escapeState.events, result: escapeState.result }).toEqual({
      events: ["close"],
      result: false,
    });
  }, 15_000);
});
