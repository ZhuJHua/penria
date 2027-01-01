import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import * as internationalizedDate from "@internationalized/date";
import * as lucideVue from "@lucide/vue";
import * as pinia from "pinia";
import * as rekaUi from "reka-ui";
import * as tailwindMerge from "tailwind-merge";
import * as tailwindVariants from "tailwind-variants";
import ts from "typescript";
import * as vue from "vue";
import { createApp, createSSRApp } from "vue";
import { compileScript, parse } from "vue/compiler-sfc";
import { renderToString } from "vue/server-renderer";
import * as sharedI18n from "#shared/i18n";
import * as sharedSite from "#shared/lib/site";
import * as inkIndicator from "~/composables/useInkIndicator";
import * as themeCycle from "~/composables/useThemeCycle";
import * as siteStore from "~/stores/site";
import * as toastStore from "~/stores/toast";
import * as format from "~/utils/format";
import * as dateFieldShared from "./date-field-shared";
import * as fieldUtils from "./field-utils";
import * as tvUtils from "./tv";

const sfcModuleCache = new Map<string, Record<string, unknown>>();

export function loadSfcModule(
  filename: string,
  moduleOverrides?: Record<string, unknown>,
): Record<string, unknown> {
  const fullPath = resolve(import.meta.dirname, filename);
  if (!moduleOverrides) {
    const cached = sfcModuleCache.get(fullPath);
    if (cached) return cached;
  }

  const source = readFileSync(fullPath, "utf8");
  const { descriptor } = parse(source, { filename: fullPath });
  const compiled = compileScript(descriptor, {
    id: filename,
    inlineTemplate: true,
    fs: {
      fileExists: (file) => existsSync(resolve(dirname(fullPath), file)),
      readFile: (file) => readFileSync(resolve(dirname(fullPath), file), "utf8"),
    },
  });
  const transpiled = ts.transpileModule(compiled.content, {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      esModuleInterop: true,
    },
    fileName: `${fullPath}.ts`,
  });

  const mod: { exports: Record<string, unknown> } = { exports: {} };
  const localRequire = (specifier: string): unknown => {
    if (moduleOverrides && specifier in moduleOverrides) {
      return moduleOverrides[specifier];
    }
    switch (specifier) {
      case "vue":
        return vue;
      case "pinia":
        return pinia;
      case "reka-ui":
        return rekaUi;
      case "tailwind-variants":
        return tailwindVariants;
      case "tailwind-merge":
        return tailwindMerge;
      case "@internationalized/date":
        return internationalizedDate;
      case "@lucide/vue":
        return lucideVue;
      case "#shared/i18n":
        return sharedI18n;
      case "#shared/lib/site":
        return sharedSite;
      case "~/stores/site":
        return siteStore;
      case "~/stores/toast":
        return toastStore;
      case "~/composables/useInkIndicator":
        return inkIndicator;
      case "~/composables/useThemeCycle":
        return themeCycle;
      case "~/utils/format":
        return format;
      case "./field-utils":
        return fieldUtils;
      case "./date-field-shared":
        return dateFieldShared;
      case "./tv":
        return tvUtils;
      default:
        if (specifier.startsWith("./") && specifier.endsWith(".vue")) {
          return { __esModule: true, ...loadSfcModule(specifier.slice(2), moduleOverrides) };
        }
        throw new Error(`Unexpected SFC import in test harness: ${specifier}`);
    }
  };

  const evaluator = new Function("require", "exports", "module", transpiled.outputText);
  evaluator(localRequire, mod.exports, mod);
  if (!moduleOverrides) {
    sfcModuleCache.set(fullPath, mod.exports);
  }
  return mod.exports;
}

export function loadSfc(
  filename: string,
  moduleOverrides?: Record<string, unknown>,
): vue.Component {
  return loadSfcModule(filename, moduleOverrides).default as vue.Component;
}

export function createTestPinia(): pinia.Pinia {
  const instance = pinia.createPinia();
  pinia.setActivePinia(instance);
  return instance;
}

export interface MountedComponent {
  app: vue.App;
  container: HTMLDivElement;
  pinia: pinia.Pinia;
  unmount: () => void;
}

export function mountComponent(component: vue.Component, target?: HTMLElement): MountedComponent {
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

export async function renderSsr(component: vue.Component): Promise<string> {
  const instance = createTestPinia();
  const app = createSSRApp(component);
  app.use(instance);
  return renderToString(app);
}
