import mermaid from "mermaid";
import { parseLocale, t } from "#shared/i18n";
import type { DiagramEnhanceOptions } from "~/utils/diagrams";
import { openSvgLightbox } from "~/utils/media-lightbox";

const maxTextSize = 50_000;
let sequence = 0;

export function mountDiagrams(root: HTMLElement, options?: DiagramEnhanceOptions) {
  const figures = [
    ...root.querySelectorAll<HTMLElement>('figure[data-code-block][data-language="mermaid"]'),
  ];

  function getLabels() {
    const locale = options?.getLocale?.() ?? parseLocale(document.documentElement.lang);
    return {
      source: document.body.dataset.diagramSource || t(locale, "diagramSource"),
      view: document.body.dataset.diagramView || t(locale, "diagramView"),
      expand: document.body.dataset.diagramExpand || t(locale, "diagramExpand"),
    };
  }

  const diagrams = figures.map((figure) => {
    const pre = figure.querySelector("pre")!;
    const view = document.createElement("div");
    view.className = "diagram";
    view.tabIndex = 0;
    view.setAttribute("role", "button");
    view.setAttribute("aria-label", getLabels().expand);

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "quiet";
    toggle.dataset.diagramToggle = "";

    const expand = document.createElement("button");
    expand.type = "button";
    expand.className = "quiet";
    expand.dataset.diagramExpand = "";

    function openLightbox(trigger: HTMLElement) {
      const svgEl = view.querySelector<SVGSVGElement>("svg");
      if (!svgEl) return;
      const label = figure.querySelector(":scope > figcaption > span")?.textContent?.trim();
      openSvgLightbox(
        svgEl,
        {
          locale: options?.getLocale?.(),
          caption: label && label.toLowerCase() !== "mermaid" ? label : undefined,
          trigger,
        },
        root,
      );
    }

    function showSource(source: boolean) {
      const labels = getLabels();
      pre.hidden = !source;
      view.hidden = source;
      expand.hidden = source;
      toggle.dataset.showingSource = String(source);
      toggle.textContent = source ? labels.view : labels.source;
      expand.textContent = labels.expand;
      view.setAttribute("aria-label", labels.expand);
    }

    toggle.onclick = () => showSource(!!pre.hidden);
    expand.onclick = () => openLightbox(expand);
    view.onclick = () => openLightbox(view);
    view.onkeydown = (event) => {
      if (event.key === "Enter" || event.key === " ") {
        event.preventDefault();
        openLightbox(view);
      }
    };

    return { pre, view, toggle, expand, figure, showSource };
  });

  let generation = 0;
  async function draw() {
    const current = ++generation;
    const dark = document.documentElement.dataset.theme === "dark";
    const background = dark ? "#161614" : "#FAF9F6";
    const ink = dark ? "#FAF9F6" : "#161614";
    const line = dark ? "#B5B3AD" : "#63635E";

    mermaid.initialize({
      startOnLoad: false,
      maxTextSize,
      securityLevel: "strict",
      htmlLabels: false,
      suppressErrorRendering: true,
      secure: [
        "secure",
        "securityLevel",
        "startOnLoad",
        "maxTextSize",
        "suppressErrorRendering",
        "maxEdges",
        "htmlLabels",
        "themeCSS",
        "flowchart",
      ],
      flowchart: {
        useMaxWidth: true,
        nodeSpacing: 32,
        rankSpacing: 38,
        padding: 12,
      },
      sequence: {
        useMaxWidth: true,
        actorMargin: 36,
        width: 120,
        height: 46,
        boxMargin: 8,
        messageMargin: 28,
        mirrorActors: false,
      },
      theme: "base",
      themeCSS: ".nodeLabel, .edgeLabel, .label { word-break: normal; overflow-wrap: normal; }",
      themeVariables: {
        darkMode: dark,
        background,
        primaryColor: dark ? "#2A2A28" : "#F1F0EF",
        primaryTextColor: ink,
        primaryBorderColor: line,
        secondaryColor: background,
        tertiaryColor: background,
        lineColor: line,
        textColor: ink,
        edgeLabelBackground: background,
        fontFamily: "system-ui, sans-serif",
      },
    });

    for (const { pre, view, toggle, expand, figure, showSource } of diagrams) {
      const sourceText = pre.textContent ?? "";
      if (sourceText.length > maxTextSize) {
        figure.dataset.diagramError = "true";
        continue;
      }
      try {
        const { svg } = await mermaid.render(`penria-diagram-${++sequence}`, sourceText);
        if (current !== generation) return;
        const source = toggle.isConnected && !pre.hidden;
        view.innerHTML = svg;
        const image = view.querySelector("svg");
        if (image) {
          const vb = image.viewBox.baseVal;
          image.removeAttribute("width");
          image.removeAttribute("height");
          image.removeAttribute("style");
          image.setAttribute("preserveAspectRatio", "xMidYMid meet");
          if (vb.width > 0 && vb.height > 0) {
            image.style.setProperty("--diagram-w", `${Math.ceil(vb.width)}px`);
            image.style.aspectRatio = `${vb.width} / ${vb.height}`;
          }
        }
        const tools = figure.querySelector(".code-tools");
        if (tools && !toggle.isConnected) {
          const copyBtn = tools.querySelector("[data-copy-code]");
          if (copyBtn) {
            copyBtn.before(toggle, expand);
          } else {
            tools.append(toggle, expand);
          }
        }
        if (!view.isConnected) pre.before(view);
        delete figure.dataset.diagramError;
        figure.dataset.diagramReady = "true";
        showSource(source);
      } catch {
        if (current !== generation) return;
        delete figure.dataset.diagramReady;
        figure.dataset.diagramError = "true";
        pre.hidden = false;
        view.remove();
        toggle.remove();
        expand.remove();
      }
    }
  }

  const observer = new MutationObserver(() => void draw());
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });
  void draw();

  return () => {
    generation++;
    observer.disconnect();
  };
}
