import { type Locale, parseLocale, t } from "#shared/i18n";

const PLAY_SVG =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M5 5a2 2 0 0 1 3.008-1.728l11.997 6.998a2 2 0 0 1 .003 3.458l-12 7A2 2 0 0 1 5 19z"></path></svg>';
const PAUSE_SVG =
  '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="14" y="3" width="5" height="18" rx="1"></rect><rect x="5" y="3" width="5" height="18" rx="1"></rect></svg>';
const RATES = [1, 1.25, 1.5, 0.8] as const;

function formatClock(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "00:00";
  const whole = Math.floor(seconds);
  const mins = Math.floor(whole / 60);
  const secs = whole % 60;
  return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}`;
}

function activateTab(container: HTMLElement, index: number, focus = false) {
  const buttons = [...container.querySelectorAll<HTMLButtonElement>(":scope > .tabs-bar .tab-btn")];
  const panels = [...container.querySelectorAll<HTMLElement>(":scope > [data-tab-panel]")];
  if (buttons.length === 0 || panels.length === 0) return;
  const clamped = Math.min(Math.max(0, index), panels.length - 1);
  for (let i = 0; i < buttons.length; i++) {
    const active = i === clamped;
    const btn = buttons[i]!;
    btn.setAttribute("aria-selected", String(active));
    btn.tabIndex = active ? 0 : -1;
    if (active && focus) {
      delete document.documentElement.dataset.pointerFocus;
      btn.focus();
    }
  }
  for (let i = 0; i < panels.length; i++) {
    panels[i]!.hidden = i !== clamped;
  }
}

export function revealHashTarget(root: HTMLElement, id: string): HTMLElement | null {
  const target = [...root.querySelectorAll<HTMLElement>("[id]")].find((el) => el.id === id);
  if (!target) return null;
  let cur: HTMLElement | null = target.parentElement;
  while (cur && root.contains(cur)) {
    if (cur instanceof HTMLDetailsElement) cur.open = true;
    if (cur.hasAttribute("data-tab-panel")) {
      const container = cur.parentElement;
      const idx = Number(cur.dataset.tabIndex ?? "0");
      if (container?.hasAttribute("data-tabs")) activateTab(container, idx, false);
    }
    cur = cur.parentElement;
  }
  return target;
}

function restoreAttribute(el: Element, name: string, value: string | null) {
  if (value === null) el.removeAttribute(name);
  else el.setAttribute(name, value);
}

export function enhanceRichBlocks(
  root: HTMLElement,
  options: { getLocale?: () => Locale } = {},
): () => void {
  const cleanups: (() => void)[] = [];
  const locale = options.getLocale?.() ?? parseLocale(document.documentElement.lang);

  // 1. Progressive enhancement for Tabs
  for (const container of root.querySelectorAll<HTMLElement>("[data-tabs]")) {
    if (container.hasAttribute("data-tabs-ready")) continue;
    const bar = container.querySelector<HTMLElement>(":scope > .tabs-bar");
    if (!bar) continue;

    const initialButtons = [
      ...container.querySelectorAll<HTMLButtonElement>(":scope > .tabs-bar .tab-btn"),
    ].map((btn) => ({
      btn,
      ariaSelected: btn.getAttribute("aria-selected"),
      tabIndex: btn.getAttribute("tabindex"),
    }));
    const initialPanels = [
      ...container.querySelectorAll<HTMLElement>(":scope > [data-tab-panel]"),
    ].map((panel) => ({
      panel,
      hidden: panel.hidden,
    }));

    container.setAttribute("data-tabs-ready", "");
    activateTab(container, 0, false);

    const onClick = (event: Event) => {
      if (!(event.target instanceof Element)) return;
      const btn = event.target.closest<HTMLButtonElement>(".tab-btn");
      if (!btn || !bar.contains(btn)) return;
      activateTab(container, Number(btn.dataset.tabIndex ?? "0"), false);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.target instanceof Element)) return;
      const btn = event.target.closest<HTMLButtonElement>(".tab-btn");
      if (!btn || !bar.contains(btn)) return;
      const buttons = [...bar.querySelectorAll<HTMLButtonElement>(".tab-btn")];
      const current = buttons.indexOf(btn);
      if (current === -1) return;
      if (event.key === "ArrowRight") {
        event.preventDefault();
        activateTab(container, (current + 1) % buttons.length, true);
      } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        activateTab(container, (current - 1 + buttons.length) % buttons.length, true);
      } else if (event.key === "Home") {
        event.preventDefault();
        activateTab(container, 0, true);
      } else if (event.key === "End") {
        event.preventDefault();
        activateTab(container, buttons.length - 1, true);
      }
    };
    bar.addEventListener("click", onClick);
    bar.addEventListener("keydown", onKeyDown);
    cleanups.push(() => {
      bar.removeEventListener("click", onClick);
      bar.removeEventListener("keydown", onKeyDown);
      container.removeAttribute("data-tabs-ready");
      for (const { btn, ariaSelected, tabIndex } of initialButtons) {
        restoreAttribute(btn, "aria-selected", ariaSelected);
        restoreAttribute(btn, "tabindex", tabIndex);
      }
      for (const { panel, hidden } of initialPanels) {
        panel.hidden = hidden;
      }
    });
  }

  // 2. Progressive enhancement for Audio cards (reuses SSR <audio> element)
  const audioEls: HTMLAudioElement[] = [];
  for (const card of root.querySelectorAll<HTMLElement>("[data-audio-player]")) {
    if (card.hasAttribute("data-audio-ready")) continue;
    const audio = card.querySelector<HTMLAudioElement>("audio");
    if (!audio) continue;
    audioEls.push(audio);

    const hadControls = audio.controls || audio.hasAttribute("controls");
    const initialPlaybackRate = audio.playbackRate;
    const coverEl = card.querySelector<HTMLImageElement>(":scope > .audio-cover-img");
    const title = card.dataset.title || audio.getAttribute("src")?.split("/").pop() || "Audio";
    const artist = card.dataset.artist || "";

    const grid = document.createElement("div");
    grid.className = "audio-grid";

    const playSlot = document.createElement("div");
    playSlot.className = coverEl ? "audio-play-slot has-cover" : "audio-play-slot";
    if (coverEl) {
      const thumb = document.createElement("img");
      thumb.className = "audio-cover-thumb";
      thumb.src = coverEl.src;
      thumb.alt = "";
      playSlot.append(thumb);
    }

    const playBtn = document.createElement("button");
    playBtn.type = "button";
    playBtn.className = "audio-play-btn";
    playBtn.setAttribute("aria-pressed", "false");
    playBtn.setAttribute("aria-label", title);
    playBtn.innerHTML = PLAY_SVG;
    playSlot.append(playBtn);

    const body = document.createElement("div");
    body.className = "audio-body";

    const row1 = document.createElement("div");
    row1.className = "audio-row";
    const titleEl = document.createElement("span");
    titleEl.className = "audio-title";
    titleEl.textContent = title;
    const rateBtn = document.createElement("button");
    rateBtn.type = "button";
    rateBtn.className = "audio-rate";
    rateBtn.dataset.audioRate = "";
    rateBtn.setAttribute("aria-label", t(locale, "audioSpeed"));
    rateBtn.textContent = "1.0×";
    row1.append(titleEl, rateBtn);

    const row2 = document.createElement("div");
    row2.className = "audio-row";
    const artistEl = document.createElement("span");
    artistEl.className = "audio-artist";
    artistEl.textContent = artist;
    const timeEl = document.createElement("span");
    timeEl.className = "audio-time";
    timeEl.textContent = "00:00 / --:--";
    row2.append(artistEl, timeEl);

    const scrubWrap = document.createElement("div");
    scrubWrap.className = "audio-scrub-wrap";
    const range = document.createElement("input");
    range.type = "range";
    range.className = "audio-range";
    range.min = "0";
    range.max = "100";
    range.step = "0.1";
    range.value = "0";
    range.setAttribute("aria-label", title);
    scrubWrap.append(range);

    body.append(row1, row2, scrubWrap);
    grid.append(playSlot, body);

    audio.controls = false;
    card.setAttribute("data-audio-ready", "");
    card.append(grid);

    let rateIndex = 0;
    const syncTime = () => {
      const duration = audio.duration;
      const current = audio.currentTime;
      const pct = Number.isFinite(duration) && duration > 0 ? (current / duration) * 100 : 0;
      range.value = String(pct);
      range.style.setProperty("--audio-pct", `${pct}%`);
      timeEl.textContent = `${formatClock(current)} / ${Number.isFinite(duration) && duration > 0 ? formatClock(duration) : "--:--"}`;
    };
    const syncPlaying = () => {
      const playing = !audio.paused && !audio.ended;
      playBtn.setAttribute("aria-pressed", String(playing));
      playBtn.innerHTML = playing ? PAUSE_SVG : PLAY_SVG;
    };

    const onPlayClick = () => {
      if (audio.paused) {
        for (const other of audioEls) {
          if (other !== audio && !other.paused) other.pause();
        }
        void audio.play().catch(() => {});
      } else {
        audio.pause();
      }
    };
    const onRateClick = () => {
      rateIndex = (rateIndex + 1) % RATES.length;
      const rate = RATES[rateIndex]!;
      audio.playbackRate = rate;
      rateBtn.textContent = `${rate.toFixed(rate === 1.25 ? 2 : 1)}×`;
    };
    const onSeek = () => {
      if (Number.isFinite(audio.duration) && audio.duration > 0) {
        audio.currentTime = (Number(range.value) / 100) * audio.duration;
      }
    };

    playBtn.addEventListener("click", onPlayClick);
    rateBtn.addEventListener("click", onRateClick);
    range.addEventListener("input", onSeek);
    audio.addEventListener("loadedmetadata", syncTime);
    audio.addEventListener("timeupdate", syncTime);
    audio.addEventListener("play", syncPlaying);
    audio.addEventListener("pause", syncPlaying);
    audio.addEventListener("ended", syncPlaying);
    syncTime();

    cleanups.push(() => {
      playBtn.removeEventListener("click", onPlayClick);
      rateBtn.removeEventListener("click", onRateClick);
      range.removeEventListener("input", onSeek);
      audio.removeEventListener("loadedmetadata", syncTime);
      audio.removeEventListener("timeupdate", syncTime);
      audio.removeEventListener("play", syncPlaying);
      audio.removeEventListener("pause", syncPlaying);
      audio.removeEventListener("ended", syncPlaying);
      if (!audio.paused) audio.pause();
      grid.remove();
      card.removeAttribute("data-audio-ready");
      audio.controls = hadControls;
      audio.playbackRate = initialPlaybackRate;
    });
  }

  let disposed = false;
  return () => {
    if (disposed) return;
    disposed = true;
    for (const fn of cleanups) fn();
  };
}
