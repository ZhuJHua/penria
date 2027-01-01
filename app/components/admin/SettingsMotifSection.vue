<script setup lang="ts">
import { storeToRefs } from "pinia";
import { computed, onBeforeUnmount, onMounted, ref, watch } from "vue";
import { t, tf } from "#shared/i18n/admin";
import {
  MOTIF_CATALOG,
  MOTIF_LIST,
  type MotifId,
  msUntilNextMotifDay,
  resolveActiveMotif,
} from "#shared/lib/motif";
import type {
  MotifDensity,
  MotifMode,
  SiteMotifSettings,
  SiteSettings,
  UpdateSiteMotifSettingsInput,
} from "#shared/schema";
import {
  Button,
  DatePicker,
  FeedbackNote,
  Field,
  Input,
  RadioGroup,
  type RadioOption,
  SegmentedControl,
} from "~/components/ui";
import { useSiteStore } from "~/stores/site";
import { useToastStore } from "~/stores/toast";
import { AdminApiError, adminApi } from "~/utils/admin-api";

const props = defineProps<{
  motif: SiteMotifSettings;
}>();

const emit = defineEmits<{
  updated: [next: SiteSettings];
  dirtyChange: [dirty: boolean];
  unauthorized: [];
}>();

const { locale } = storeToRefs(useSiteStore());
const { toast } = useToastStore();

const baseline = ref<SiteMotifSettings>(props.motif);
const mode = ref<MotifMode>(props.motif.mode);
const selectedMotif = ref<MotifId>(props.motif.motif);
const density = ref<MotifDensity>(props.motif.density);
const greeting = ref(props.motif.greeting);
const expiresAt = ref(props.motif.expiresAt);
const expiresAtIncomplete = ref(false);
const expiresAtResetKey = ref(0);
const expiresAtError = ref("");
const saving = ref(false);
const error = ref("");
const statusClock = ref(new Date());

let dayRolloverTimer: ReturnType<typeof setTimeout> | null = null;

function clearDayRolloverTimer() {
  if (dayRolloverTimer !== null) {
    clearTimeout(dayRolloverTimer);
    dayRolloverTimer = null;
  }
}

function scheduleDayRollover() {
  clearDayRolloverTimer();
  dayRolloverTimer = setTimeout(() => {
    statusClock.value = new Date();
    scheduleDayRollover();
  }, msUntilNextMotifDay());
}

function handleVisibilityChange() {
  if (document.visibilityState === "visible") {
    statusClock.value = new Date();
    scheduleDayRollover();
  }
}

onMounted(() => {
  scheduleDayRollover();
  document.addEventListener("visibilitychange", handleVisibilityChange);
});

onBeforeUnmount(() => {
  clearDayRolloverTimer();
  document.removeEventListener("visibilitychange", handleVisibilityChange);
});

function applyDraftFrom(source: SiteMotifSettings) {
  mode.value = source.mode;
  selectedMotif.value = source.motif;
  density.value = source.density;
  greeting.value = source.greeting;
  expiresAt.value = source.expiresAt;
  expiresAtIncomplete.value = false;
  expiresAtError.value = "";
  expiresAtResetKey.value += 1;
  error.value = "";
}

function handleExpiresAtIncomplete(incomplete: boolean) {
  expiresAtIncomplete.value = incomplete;
  if (!incomplete && expiresAtError.value) {
    expiresAtError.value = "";
  }
}

const trimmedGreeting = computed(() => greeting.value.trim());

// Reflect the persisted live settings, not unsaved draft changes.
const activeNow = computed(() => resolveActiveMotif(baseline.value, statusClock.value));

const greetingPlaceholder = computed(() => {
  const targetId = mode.value === "manual" ? selectedMotif.value : activeNow.value;
  return targetId ? t(locale.value, MOTIF_CATALOG[targetId].defaultGreetingKey) : "";
});

const modeOptions = computed<RadioOption<MotifMode>[]>(() => [
  {
    value: "auto",
    label: t(locale.value, "settingsMotifModeAuto"),
    description: t(locale.value, "settingsMotifModeAutoHint"),
  },
  {
    value: "manual",
    label: t(locale.value, "settingsMotifModeManual"),
    description: t(locale.value, "settingsMotifModeManualHint"),
  },
  {
    value: "off",
    label: t(locale.value, "settingsMotifModeOff"),
    description: t(locale.value, "settingsMotifModeOffHint"),
  },
]);

