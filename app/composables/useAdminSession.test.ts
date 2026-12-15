import { afterEach, expect, it, vi } from "vitest";
import { ref } from "vue";
import { DEFAULT_PUBLIC_SITE } from "#shared/lib/site";
import { useEditorLocale } from "~/components/editor/editor-helpers";
import { useAdminLocale } from "./useAdminLocale";
import { useAdminShellBootstrap } from "./useAdminSession";

vi.mock("~/utils/auth-client", () => ({ authClient: {} }));

afterEach(() => vi.unstubAllGlobals());

it("registers head before site data resolves and shares the hydrated admin locale with editors", async () => {
  const state = new Map();
  vi.stubGlobal("useState", (key: string, init: () => unknown) => {
    if (!state.has(key)) state.set(key, ref(init()));
    return state.get(key);
  });
  const head = vi.fn();
  const pending = Promise.withResolvers<unknown>();
  vi.stubGlobal("useHead", head);
  vi.stubGlobal("useRequestHeaders", () => ({}));
  vi.stubGlobal("useAsyncData", () => pending.promise);

  const bootstrap = useAdminShellBootstrap();
  expect(head).toHaveBeenCalledOnce();
  const editorLocale = useEditorLocale();
  pending.resolve({ data: ref({ site: DEFAULT_PUBLIC_SITE, locale: "en", theme: "system" }) });
  await bootstrap;
  expect(head.mock.calls[0]![0]().htmlAttrs.lang).toBe("en");
  expect(editorLocale.value).toBe("en");
  useAdminLocale().toggleLocale();
  expect(editorLocale.value).toBe("zh-CN");
});
