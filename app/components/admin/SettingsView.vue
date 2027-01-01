<script setup lang="ts">
import { RefreshCw } from "@lucide/vue";
import { storeToRefs } from "pinia";
import { nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { type MessageKey, t } from "#shared/i18n/admin";
import type { CustomFontsSettings, SiteSettings } from "#shared/schema";
import { Button, ConfirmDialog, FeedbackNote, Icon, Tooltip } from "~/components/ui";
import { useInkIndicator } from "~/composables/useInkIndicator";
import { useLeaveConfirm } from "~/composables/useLeaveConfirm";
import { useSiteStore } from "~/stores/site";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { prefersReducedMotion } from "./format";
import SessionNotice from "./SessionNotice.vue";
import SettingsCommentsSection from "./SettingsCommentsSection.vue";
import SettingsFontsSection from "./SettingsFontsSection.vue";
import SettingsMotifSection from "./SettingsMotifSection.vue";
import SettingsProfileSection from "./SettingsProfileSection.vue";
import SettingsSecuritySection from "./SettingsSecuritySection.vue";

type SectionId =
  "site-profile" | "typography-fonts" | "seasonal-motifs" | "comment-policy" | "account-security";

const SETTINGS_SECTIONS: readonly { id: SectionId; labelKey: MessageKey }[] = [
  { id: "site-profile", labelKey: "settingsGroupProfile" },
  { id: "typography-fonts", labelKey: "settingsGroupFonts" },
  { id: "seasonal-motifs", labelKey: "settingsGroupMotif" },
  { id: "comment-policy", labelKey: "settingsGroupComments" },
  { id: "account-security", labelKey: "settingsGroupSecurity" },
];

const VALID_SECTION_IDS = new Set<string>(SETTINGS_SECTIONS.map((s) => s.id));

const siteStore = useSiteStore();
const { locale } = storeToRefs(siteStore);
const { setSiteFonts, setCodeTheme, setSiteMotif } = siteStore;
const settings = ref<SiteSettings | null>(null);
const locked = ref(false);
const loadState = ref<"loading" | "ready" | "error" | "unauthorized">("loading");
// Preserves mounted sections & dirty drafts when a mid-session write returns 401.
const sessionExpired = ref(false);
const error = ref("");
const activeSection = ref<SectionId>("site-profile");
const dirtyMap = ref<Record<SectionId, boolean>>({
  "site-profile": false,
  "typography-fonts": false,
  "seasonal-motifs": false,
  "comment-policy": false,
  "account-security": false,
});

const navRef = ref<HTMLElement | null>(null);
let initialHashApplied = false;
let cleanupScrollObserver: (() => void) | null = null;

useInkIndicator(
  navRef,
  () => (settings.value ? `${activeSection.value}:${locale.value}` : null),
  "underline",
);

async function loadSettings() {
  loadState.value = "loading";
  error.value = "";
  try {
    const res = await adminApi.getSettings();
    settings.value = res.settings;
    locked.value = res.locked;
    sessionExpired.value = false;
    loadState.value = "ready";
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      loadState.value = "unauthorized";
      return;
    }
    error.value = err instanceof AdminApiError ? err.message : "";
    loadState.value = "error";
  }
}

onMounted(() => {
  void loadSettings();
});

watch(settings, (next) => {
  if (!next) return;
  setSiteFonts(next.fonts);
  setCodeTheme(next.codeTheme);
  setSiteMotif(next.motif);
});

