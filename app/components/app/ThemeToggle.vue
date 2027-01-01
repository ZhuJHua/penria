<script setup lang="ts">
import { Monitor, Moon, Sun } from "@lucide/vue";
import { Button, Icon, Tooltip } from "@penria/ui";
import { storeToRefs } from "pinia";
import { computed } from "vue";
import { t, tf } from "#shared/i18n";
import { useThemeCycle } from "~/composables/useThemeCycle";
import { useSiteStore } from "~/stores/site";

defineOptions({ inheritAttrs: false });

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
  <Tooltip :content="label" decorative>
    <Button v-bind="$attrs" variant="icon" :aria-label="ariaLabel" @click="cycleTheme">
      <Icon :icon="Sun" :size="16" class="hidden [[data-theme-pref=light]_&]:inline-block" />
      <Icon :icon="Moon" :size="16" class="hidden [[data-theme-pref=dark]_&]:inline-block" />
      <Icon :icon="Monitor" :size="16" class="hidden [[data-theme-pref=system]_&]:inline-block" />
    </Button>
  </Tooltip>
</template>
