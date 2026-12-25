import { onBeforeUnmount, onMounted } from "vue";
import { useSiteStore } from "~/stores/site";

export function useSystemThemeSync(): void {
  const siteStore = useSiteStore();
  let unbind: (() => void) | undefined;

  onMounted(() => {
    unbind = siteStore.bindSystemTheme();
  });

  onBeforeUnmount(() => {
    unbind?.();
  });
}
