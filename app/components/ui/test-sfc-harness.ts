import * as pinia from "pinia";
import { type App, type Component, createApp, createSSRApp } from "vue";
import { renderToString } from "vue/server-renderer";

export function createTestPinia(): pinia.Pinia {
  const instance = pinia.createPinia();
  pinia.setActivePinia(instance);
  return instance;
}

export interface MountedComponent {
  app: App;
  container: HTMLDivElement;
  pinia: pinia.Pinia;
  unmount: () => void;
}

export function mountComponent(component: Component, target?: HTMLElement): MountedComponent {
  const instance = createTestPinia();
  const container = document.createElement("div");
  (target ?? document.body).appendChild(container);
  const app = createApp(component);
  app.use(instance);
  app.mount(container);
  return {
    app,
    container,
    pinia: instance,
    unmount() {
      app.unmount();
      container.remove();
    },
  };
}

export async function renderSsr(component: Component): Promise<string> {
  const instance = createTestPinia();
  const app = createSSRApp(component);
  app.use(instance);
  return renderToString(app);
}