watch(settings, async (next) => {
  if (!next || typeof window === "undefined") return;
  await nextTick();

  if (!initialHashApplied) {
    initialHashApplied = true;
    const rawHash = window.location.hash.replace(/^#/, "");
    if (VALID_SECTION_IDS.has(rawHash)) {
      const id = rawHash as SectionId;
      activeSection.value = id;
      const target = document.getElementById(id);
      if (target) {
        target.scrollIntoView({
          behavior: prefersReducedMotion() ? "auto" : "smooth",
          block: "start",
        });
      }
    }
  }

  cleanupScrollObserver?.();
  cleanupScrollObserver = null;

  const elements = SETTINGS_SECTIONS.map((s) => document.getElementById(s.id)).filter(
    (el): el is HTMLElement => el !== null,
  );
  const firstEl = elements[0];
  const nav = navRef.value;
  if (!firstEl || !nav) return;

  const root = document.documentElement;
  const header = document.getElementById("site-header");
  let threshold = 0;

  const updateFromScroll = () => {
    if (window.innerHeight + window.scrollY >= root.scrollHeight - 4) {
      activeSection.value = "account-security";
      return;
    }
    let current = firstEl.id as SectionId;
    for (const el of elements) {
      if (el.getBoundingClientRect().top <= threshold) {
        current = el.id as SectionId;
      }
    }
    activeSection.value = current;
  };

  const measure = () => {
    root.style.setProperty("--settings-bar-height", `${nav.offsetHeight}px`);
    const headerHeight = header?.offsetHeight ?? 80;
    threshold = Math.max(headerHeight + 96, window.innerHeight * 0.28);
    updateFromScroll();
  };

  const observer = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
  observer?.observe(nav);
  if (header) observer?.observe(header);
  measure();
  window.addEventListener("resize", measure);
  window.addEventListener("scroll", updateFromScroll, { passive: true });

  cleanupScrollObserver = () => {
    observer?.disconnect();
    window.removeEventListener("resize", measure);
    window.removeEventListener("scroll", updateFromScroll);
  };
});

function onBeforeUnload(event: BeforeUnloadEvent) {
  if (!Object.values(dirtyMap.value).some(Boolean)) return;
  event.preventDefault();
  event.returnValue = "";
}

const {
  confirmOpen: leaveConfirmOpen,
  confirmLeave,
  cancelLeave,
} = useLeaveConfirm({
  isDirty: () => Object.values(dirtyMap.value).some(Boolean),
});

onMounted(() => {
  window.addEventListener("beforeunload", onBeforeUnload);
});

onUnmounted(() => {
  window.removeEventListener("beforeunload", onBeforeUnload);
  cleanupScrollObserver?.();
  if (typeof document !== "undefined") {
    document.documentElement.style.removeProperty("--settings-bar-height");
  }
});

// Section-scoped merges so sibling Profile/Motif/Comments saves never clobber newer state.
function handleProfileUpdated(next: SiteSettings) {
  sessionExpired.value = false;
  settings.value = settings.value
    ? {
        ...next,
        fonts: settings.value.fonts,
        motif: settings.value.motif,
        comments: settings.value.comments,
      }
    : next;
}

function handleMotifUpdated(next: SiteSettings) {
  sessionExpired.value = false;
  settings.value = settings.value ? { ...settings.value, motif: next.motif } : next;
}

function handleCommentsUpdated(next: SiteSettings) {
  sessionExpired.value = false;
  settings.value = settings.value ? { ...settings.value, comments: next.comments } : next;
}

function handleFontsUpdated(fonts: CustomFontsSettings) {
  sessionExpired.value = false;
  if (!settings.value) return;
  settings.value = {
    ...settings.value,
    fonts,
  };
}

function setSectionDirty(id: SectionId, dirty: boolean) {
  if (dirtyMap.value[id] !== dirty) {
    dirtyMap.value = { ...dirtyMap.value, [id]: dirty };
  }
}

function jumpToSection(id: SectionId) {
  activeSection.value = id;
  window.history.replaceState(null, "", `#${id}`);
  const target = document.getElementById(id);
  if (target) {
    target.scrollIntoView({
      behavior: prefersReducedMotion() ? "auto" : "smooth",
      block: "start",
    });
    target.focus({ preventScroll: true });
  }
}
</script>

<template>
  <section aria-labelledby="admin-settings-title">
    <div class="flex flex-wrap items-baseline justify-between gap-x-5 gap-y-3 mb-6">
      <h1
        id="admin-settings-title"
        class="font-serif font-reading-semibold text-[clamp(26px,5vw+7px,36px)] leading-[1.3] md:leading-[1.25] tracking-normal [html[lang='en']_&]:tracking-[-0.02em] wrap-anywhere text-ink"
      >
        {{ t(locale, "adminSettingsTitle") }}
      </h1>
    </div>

    <SessionNotice v-if="loadState === 'unauthorized' && !settings" />

    <p
      v-else-if="loadState === 'loading' && !settings"
      class="text-[13px]/[1.65] font-sans text-metadata tabular-nums"
    >
      {{ t(locale, "loading") }}
    </p>

    <div v-else-if="loadState === 'error' && !settings" class="grid gap-4 content-start">
      <FeedbackNote tone="error">{{ error || t(locale, "loadFailed") }}</FeedbackNote>
      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <Button @click="loadSettings">
          <Icon :icon="RefreshCw" :size="14" />
          <span>{{ t(locale, "retry") }}</span>
        </Button>
      </div>
    </div>

    <template v-else-if="settings">
      <div v-if="sessionExpired" class="mb-5">
        <SessionNotice new-tab />
      </div>

      <div
        class="grid grid-cols-1 lg:grid-cols-[200px_minmax(0,1fr)] gap-3 lg:gap-x-10 lg:gap-y-5 items-start [&>*]:min-w-0"
      >
        <nav
          ref="navRef"
          class="group/snav sticky isolate z-(--z-sticky) top-(--header-height) lg:top-[calc(var(--header-height)+16px)] flex flex-row flex-nowrap lg:flex-col items-center lg:items-start gap-x-4 lg:gap-x-0 overflow-x-auto overflow-y-hidden lg:overflow-visible no-scrollbar bg-paper lg:bg-transparent -ml-[max(var(--gutter),env(safe-area-inset-left))] -mr-[max(var(--gutter),env(safe-area-inset-right))] pl-[max(var(--gutter),env(safe-area-inset-left))] pr-[max(var(--gutter),env(safe-area-inset-right))] lg:mx-0 lg:px-0 pb-0.5 lg:pb-0 lg:pl-3 border-b lg:border-b-0 lg:border-l border-hairline transition-colors duration-180 ease-out"
          data-ink-group="settings"
          data-ink-scrollable=""
          :aria-label="t(locale, 'adminSettingsGroups')"
        >
          <Tooltip
            v-for="section in SETTINGS_SECTIONS"
            :key="section.id"
            :content="t(locale, 'unsavedChanges')"
            :disabled="!dirtyMap[section.id]"
          >
            <a
              :href="`#${section.id}`"
              class="flex-none whitespace-nowrap inline-flex items-center gap-1.5 min-h-[40px] lg:min-h-[34px] p-0 border-0 bg-transparent text-secondary text-[14px]/[1.5] font-sans font-ui-medium tracking-[0.02em] no-underline hover:no-underline hover:text-ink transition-colors duration-160 ease-ink aria-[current]:text-ink aria-[current]:font-ui-semibold aria-[current]:shadow-[inset_0_-1px_var(--ink)] group-data-[ink-ready]/snav:aria-[current]:shadow-none"
              :data-ink-item="section.id"
              :aria-current="activeSection === section.id ? 'location' : undefined"
              @click.prevent="jumpToSection(section.id)"
            >
              <span>{{ t(locale, section.labelKey) }}</span>
              <template v-if="dirtyMap[section.id]">
                <span
                  class="inline-block size-1.5 rounded-full bg-ink shrink-0"
                  aria-hidden="true"
                />
                <span class="sr-only">{{ t(locale, "unsavedChanges") }}</span>
              </template>
            </a>
          </Tooltip>
        </nav>

        <div>
          <SettingsProfileSection
            :settings="settings"
            :locked="locked"
            @updated="handleProfileUpdated"
            @dirty-change="setSectionDirty('site-profile', $event)"
            @unauthorized="sessionExpired = true"
          />
          <SettingsFontsSection
            :fonts="settings.fonts"
            @fonts-updated="handleFontsUpdated"
            @dirty-change="setSectionDirty('typography-fonts', $event)"
            @unauthorized="sessionExpired = true"
          />
          <SettingsMotifSection
            :motif="settings.motif"
            @updated="handleMotifUpdated"
            @dirty-change="setSectionDirty('seasonal-motifs', $event)"
            @unauthorized="sessionExpired = true"
          />
          <SettingsCommentsSection
            :comments="settings.comments"
            @updated="handleCommentsUpdated"
            @dirty-change="setSectionDirty('comment-policy', $event)"
            @unauthorized="sessionExpired = true"
          />
          <SettingsSecuritySection @unauthorized="sessionExpired = true" />
        </div>
      </div>
    </template>

    <ConfirmDialog
      :open="leaveConfirmOpen"
      :title="t(locale, 'discardChanges')"
      :message="t(locale, 'editorUnsavedLeave')"
      destructive
      @close="cancelLeave"
      @confirm="confirmLeave"
    />
  </section>
</template>
