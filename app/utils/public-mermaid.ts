import mermaid from "mermaid";

const maxTextSize = 50_000;
let sequence = 0;
export function mountDiagrams(root: HTMLElement) {
  const figures = [
    ...root.querySelectorAll<HTMLElement>('figure[data-code-block][data-language="mermaid"]'),
  ];
  const { diagramSource, diagramView } = document.body.dataset;
  const diagrams = figures.map((figure) => {
    const pre = figure.querySelector("pre")!;
    const view = document.createElement("div");
    view.className = "diagram";
    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "quiet";
    function showSource(source: boolean) {
      pre.hidden = !source;
      view.hidden = source;
      toggle.textContent = (source ? diagramView : diagramSource)!;
    }
    toggle.onclick = () => showSource(!!pre.hidden);
    return { pre, view, toggle, figure, showSource };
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
      theme: "base",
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
    for (const { pre, view, toggle, figure, showSource } of diagrams) {
      const sourceText = pre.textContent;
      if (sourceText.length > maxTextSize) continue;
      try {
        const { svg } = await mermaid.render(`penria-diagram-${++sequence}`, sourceText);
        if (current !== generation) return;
        const source = toggle.isConnected && !pre.hidden;
        view.innerHTML = svg;
        const image = view.querySelector("svg")!;
        const width = image.viewBox.baseVal.width;
        if (width) image.style.width = `${width}px`;
        figure.querySelector(".code-tools")!.prepend(toggle);
        pre.before(view);
        showSource(source);
      } catch {
        if (current !== generation) return;
        pre.hidden = false;
        view.remove();
        toggle.remove();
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
