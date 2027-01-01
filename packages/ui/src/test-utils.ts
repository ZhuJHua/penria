import { type App, type Component, createApp, createSSRApp, h } from "vue";
import { renderToString } from "vue/server-renderer";
import UiProvider from "./components/UiProvider.vue";

export interface MountedComponent {
  app: App;
  container: HTMLDivElement;
  unmount: () => void;
}

function withProvider(component: Component): Component {
  return { render: () => h(UiProvider, { locale: "en-US" }, () => h(component)) };
}

export function mountComponent(component: Component): MountedComponent {
  const container = document.createElement("div");
  document.body.appendChild(container);
  const app = createApp(withProvider(component));
  app.mount(container);
  return {
    app,
    container,
    unmount() {
      app.unmount();
      container.remove();
    },
  };
}

export async function renderSsr(component: Component): Promise<string> {
  return renderToString(createSSRApp(withProvider(component)));
}
