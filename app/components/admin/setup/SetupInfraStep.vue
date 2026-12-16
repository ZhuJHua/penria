<script setup lang="ts">
import { ArrowLeft } from "lucide-vue-next";
import { computed } from "vue";
import { type Locale, t, tf } from "#shared/i18n";
import type { OpenSetupState, SslMode } from "#shared/schema";
import {
  Button,
  FeedbackNote,
  Field,
  FieldError,
  Icon,
  SegmentedControl,
  ServiceStamp,
} from "~/components/ui";
import {
  DEFAULT_MEILISEARCH_INDEX,
  DEFAULT_POSTGRES_PORT,
  getEffectiveDriverLabel,
  getProbeFeedback,
  getServiceStampInfo,
  isErrorProbeStatus,
  isServiceExternal,
  SERVICE_KEYS,
  type ServiceKey,
  type ServicesFormState,
  SSL_MODES,
  serviceNeedsProbe,
} from "../setup-helpers";
import { type ServiceUpdatePayload, serviceTitle } from "./types";

const props = defineProps<{
  locale: Locale;
  initialState: OpenSetupState;
  services: ServicesFormState;
  expandedServices: Record<ServiceKey, boolean>;
  autoProbing: boolean;
  infraBusy: boolean;
  infraError: string | null;
  showUseDefaults: boolean;
}>();

const emit = defineEmits<{
  toggleExpand: [key: ServiceKey];
  updateService: [payload: ServiceUpdatePayload];
  probe: [key: ServiceKey];
  back: [];
  useDefaults: [];
  submit: [];
}>();

function driverOptions(key: ServiceKey) {
  if (key === "database") {
    return [
      { value: "builtIn" as const, label: t(props.locale, "setupDriverSqliteDefault") },
      { value: "external" as const, label: t(props.locale, "setupDriverPostgres") },
    ];
  }
  if (key === "cache") {
    return [
      { value: "builtIn" as const, label: t(props.locale, "setupDriverMemoryDefault") },
      { value: "external" as const, label: t(props.locale, "setupDriverRedis") },
    ];
  }
  return [
    { value: "builtIn" as const, label: t(props.locale, "setupDriverMiniSearchDefault") },
    { value: "external" as const, label: t(props.locale, "setupDriverMeilisearch") },
  ];
}

const dbMethodOptions = computed(() => [
  { value: "url" as const, label: t(props.locale, "setupDbMethodUrl") },
  { value: "fields" as const, label: t(props.locale, "setupDbMethodFields") },
]);

function updateService<K extends ServiceKey>(key: K, patch: Partial<ServicesFormState[K]>) {
  emit("updateService", { key, patch } as ServiceUpdatePayload);
}
</script>

