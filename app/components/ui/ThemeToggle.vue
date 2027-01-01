<script lang="ts">
import { buttonVariants } from "./Button.vue";
import { cn, tv } from "./tv";

const themeToggleStyles = tv({
  slots: {
    button: buttonVariants({ variant: "icon" }),
    lightIcon: "hidden [[data-theme-pref=light]_&]:inline-block",
    darkIcon: "hidden [[data-theme-pref=dark]_&]:inline-block",
    systemIcon: "hidden [[data-theme-pref=system]_&]:inline-block",
  },
});
</script>

<script setup lang="ts">
import { Monitor, Moon, Sun } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { computed, useAttrs } from "vue";
import { t, tf } from "#shared/i18n";
import { useThemeCycle } from "~/composables/useThemeCycle";
import { useSiteStore } from "~/stores/site";
import type { UiClassValue } from "./field-utils";
import Icon from "./Icon.vue";
import Tooltip from "./Tooltip.vue";

defineOptions({ inheritAttrs: false });

const props = defineProps<{
  class?: UiClassValue;
}>();

const attrs = useAttrs();
const styles = themeToggleStyles();
const { locale, theme } = storeToRefs(useSiteStore());
const cycleTheme = useThemeCycle();

const label = computed(() =>
  theme.value === "light"
    ? t(locale.value, "themeLight")
    : theme.value === "dark"
      ? t(locale.value, "themeDark")
      : t(locale.value, "themeSystem"),
);

const ariaLabel = computed(() => tf(locale.value, "themeSwitchAria", { current: label.value }));
</script>

<template>
  <Tooltip :content="label" decorative side="top">
    <button
      v-bind="{ ...attrs, 'aria-describedby': undefined }"
      type="button"
      :class="cn(styles.button(), props.class)"
      :aria-label="ariaLabel"
      @click="cycleTheme"
    >
      <Icon :icon="Sun" :size="16" :class="styles.lightIcon()" />
      <Icon :icon="Moon" :size="16" :class="styles.darkIcon()" />
      <Icon :icon="Monitor" :size="16" :class="styles.systemIcon()" />
    </button>
  </Tooltip>
</template>