const motifOptions = computed<RadioOption<MotifId>[]>(() =>
  MOTIF_LIST.map((item) => ({
    value: item.id,
    label: t(locale.value, item.labelKey),
    description: t(locale.value, item.windowHintKey),
  })),
);

const densityOptions = computed(() => [
  { value: "subtle" as const, label: t(locale.value, "settingsMotifDensitySubtle") },
  { value: "balanced" as const, label: t(locale.value, "settingsMotifDensityBalanced") },
  { value: "festive" as const, label: t(locale.value, "settingsMotifDensityFestive") },
]);

const dirty = computed(
  () =>
    mode.value !== baseline.value.mode ||
    (mode.value !== "off" &&
      (density.value !== baseline.value.density ||
        trimmedGreeting.value !== baseline.value.greeting.trim())) ||
    (mode.value === "manual" &&
      (selectedMotif.value !== baseline.value.motif ||
        expiresAt.value !== baseline.value.expiresAt ||
        expiresAtIncomplete.value)),
);

watch(mode, (next, prev) => {
  if (prev === "manual" && next !== "manual") {
    if (expiresAtIncomplete.value) expiresAt.value = baseline.value.expiresAt;
    expiresAtIncomplete.value = false;
    expiresAtError.value = "";
    expiresAtResetKey.value += 1;
  }
});

watch(
  dirty,
  (isDirty) => {
    emit("dirtyChange", isDirty);
  },
  { immediate: true },
);

async function handleSubmit() {
  error.value = "";
  expiresAtError.value = "";

  if (mode.value === "manual" && expiresAtIncomplete.value) {
    expiresAtError.value = t(locale.value, "settingsMotifExpiresAtInvalid");
    return;
  }

  const patch: UpdateSiteMotifSettingsInput = {};
  if (mode.value !== baseline.value.mode) patch.mode = mode.value;
  if (mode.value !== "off") {
    if (density.value !== baseline.value.density) patch.density = density.value;
    if (trimmedGreeting.value !== baseline.value.greeting.trim()) {
      patch.greeting = trimmedGreeting.value;
    }
  }
  if (mode.value === "manual") {
    if (selectedMotif.value !== baseline.value.motif) patch.motif = selectedMotif.value;
    if (expiresAt.value !== baseline.value.expiresAt) patch.expiresAt = expiresAt.value;
  }

  if (Object.keys(patch).length === 0) return;

  saving.value = true;
  try {
    const res = await adminApi.updateSettings({ motif: patch });
    baseline.value = res.settings.motif;
    applyDraftFrom(res.settings.motif);
    statusClock.value = new Date();
    emit("updated", res.settings);
    toast(t(locale.value, "saved"), "success");
  } catch (err) {
    if (err instanceof AdminApiError && err.status === 401) {
      emit("unauthorized");
      return;
    }
    error.value = err instanceof AdminApiError ? err.message : t(locale.value, "errorGeneric");
  } finally {
    saving.value = false;
  }
}
</script>

