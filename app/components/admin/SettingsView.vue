<script setup lang="ts">
import { RefreshCw } from "lucide-vue-next";
import { nextTick, onMounted, onUnmounted, ref, watch } from "vue";
import { type MessageKey, t } from "#shared/i18n";
import type { CustomFontSlotConfig, FontSlot, SiteSettings } from "#shared/schema";
import { Button, FeedbackNote, Icon, useInkIndicator } from "~/components/ui";
import { useAdminLocale } from "~/composables/useAdminLocale";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import { prefersReducedMotion } from "./format";
import SessionNotice from "./SessionNotice.vue";
import SettingsCommentsSection from "./SettingsCommentsSection.vue";
import SettingsFontsSection from "./SettingsFontsSection.vue";
import SettingsProfileSection from "./SettingsProfileSection.vue";
import SettingsSecuritySection from "./SettingsSecuritySection.vue";

type SectionId = "site-profile" | "typography-fonts" | "comment-policy" | "account-security";

const SETTINGS_SECTIONS: readonly { id: SectionId; labelKey: MessageKey }[] = [
  { id: "site-profile", labelKey: "settingsGroupProfile" },
  { id: "typography-fonts", labelKey: "settingsGroupFonts" },
  { id: "comment-policy", labelKey: "settingsGroupComments" },
  { id: "account-security", labelKey: "settingsGroupSecurity" },
];

const VALID_SECTION_IDS = new Set<string>(SETTINGS_SECTIONS.map((s) => s.id));

const { locale, setSiteFonts } = useAdminLocale();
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
  if (next) setSiteFonts(next.fonts);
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

onUnmounted(() => {
  cleanupScrollObserver?.();
});

// Section-scoped merges so sibling Profile/Comments saves never clobber newer Fonts state.
function handleProfileUpdated(next: SiteSettings) {
  sessionExpired.value = false;
  settings.value = settings.value
    ? { ...next, fonts: settings.value.fonts, comments: settings.value.comments }
    : next;
}

function handleCommentsUpdated(next: SiteSettings) {
  sessionExpired.value = false;
  settings.value = settings.value ? { ...settings.value, comments: next.comments } : next;
}

function handleFontSlotUpdated(slot: FontSlot, font: CustomFontSlotConfig | null) {
  sessionExpired.value = false;
  if (!settings.value) return;
  settings.value = {
    ...settings.value,
    fonts: { ...settings.value.fonts, [slot]: font },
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
    <div class="page-head desk-heading">
      <h1 id="admin-settings-title" class="page-title">
        {{ t(locale, "adminSettingsTitle") }}
      </h1>
    </div>

    <SessionNotice v-if="loadState === 'unauthorized' && !settings" />

    <p v-else-if="loadState === 'loading' && !settings" class="meta">
      {{ t(locale, "loading") }}
    </p>

    <div v-else-if="loadState === 'error' && !settings" class="form-stack">
      <FeedbackNote tone="error">{{ error || t(locale, "loadFailed") }}</FeedbackNote>
      <div class="od-cluster">
        <Button @click="loadSettings">
          <Icon :icon="RefreshCw" :size="14" />
          <span>{{ t(locale, "retry") }}</span>
        </Button>
      </div>
    </div>

    <template v-else-if="settings">
      <div v-if="sessionExpired" style="margin-block-end: 20px;">
        <SessionNotice new-tab />
      </div>

      <div class="settings-layout">
        <nav
          ref="navRef"
          class="settings-index"
          data-ink-group="settings"
          :aria-label="t(locale, 'adminSettingsGroups')"
        >
          <a
            v-for="section in SETTINGS_SECTIONS"
            :key="section.id"
            :href="`#${section.id}`"
            class="quiet"
            :data-ink-item="section.id"
            :aria-current="activeSection === section.id ? 'location' : undefined"
            @click.prevent="jumpToSection(section.id)"
          >
            <span>{{ t(locale, section.labelKey) }}</span>
            <template v-if="dirtyMap[section.id]">
              <span
                class="settings-dirty-dot"
                aria-hidden="true"
                :title="t(locale, 'unsavedChanges')"
              />
              <span class="sr-only">{{ t(locale, "unsavedChanges") }}</span>
            </template>
          </a>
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
            @slot-updated="handleFontSlotUpdated"
            @dirty-change="setSectionDirty('typography-fonts', $event)"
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
  </section>
</template>