<template>
  <form class="grid gap-6 content-start min-w-0" novalidate @submit.prevent="emit('submit')">
    <div class="grid gap-1.5">
      <h1
        id="setup-stage-title"
        class="font-serif font-reading-semibold text-[27px]/[1.35] md:text-[32px]/[1.3] tracking-[-0.015em] text-ink wrap-anywhere focus:outline-none"
        tabindex="-1"
      >
        {{ t(props.locale, "setupStepConnect") }}
      </h1>
      <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
        {{ t(props.locale, "setupInfraDesc") }}
      </p>
    </div>

    <div class="grid gap-3">
      <div
        v-for="key in SERVICE_KEYS"
        :key="key"
        class="border border-hairline rounded-[2px] px-3 py-3.5 md:px-4 min-w-0 grid gap-3 transition-colors duration-180 ease-out"
      >
        <div class="flex flex-wrap items-start justify-between gap-x-3 gap-y-2">
          <div class="flex-1 min-w-0 grid gap-0.5 content-start [&>*]:wrap-anywhere">
            <strong>{{ serviceTitle(props.locale, key) }}</strong>
            <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums wrap-anywhere">
              {{
                getEffectiveDriverLabel(props.locale, props.initialState, props.services, key, true)
              }}
            </span>
          </div>
          <div class="flex flex-wrap items-center gap-2 shrink-0">
            <ServiceStamp
              :tone="
                getServiceStampInfo(props.locale, props.initialState, props.services, key).tone
              "
            >
              {{ getServiceStampInfo(props.locale, props.initialState, props.services, key).label }}
            </ServiceStamp>
            <Button
              v-if="!props.initialState.lockedByEnv[key]"
              variant="quiet"
              :disabled="props.autoProbing || props.infraBusy"
              :aria-expanded="
                props.expandedServices[key] || isErrorProbeStatus(props.services[key].probe)
              "
              @click="emit('toggleExpand', key)"
            >
              {{
                t(
                  props.locale,
                  props.expandedServices[key] || isErrorProbeStatus(props.services[key].probe)
                    ? "setupServiceCollapse"
                    : "setupServiceCustomize",
                )
              }}
            </Button>
          </div>
        </div>

        <FeedbackNote
          v-if="getProbeFeedback(props.locale, props.services, key)"
          :tone="getProbeFeedback(props.locale, props.services, key)!.tone"
        >
          {{ getProbeFeedback(props.locale, props.services, key)!.message }}
        </FeedbackNote>

        <div
          v-if="props.initialState.lockedByEnv[key]"
          class="flex flex-wrap items-center gap-2 min-w-0"
        >
          <span class="text-[13px]/[1.65] font-sans text-metadata tabular-nums wrap-anywhere">
            {{ t(props.locale, "setupEnvManagedNotice") }}
          </span>
          <Button
            v-if="serviceNeedsProbe(props.initialState, props.services, key)"
            variant="quiet"
            :disabled="props.services[key].probe === 'testing' || props.infraBusy"
            @click="emit('probe', key)"
          >
            {{
              props.services[key].probe === "testing"
                ? t(props.locale, "setupBtnTesting")
                : t(props.locale, "setupBtnTestConnection")
            }}
          </Button>
        </div>

        <fieldset
          v-else-if="props.expandedServices[key] || isErrorProbeStatus(props.services[key].probe)"
          class="border-0 m-0 p-0 min-w-0 grid gap-3 pt-3 border-t border-hairline"
          :disabled="
            props.autoProbing || props.infraBusy || props.services[key].probe === 'testing'
          "
        >
          <SegmentedControl
            :group-id="`setup-driver-${key}`"
            :label="serviceTitle(props.locale, key)"
            :model-value="props.services[key].driver"
            :options="driverOptions(key)"
            @update:model-value="(nextDriver) => updateService(key, { driver: nextDriver })"
          />

          <div
            v-if="
              key === 'database' &&
              isServiceExternal(props.initialState, props.services, 'database')
            "
            class="grid gap-3"
          >
            <SegmentedControl
              group-id="setup-db-method"
              :label="t(props.locale, 'setupDbMethodLabel')"
              :model-value="props.services.database.method"
              :options="dbMethodOptions"
              @update:model-value="(method) => updateService('database', { method })"
            />

            <Field
              v-if="props.services.database.method === 'url'"
              :label="t(props.locale, 'setupFieldDbUrl')"
              html-for="setup-db-url"
              required
            >
              <input
                id="setup-db-url"
                type="url"
                autocomplete="off"
                :spellcheck="false"
                placeholder="postgresql://user:pass@host:5432/penria"
                :value="props.services.database.url"
                @input="
                  updateService('database', { url: ($event.target as HTMLInputElement).value })
                "
              >
            </Field>

            <div
              v-else
              class="grid grid-cols-1 md:grid-cols-2 gap-4 items-start [&>*]:min-w-0 [&>*]:content-start"
            >
              <Field :label="t(props.locale, 'setupFieldHost')" html-for="setup-db-host" required>
                <input
                  id="setup-db-host"
                  autocomplete="off"
                  placeholder="127.0.0.1"
                  :value="props.services.database.host"
                  @input="
                    updateService('database', { host: ($event.target as HTMLInputElement).value })
                  "
                >
              </Field>
              <Field :label="t(props.locale, 'setupFieldPort')" html-for="setup-db-port">
                <input
                  id="setup-db-port"
                  inputmode="numeric"
                  :placeholder="DEFAULT_POSTGRES_PORT"
                  :value="props.services.database.port"
                  @input="
                    updateService('database', { port: ($event.target as HTMLInputElement).value })
                  "
                >
              </Field>
              <Field
                :label="t(props.locale, 'setupFieldDatabase')"
                html-for="setup-db-name"
                required
              >
                <input
                  id="setup-db-name"
                  autocomplete="off"
                  :value="props.services.database.database"
                  @input="
                    updateService('database', {
                      database: ($event.target as HTMLInputElement).value,
                    })
                  "
                >
              </Field>
              <Field :label="t(props.locale, 'setupFieldUser')" html-for="setup-db-user" required>
                <input
                  id="setup-db-user"
                  autocomplete="off"
                  :value="props.services.database.user"
                  @input="
                    updateService('database', { user: ($event.target as HTMLInputElement).value })
                  "
                >
              </Field>
              <Field
                :label="t(props.locale, 'setupFieldPassword')"
                html-for="setup-db-password"
                required
              >
                <input
                  id="setup-db-password"
                  type="password"
                  autocomplete="off"
                  :value="props.services.database.password"
                  @input="
                    updateService('database', {
                      password: ($event.target as HTMLInputElement).value,
                    })
                  "
                >
              </Field>
              <Field :label="t(props.locale, 'setupFieldSslMode')" html-for="setup-db-ssl">
                <select
                  id="setup-db-ssl"
                  :value="props.services.database.ssl"
                  @change="
                    updateService('database', {
                      ssl: ($event.target as HTMLSelectElement).value as SslMode,
                    })
                  "
                >
                  <option v-for="m in SSL_MODES" :key="m" :value="m">{{ m }}</option>
                </select>
              </Field>
            </div>
          </div>

          <Field
            v-if="key === 'cache' && isServiceExternal(props.initialState, props.services, 'cache')"
            :label="t(props.locale, 'setupFieldRedisUrl')"
            html-for="setup-cache-url"
            required
          >
            <input
              id="setup-cache-url"
              type="url"
              autocomplete="off"
              :spellcheck="false"
              placeholder="redis://127.0.0.1:6379"
              :value="props.services.cache.url"
              @input="updateService('cache', { url: ($event.target as HTMLInputElement).value })"
            >
          </Field>

          <div
            v-if="
              key === 'search' && isServiceExternal(props.initialState, props.services, 'search')
            "
            class="grid grid-cols-1 md:grid-cols-2 gap-4 items-start [&>*]:min-w-0 [&>*]:content-start"
          >
            <Field
              :label="t(props.locale, 'setupFieldMeiliUrl')"
              html-for="setup-search-url"
              required
              span-all
            >
              <input
                id="setup-search-url"
                type="url"
                autocomplete="off"
                :spellcheck="false"
                placeholder="http://127.0.0.1:7700"
                :value="props.services.search.url"
                @input="updateService('search', { url: ($event.target as HTMLInputElement).value })"
              >
            </Field>
            <Field :label="t(props.locale, 'setupFieldMeiliKey')" html-for="setup-search-key">
              <input
                id="setup-search-key"
                type="password"
                autocomplete="off"
                :value="props.services.search.apiKey"
                @input="
                  updateService('search', { apiKey: ($event.target as HTMLInputElement).value })
                "
              >
            </Field>
            <Field :label="t(props.locale, 'setupFieldMeiliIndex')" html-for="setup-search-index">
              <input
                id="setup-search-index"
                autocomplete="off"
                :placeholder="DEFAULT_MEILISEARCH_INDEX"
                :value="props.services.search.indexName"
                @input="
                  updateService('search', { indexName: ($event.target as HTMLInputElement).value })
                "
              >
            </Field>
          </div>

          <div
            v-if="serviceNeedsProbe(props.initialState, props.services, key)"
            class="flex flex-wrap items-center gap-2 min-w-0"
          >
            <Button
              :disabled="
                props.autoProbing || props.services[key].probe === 'testing' || props.infraBusy
              "
              @click="emit('probe', key)"
            >
              {{
                props.services[key].probe === "testing"
                  ? t(props.locale, "setupBtnTesting")
                  : t(props.locale, "setupBtnTestConnection")
              }}
            </Button>
          </div>
        </fieldset>
      </div>
    </div>

    <p class="text-[13px]/[1.65] font-sans text-metadata tabular-nums">
      {{ tf(props.locale, "setupMediaLocalHint", { path: "/data/uploads" }) }}
    </p>
    <FieldError :message="props.infraError" />

    <div
      class="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-hairline pt-4 mt-1 [&>:last-child]:ml-auto"
    >
      <Button :disabled="props.autoProbing || props.infraBusy" @click="emit('back')">
        <Icon :icon="ArrowLeft" :size="15" />
        {{ t(props.locale, "setupBtnBack") }}
      </Button>
      <div class="flex flex-wrap items-center gap-2 min-w-0">
        <Button
          v-if="props.showUseDefaults"
          :disabled="props.autoProbing || props.infraBusy"
          @click="emit('useDefaults')"
        >
          {{ t(props.locale, "setupBtnUseDefaults") }}
        </Button>
        <Button type="submit" variant="primary" :disabled="props.autoProbing || props.infraBusy">
          {{
            props.autoProbing || props.infraBusy
              ? t(props.locale, "setupBtnTesting")
              : t(props.locale, "setupBtnContinue")
          }}
        </Button>
      </div>
    </div>
  </form>
</template>
