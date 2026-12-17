import { nextTick, type Ref, ref, watch } from "vue";
import { type Locale, t } from "#shared/i18n";
import type { OpenSetupState, SetupProbeStatus, SetupTestConnectionResponse } from "#shared/schema";
import { AdminApiError, adminApi } from "~/utils/admin-api";
import {
  buildProbeRequest,
  createInitialServicesState,
  type ExistingSiteInfo,
  invalidateAllProbes,
  isPassingProbeStatus,
  SERVICE_KEYS,
  type ServiceKey,
  type ServicesFormState,
  serviceNeedsProbe,
  validateServiceConfig,
} from "../setup-helpers";
import type { ServiceUpdatePayload, SetupStep } from "./types";

export function useSetupProbes(options: {
  initialState: () => OpenSetupState;
  locale: Ref<Locale>;
  verifiedToken: Ref<string>;
  step: Ref<SetupStep>;
  onUnauthorized: () => void;
  onSetupClosed: () => Promise<boolean>;
  formatRateLimit: (err: AdminApiError) => string;
}) {
  const services = ref<ServicesFormState>(createInitialServicesState());
  const expandedServices = ref<Record<ServiceKey, boolean>>({
    database: false,
    cache: false,
    search: false,
  });
  const infraBusy = ref(false);
  const autoProbing = ref(false);
  const infraError = ref<string | null>(null);
  let autoProbedDb = false;

  async function probeService(
    key: ServiceKey,
    snapshot?: ServicesFormState,
  ): Promise<{
    ok: boolean;
    revision: number;
    status?: SetupProbeStatus;
    existingSite?: ExistingSiteInfo | null;
    focusId?: string | null;
  }> {
    const initialState = options.initialState();
    const currentServices = snapshot ?? services.value;
    const check = validateServiceConfig(key, initialState, currentServices);
    if (!check.valid) {
      expandedServices.value = { ...expandedServices.value, [key]: true };
      services.value = {
        ...services.value,
        [key]: {
          ...services.value[key],
          probe: "invalid_config",
          latencyMs: null,
          ...(key === "database" ? { existingSite: null } : {}),
        },
      };
      if (check.focusId && !infraBusy.value && !autoProbing.value) {
        await nextTick();
        document.getElementById(check.focusId)?.focus();
      }
      return { ok: false, revision: currentServices[key].revision, focusId: check.focusId };
    }

    const token = options.verifiedToken.value;
    if (!token) {
      options.onUnauthorized();
      return { ok: false, revision: currentServices[key].revision };
    }

    const nextRev = currentServices[key].revision + 1;
    services.value = {
      ...services.value,
      [key]: {
        ...currentServices[key],
        revision: nextRev,
        probe: "testing",
        latencyMs: null,
        ...(key === "database" ? { existingSite: null } : {}),
      },
    };

    try {
      const payload = buildProbeRequest(key, token, initialState, currentServices);
      const res: SetupTestConnectionResponse = await adminApi.testSetupConnection(payload);
      if (services.value[key].revision !== nextRev) {
        return { ok: false, revision: nextRev };
      }
      const resolvedExisting = key === "database" ? (res.existingSite ?? null) : undefined;
      services.value = {
        ...services.value,
        [key]: {
          ...services.value[key],
          probe: res.status,
          latencyMs: res.latencyMs,
          ...(key === "database" ? { existingSite: resolvedExisting ?? null } : {}),
        },
      };
      const ok = isPassingProbeStatus(key, res.status);
      if (!ok) {
        expandedServices.value = { ...expandedServices.value, [key]: true };
      }
      return {
        ok,
        revision: nextRev,
        status: res.status,
        existingSite: resolvedExisting ?? null,
      };
    } catch (err) {
      if (err instanceof AdminApiError) {
        if (err.status === 401) {
          options.onUnauthorized();
          return { ok: false, revision: nextRev };
        }
        if (err.code === "setup_closed" || err.code === "forbidden_origin") {
          const confirmedClosed = await options.onSetupClosed();
          if (confirmedClosed) return { ok: false, revision: nextRev };
          infraError.value =
            err.code === "setup_closed" ? t(options.locale.value, "loadFailed") : err.message;
        }
        if (err.status === 429) {
          infraError.value = options.formatRateLimit(err);
        }
      }
      expandedServices.value = { ...expandedServices.value, [key]: true };
      if (services.value[key].revision === nextRev) {
        services.value = {
          ...services.value,
          [key]: {
            ...services.value[key],
            probe: "unreachable",
            latencyMs: null,
            ...(key === "database" ? { existingSite: null } : {}),
          },
        };
      }
      return { ok: false, revision: nextRev };
    }
  }

  watch([options.step, options.verifiedToken], ([currentStep, token]) => {
    if (currentStep !== 2 || !token || autoProbedDb) return;
    if (services.value.database.probe !== "untested") return;
    autoProbedDb = true;
    autoProbing.value = true;
    void probeService("database").finally(() => {
      autoProbing.value = false;
    });
  });

  function handleUpdateService(payload: ServiceUpdatePayload) {
    infraError.value = null;
    const prev = services.value;
    if (payload.key === "database") {
      services.value = {
        ...prev,
        database: {
          ...prev.database,
          ...payload.patch,
          probe: "untested",
          latencyMs: null,
          existingSite: null,
          revision: prev.database.revision + 1,
        },
      };
      return;
    }
    if (payload.key === "cache") {
      services.value = {
        ...prev,
        cache: {
          ...prev.cache,
          ...payload.patch,
          probe: "untested",
          latencyMs: null,
          revision: prev.cache.revision + 1,
        },
      };
      return;
    }
    services.value = {
      ...prev,
      search: {
        ...prev.search,
        ...payload.patch,
        probe: "untested",
        latencyMs: null,
        revision: prev.search.revision + 1,
      },
    };
  }

  function handleToggleExpand(key: ServiceKey) {
    expandedServices.value = {
      ...expandedServices.value,
      [key]: !expandedServices.value[key],
    };
  }

  async function runInfraGateAndAdvance(snapshot?: ServicesFormState) {
    if (infraBusy.value || autoProbing.value) return;
    infraBusy.value = true;
    infraError.value = null;
    let firstFocusId: string | null = null;
    try {
      const initialState = options.initialState();
      const targetServices = snapshot ?? services.value;
      const keysToCheck = SERVICE_KEYS.filter((key) =>
        serviceNeedsProbe(initialState, targetServices, key),
      );
      const expectedRevs: Record<ServiceKey, number> = {
        database: targetServices.database.revision,
        cache: targetServices.cache.revision,
        search: targetServices.search.revision,
      };
      let dbStatus: SetupProbeStatus | "untested" | "testing" = targetServices.database.probe;
      let dbExistingSite: ExistingSiteInfo | null = targetServices.database.existingSite;

      let allOk = true;
      for (const key of keysToCheck) {
        const current = (snapshot ?? services.value)[key];
        if (isPassingProbeStatus(key, current.probe)) {
          expectedRevs[key] = current.revision;
          if (key === "database") {
            const dbState = (snapshot ?? services.value).database;
            dbStatus = dbState.probe;
            dbExistingSite = dbState.existingSite;
          }
          continue;
        }
        const res = await probeService(key, snapshot ?? services.value);
        expectedRevs[key] = res.revision;
        if (key === "database" && res.status) {
          dbStatus = res.status;
          dbExistingSite = res.existingSite ?? null;
        }
        if (!res.ok) {
          allOk = false;
          if (!firstFocusId && res.focusId) firstFocusId = res.focusId;
        }
      }

      if (!allOk) {
        infraError.value = infraError.value ?? t(options.locale.value, "setupInfraFixError");
      } else if (SERVICE_KEYS.every((key) => services.value[key].revision === expectedRevs[key])) {
        const isReuse = dbStatus === "existing_penria_admin" && dbExistingSite !== null;
        options.step.value = isReuse ? 4 : 3;
      }
    } finally {
      infraBusy.value = false;
    }
    if (firstFocusId) {
      await nextTick();
      document.getElementById(firstFocusId)?.focus();
    }
  }

  async function handleUseDefaults() {
    if (infraBusy.value) return;
    const initialState = options.initialState();
    const prev = services.value;
    const next: ServicesFormState = {
      database: initialState.lockedByEnv.database
        ? prev.database
        : {
            ...prev.database,
            driver: "builtIn",
            probe: "untested",
            latencyMs: null,
            existingSite: null,
            revision: prev.database.revision + 1,
          },
      cache: initialState.lockedByEnv.cache
        ? prev.cache
        : {
            ...prev.cache,
            driver: "builtIn",
            probe: "untested",
            latencyMs: null,
            revision: prev.cache.revision + 1,
          },
      search: initialState.lockedByEnv.search
        ? prev.search
        : {
            ...prev.search,
            driver: "builtIn",
            probe: "untested",
            latencyMs: null,
            revision: prev.search.revision + 1,
          },
    };
    services.value = next;
    expandedServices.value = { database: false, cache: false, search: false };
    await runInfraGateAndAdvance(next);
  }

  function resetProbes() {
    services.value = invalidateAllProbes(services.value);
    infraError.value = null;
    autoProbedDb = false;
  }

  function wipeServiceSecrets() {
    services.value = {
      ...services.value,
      database: { ...services.value.database, url: "", password: "" },
      cache: { ...services.value.cache, url: "" },
      search: { ...services.value.search, apiKey: "" },
    };
  }

  return {
    services,
    expandedServices,
    infraBusy,
    autoProbing,
    infraError,
    probeService,
    handleUpdateService,
    handleToggleExpand,
    runInfraGateAndAdvance,
    handleUseDefaults,
    resetProbes,
    wipeServiceSecrets,
  };
}