<template>
  <section
    id="seasonal-motifs"
    class="pt-5 pb-[26px] border-t border-hairline transition-colors duration-180 ease-out scroll-mt-[var(--settings-bar-height,0px)] lg:scroll-mt-0 focus:outline-none"
    tabindex="-1"
    aria-labelledby="settings-motif-heading"
  >
    <h2
      id="settings-motif-heading"
      class="font-serif font-reading-semibold text-[26px]/[1.4] wrap-anywhere text-ink mb-3"
    >
      {{ t(locale, "settingsGroupMotif") }}
    </h2>

    <form class="grid gap-4 content-start" novalidate @submit.prevent="handleSubmit">
      <p class="text-[13px]/[1.65] font-sans text-metadata">
        {{ t(locale, "settingsMotifDesc") }}
      </p>

      <FeedbackNote v-if="error" tone="error">{{ error }}</FeedbackNote>

      <FeedbackNote :tone="activeNow ? 'info' : undefined">
        {{
          activeNow
            ? tf(locale, "settingsMotifActiveNow", {
                name: t(locale, MOTIF_CATALOG[activeNow].labelKey),
              })
            : t(locale, "settingsMotifInactiveNow")
        }}
      </FeedbackNote>

      <fieldset class="border-0 m-0 p-0 min-w-0 grid gap-4 content-start" :disabled="saving">
        <Field :label="t(locale, 'settingsMotifMode')">
          <RadioGroup
            v-model="mode"
            name="motif-mode"
            variant="card"
            orientation="horizontal"
            class="sm:grid-cols-3"
            :aria-label="t(locale, 'settingsMotifMode')"
            :options="modeOptions"
            :disabled="saving"
          />
        </Field>

        <Field v-if="mode === 'manual'" :label="t(locale, 'settingsMotifSelect')">
          <RadioGroup
            v-model="selectedMotif"
            name="motif-select"
            variant="card"
            orientation="horizontal"
            :aria-label="t(locale, 'settingsMotifSelect')"
            :options="motifOptions"
            :disabled="saving"
          >
            <template #option="{ option }">
              <span
                class="inline-flex items-center gap-2 font-sans text-[14px]/[1.4] font-ui-semibold text-ink min-w-0"
              >
                <span
                  class="inline-block size-2 rounded-full shrink-0"
                  :style="{ backgroundColor: MOTIF_CATALOG[option.value].color }"
                  aria-hidden="true"
                />
                <span class="min-w-0 truncate">{{ option.label }}</span>
              </span>
              <p
                v-if="option.description"
                class="mt-0.5 font-sans text-[12.5px]/[1.55] font-ui-regular text-metadata"
              >
                {{ option.description }}
              </p>
            </template>
          </RadioGroup>
        </Field>

        <Field v-if="mode !== 'off'" :label="t(locale, 'settingsMotifDensity')">
          <SegmentedControl
            group-id="motif-density"
            :label="t(locale, 'settingsMotifDensity')"
            v-model="density"
            :options="densityOptions"
            :disabled="saving"
          />
        </Field>

        <div
          v-if="mode !== 'off'"
          class="grid grid-cols-1 md:grid-cols-2 gap-4 items-start [&>*]:min-w-0 [&>*]:content-start"
        >
          <Field
            :label="t(locale, 'settingsMotifGreeting')"
            html-for="motif-greeting"
            :hint="t(locale, 'settingsMotifGreetingHint')"
            :span-all="mode !== 'manual'"
          >
            <Input
              id="motif-greeting"
              v-model="greeting"
              type="text"
              maxlength="80"
              :placeholder="greetingPlaceholder"
            />
          </Field>

          <Field
            v-if="mode === 'manual'"
            :label="t(locale, 'settingsMotifExpiresAt')"
            html-for="motif-expires-at"
            :hint="t(locale, 'settingsMotifExpiresAtHint')"
            :error="expiresAtError || undefined"
          >
            <DatePicker
              :key="expiresAtResetKey"
              id="motif-expires-at"
              v-model="expiresAt"
              clearable
              @incomplete-change="handleExpiresAtIncomplete"
            />
          </Field>
        </div>

        <div
          v-if="mode === 'auto'"
          class="bg-inset border border-hairline rounded-control px-4 py-3.5 grid gap-2.5 content-start"
        >
          <span class="text-[13px]/[1.65] font-sans font-ui-medium text-secondary">
            {{ t(locale, "settingsMotifScheduleHeading") }}
          </span>
          <dl class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-2 m-0">
            <div
              v-for="item in MOTIF_LIST"
              :key="item.id"
              class="flex items-baseline justify-between gap-3 text-[13px]/[1.55] font-sans"
            >
              <dt class="inline-flex items-center gap-1.5 text-ink font-ui-medium min-w-0">
                <span
                  class="inline-block size-2 rounded-full shrink-0"
                  :style="{ backgroundColor: item.color }"
                  aria-hidden="true"
                />
                <span class="truncate">{{ t(locale, item.labelKey) }}</span>
              </dt>
              <dd class="m-0 text-metadata tabular-nums shrink-0">
                {{ t(locale, item.windowHintKey) }}
              </dd>
            </div>
          </dl>
        </div>

        <div
          class="flex flex-wrap items-center justify-between gap-x-4 gap-y-3 pt-4 mt-2 border-t border-hairline"
        >
          <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
            {{ t(locale, dirty ? "settingsSectionDirty" : "settingsSectionSaved") }}
          </span>
          <div class="flex flex-wrap items-center gap-2 min-w-0">
            <Button type="button" :disabled="saving || !dirty" @click="applyDraftFrom(baseline)">
              {{ t(locale, "discardChanges") }}
            </Button>
            <Button type="submit" variant="primary" :disabled="saving || !dirty">
              {{ saving ? t(locale, "saving") : t(locale, "settingsSaveMotif") }}
            </Button>
          </div>
        </div>
      </fieldset>
    </form>
  </section>
</template>
