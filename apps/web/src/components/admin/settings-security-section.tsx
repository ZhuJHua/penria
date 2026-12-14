import type { ApiKeyScope } from "@penria/schema";
import { Copy, KeyRound, Plus, RefreshCw, ShieldCheck, Trash2 } from "lucide-react";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import {
  Button,
  Checkline,
  ConfirmDialog,
  Dialog,
  FeedbackNote,
  Field,
  getFieldDescribedBy,
  Icon,
  SemanticStamp,
  useSite,
} from "@/components/ui";
import { t, tf } from "@/i18n";
import { authClient } from "@/lib/auth-client";
import {
  AdminApiError,
  type AdminApiKeyItem,
  type AdminPasskeyItem,
  type AdminSecurityOverview,
  type AdminSessionItem,
  adminApi,
  type CreatedApiKeyItem,
} from "./api";

import {
  copyToClipboard,
  formatLocalDateTime,
  isPasskeyCancelledError,
  summarizeUserAgent,
} from "./format";
import { QrCodeSvg } from "./qr-code";

const ALL_API_KEY_SCOPES = ["posts:read", "posts:write", "posts:force", "media:write"] as const;

function extractTotpSecret(uri: string): string {
  try {
    return new URL(uri).searchParams.get("secret") ?? "";
  } catch {
    return "";
  }
}

function formatPermissions(permissions: Record<string, string[]> | null): string {
  if (!permissions) return "—";
  const parts: string[] = [];
  for (const [resource, actions] of Object.entries(permissions)) {
    for (const action of actions) {
      parts.push(`${resource}:${action}`);
    }
  }
  return parts.length > 0 ? parts.join(", ") : "—";
}

type SessionsState =
  | { status: "loading"; sessions: AdminSessionItem[] }
  | { status: "ready"; sessions: AdminSessionItem[] }
  | { status: "fresh_required"; sessions: AdminSessionItem[] }
  | { status: "error"; sessions: AdminSessionItem[]; message: string };

type OverviewState =
  | { status: "loading"; data: AdminSecurityOverview | null }
  | { status: "ready"; data: AdminSecurityOverview }
  | { status: "error"; data: AdminSecurityOverview | null; message: string };

interface ApiKeysState {
  status: "loading" | "ready" | "error";
  stale: boolean;
  keys: AdminApiKeyItem[];
  message: string;
}

interface SettingsSecuritySectionProps {
  onUnauthorized?: () => void;
}

export function SettingsSecuritySection({ onUnauthorized }: SettingsSecuritySectionProps) {
  const { data: session } = authClient.useSession();
  const { locale, toast } = useSite();

  const [sessionsState, setSessionsState] = useState<SessionsState>({
    status: "loading",
    sessions: [],
  });
  const [overviewState, setOverviewState] = useState<OverviewState>({
    status: "loading",
    data: null,
  });
  const [apiKeysState, setApiKeysState] = useState<ApiKeysState>({
    status: "loading",
    stale: false,
    keys: [],
    message: "",
  });
  const apiKeyReqSeqRef = useRef(0);

  const [passwordOpen, setPasswordOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [revokeOthersOnPassword, setRevokeOthersOnPassword] = useState(true);
  const [passwordBusy, setPasswordBusy] = useState(false);
  const [passwordError, setPasswordError] = useState("");

  const [confirmRevokeSessions, setConfirmRevokeSessions] = useState(false);
  const [revokingSessions, setRevokingSessions] = useState(false);

  const [totpSetupOpen, setTotpSetupOpen] = useState(false);
  const [totpStep, setTotpStep] = useState<"password" | "verify" | "backup">("password");
  const [totpPassword, setTotpPassword] = useState("");
  const [totpUri, setTotpUri] = useState("");
  const [totpCode, setTotpCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[]>([]);
  const [recoveryAck, setRecoveryAck] = useState(false);
  const [totpBusy, setTotpBusy] = useState(false);
  const [totpError, setTotpError] = useState("");

  const totpPwRef = useRef<HTMLInputElement>(null);
  const totpCodeRef = useRef<HTMLInputElement>(null);

  const [resetBackupOpen, setResetBackupOpen] = useState(false);
  const [resetBackupStep, setResetBackupStep] = useState<"password" | "codes">("password");
  const [resetBackupPassword, setResetBackupPassword] = useState("");
  const [resetBackupAck, setResetBackupAck] = useState(false);
  const [resetBackupBusy, setResetBackupBusy] = useState(false);
  const [resetBackupError, setResetBackupError] = useState("");

  const [disableTotpOpen, setDisableTotpOpen] = useState(false);
  const [disableTotpPassword, setDisableTotpPassword] = useState("");
  const [disableTotpBusy, setDisableTotpBusy] = useState(false);
  const [disableTotpError, setDisableTotpError] = useState("");

  const [addPasskeyOpen, setAddPasskeyOpen] = useState(false);
  const [passkeyName, setPasskeyName] = useState("");
  const [passkeyBusy, setPasskeyBusy] = useState(false);
  const [passkeyNotice, setPasskeyNotice] = useState<{
    tone: "info" | "error";
    message: string;
  } | null>(null);
  const [removePasskeyTarget, setRemovePasskeyTarget] = useState<AdminPasskeyItem | null>(null);
  const [removingPasskey, setRemovingPasskey] = useState(false);
  const passkeyNameRef = useRef<HTMLInputElement>(null);

  const [createKeyOpen, setCreateKeyOpen] = useState(false);
  const [keyName, setKeyName] = useState("");
  const [keyScopes, setKeyScopes] = useState<ApiKeyScope[]>(["posts:read", "posts:write"]);
  const [keyExpiresDays, setKeyExpiresDays] = useState("");
  const [createKeyBusy, setCreateKeyBusy] = useState(false);
  const [createKeyError, setCreateKeyError] = useState("");
  const [createdKey, setCreatedKey] = useState<CreatedApiKeyItem | null>(null);
  const [revokeKeyTarget, setRevokeKeyTarget] = useState<AdminApiKeyItem | null>(null);
  const [revokingKey, setRevokingKey] = useState(false);

  useEffect(() => {
    if (!totpSetupOpen || totpBusy) return;
    if (totpStep === "password") {
      requestAnimationFrame(() => totpPwRef.current?.focus());
    } else if (totpStep === "verify") {
      requestAnimationFrame(() => totpCodeRef.current?.focus());
    }
  }, [totpSetupOpen, totpStep, totpBusy]);

  const loadSessions = useCallback(async () => {
    setSessionsState((prev) => ({ status: "loading", sessions: prev.sessions }));
    try {
      const res = await adminApi.listSessions();
      setSessionsState({ status: "ready", sessions: res.sessions });
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        onUnauthorized?.();
        return;
      }
      if (err instanceof AdminApiError && err.code === "fresh_session_required") {
        setSessionsState({ status: "fresh_required", sessions: [] });
        return;
      }
      setSessionsState({
        status: "error",
        sessions: [],
        message: err instanceof AdminApiError ? err.message : t(locale, "errorGeneric"),
      });
    }
  }, [locale, onUnauthorized]);

  const loadOverview = useCallback(async () => {
    setOverviewState((prev) => ({ status: "loading", data: prev.data }));
    try {
      const data = await adminApi.getSecurityOverview();
      setOverviewState({ status: "ready", data });
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        onUnauthorized?.();
        return;
      }
      setOverviewState((prev) => ({
        status: "error",
        data: prev.data,
        message: err instanceof AdminApiError ? err.message : t(locale, "errorGeneric"),
      }));
    }
  }, [locale, onUnauthorized]);

  const loadApiKeys = useCallback(async () => {
    const seq = ++apiKeyReqSeqRef.current;
    setApiKeysState((prev) => ({
      ...prev,
      status: prev.keys.length > 0 ? prev.status : "loading",
      message: "",
    }));
    try {
      const res = await adminApi.listApiKeys();
      if (seq !== apiKeyReqSeqRef.current) return;
      setApiKeysState({ status: "ready", stale: false, keys: res.apiKeys, message: "" });
    } catch (err) {
      if (seq !== apiKeyReqSeqRef.current) return;
      if (err instanceof AdminApiError && err.status === 401) {
        onUnauthorized?.();
        return;
      }
      const message = err instanceof AdminApiError ? err.message : t(locale, "errorGeneric");
      setApiKeysState((prev) => ({
        status: prev.keys.length > 0 ? "ready" : "error",
        stale: prev.keys.length > 0,
        keys: prev.keys,
        message,
      }));
    }
  }, [locale, onUnauthorized]);

  useEffect(() => {
    void Promise.allSettled([loadSessions(), loadOverview(), loadApiKeys()]);
  }, [loadSessions, loadOverview, loadApiKeys]);

  const openPasswordDialog = () => {
    setCurrentPassword("");
    setNewPassword("");
    setConfirmNewPassword("");
    setRevokeOthersOnPassword(true);
    setPasswordError("");
    setPasswordOpen(true);
  };

  const handleChangePassword = async (event: FormEvent) => {
    event.preventDefault();
    setPasswordError("");
    if (newPassword.length < 8 || newPassword.length > 128) {
      setPasswordError(t(locale, "setupErrorPasswordLength"));
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError(t(locale, "setupErrorPasswordMismatch"));
      return;
    }
    setPasswordBusy(true);
    try {
      await adminApi.changePassword({
        currentPassword,
        newPassword,
        revokeOtherSessions: revokeOthersOnPassword,
      });
      setPasswordOpen(false);
      setCurrentPassword("");
      setNewPassword("");
      setConfirmNewPassword("");
      toast(t(locale, "securityPasswordUpdated"), "success");
      if (revokeOthersOnPassword) void loadSessions();
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        setPasswordOpen(false);
        onUnauthorized?.();
        return;
      }
      setPasswordError(err instanceof AdminApiError ? err.message : t(locale, "errorGeneric"));
    } finally {
      setPasswordBusy(false);
    }
  };

  const otherSessionCount = sessionsState.sessions.filter((s) => !s.current).length;

  const handleRevokeOtherSessions = async () => {
    setRevokingSessions(true);
    try {
      await adminApi.revokeOtherSessions();
      setConfirmRevokeSessions(false);
      toast(t(locale, "saved"), "success");
      await loadSessions();
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        setConfirmRevokeSessions(false);
        onUnauthorized?.();
        return;
      }
      toast(err instanceof AdminApiError ? err.message : t(locale, "errorGeneric"), "error");
    } finally {
      setRevokingSessions(false);
    }
  };

  const openTotpSetup = () => {
    setTotpStep("password");
    setTotpPassword("");
    setTotpUri("");
    setTotpCode("");
    setRecoveryCodes([]);
    setRecoveryAck(false);
    setTotpError("");
    setTotpSetupOpen(true);
  };

  const handleTotpEnableStart = async (event: FormEvent) => {
    event.preventDefault();
    setTotpError("");
    if (!totpPassword) {
      setTotpError(t(locale, "authInvalidCredentials"));
      return;
    }
    setTotpBusy(true);
    try {
      const result = await authClient.twoFactor.enable({ password: totpPassword });
      const data = result.data;
      if (result.error || !data || !("totpURI" in data) || !data.totpURI) {
        setTotpError(result.error?.message || t(locale, "authInvalidCredentials"));
        return;
      }
      setTotpUri(data.totpURI);
      setRecoveryCodes(data.backupCodes ?? []);
      setRecoveryAck(false);
      setTotpPassword("");
      setTotpStep("verify");
    } catch (err) {
      setTotpError(err instanceof Error ? err.message : t(locale, "errorGeneric"));
    } finally {
      setTotpBusy(false);
    }
  };

  const handleTotpVerify = async (event: FormEvent) => {
    event.preventDefault();
    setTotpError("");
    const cleaned = totpCode.replace(/\s+/g, "");
    if (!/^\d{6}$/.test(cleaned)) {
      setTotpError(t(locale, "authInvalidTotp"));
      totpCodeRef.current?.focus();
      return;
    }
    setTotpBusy(true);
    try {
      const result = await authClient.twoFactor.verifyTotp({ code: cleaned });
      if (result.error) {
        setTotpError(result.error.message || t(locale, "authInvalidTotp"));
        return;
      }
      await loadOverview();
      if (recoveryCodes.length > 0) {
        setRecoveryAck(false);
        setTotpStep("backup");
      } else {
        setTotpSetupOpen(false);
      }
      toast(t(locale, "saved"), "success");
    } catch (err) {
      setTotpError(err instanceof Error ? err.message : t(locale, "authInvalidTotp"));
    } finally {
      setTotpBusy(false);
    }
  };

  const openResetBackup = () => {
    setResetBackupStep("password");
    setResetBackupPassword("");
    setRecoveryCodes([]);
    setResetBackupAck(false);
    setResetBackupError("");
    setResetBackupOpen(true);
  };

  const handleResetBackupCodes = async (event: FormEvent) => {
    event.preventDefault();
    setResetBackupError("");
    setResetBackupBusy(true);
    try {
      const result = await authClient.twoFactor.generateBackupCodes({
        password: resetBackupPassword,
      });
      if (result.error || !result.data?.backupCodes) {
        setResetBackupError(result.error?.message || t(locale, "authInvalidCredentials"));
        return;
      }
      setRecoveryCodes(result.data.backupCodes);
      setResetBackupPassword("");
      setResetBackupAck(false);
      setResetBackupStep("codes");
      await loadOverview();
    } catch (err) {
      setResetBackupError(err instanceof Error ? err.message : t(locale, "errorGeneric"));
    } finally {
      setResetBackupBusy(false);
    }
  };

  const openDisableTotp = () => {
    setDisableTotpPassword("");
    setDisableTotpError("");
    setDisableTotpOpen(true);
  };

  const handleDisableTotp = async (event: FormEvent) => {
    event.preventDefault();
    setDisableTotpError("");
    setDisableTotpBusy(true);
    try {
      const result = await authClient.twoFactor.disable({ password: disableTotpPassword });
      if (result.error) {
        setDisableTotpError(result.error.message || t(locale, "authInvalidCredentials"));
        return;
      }
      setDisableTotpOpen(false);
      setDisableTotpPassword("");
      await loadOverview();
      toast(t(locale, "saved"), "success");
    } catch (err) {
      setDisableTotpError(err instanceof Error ? err.message : t(locale, "errorGeneric"));
    } finally {
      setDisableTotpBusy(false);
    }
  };

  const openAddPasskey = () => {
    setPasskeyName(t(locale, "securityPasskeyDefaultName"));
    setPasskeyNotice(null);
    setAddPasskeyOpen(true);
  };

  const handleAddPasskey = async (event: FormEvent) => {
    event.preventDefault();
    setPasskeyNotice(null);
    setPasskeyBusy(true);
    try {
      const result = await authClient.passkey.addPasskey({
        name: passkeyName.trim() || t(locale, "securityPasskeyDefaultName"),
      });
      if (result?.error) {
        if (isPasskeyCancelledError(result.error)) {
          setPasskeyNotice({ tone: "info", message: t(locale, "securityPasskeyCancelled") });
          requestAnimationFrame(() => passkeyNameRef.current?.focus());
        } else {
          setPasskeyNotice({
            tone: "error",
            message: result.error.message || t(locale, "authPasskeyFailed"),
          });
        }
        return;
      }
      setAddPasskeyOpen(false);
      await loadOverview();
      toast(t(locale, "securityPasskeyAdded"), "success");
    } catch (err) {
      if (isPasskeyCancelledError(err)) {
        setPasskeyNotice({ tone: "info", message: t(locale, "securityPasskeyCancelled") });
        requestAnimationFrame(() => passkeyNameRef.current?.focus());
      } else {
        setPasskeyNotice({
          tone: "error",
          message: err instanceof Error ? err.message : t(locale, "authPasskeyFailed"),
        });
      }
    } finally {
      setPasskeyBusy(false);
    }
  };

  const handleRemovePasskey = async () => {
    if (!removePasskeyTarget) return;
    setRemovingPasskey(true);
    try {
      const result = await authClient.passkey.deletePasskey({ id: removePasskeyTarget.id });
      if (result?.error) {
        toast(result.error.message || t(locale, "errorGeneric"), "error");
        return;
      }
      setRemovePasskeyTarget(null);
      await loadOverview();
      toast(t(locale, "securityPasskeyRemoved"), "success");
    } catch (err) {
      toast(err instanceof Error ? err.message : t(locale, "errorGeneric"), "error");
    } finally {
      setRemovingPasskey(false);
    }
  };

  const openCreateKey = () => {
    setKeyName("");
    setKeyScopes(["posts:read", "posts:write"]);
    setKeyExpiresDays("");
    setCreateKeyError("");
    setCreateKeyOpen(true);
  };

  const toggleScope = (scope: ApiKeyScope) => {
    setKeyScopes((prev) =>
      prev.includes(scope) ? prev.filter((item) => item !== scope) : [...prev, scope],
    );
  };

  const handleCreateApiKey = async (event: FormEvent) => {
    event.preventDefault();
    setCreateKeyError("");
    const trimmedName = keyName.trim();
    if (!trimmedName || trimmedName.length > 32) {
      setCreateKeyError(t(locale, "keyNameError"));
      return;
    }
    if (keyScopes.length === 0) {
      setCreateKeyError(t(locale, "keyScopesError"));
      return;
    }
    const parsedDays = keyExpiresDays.trim() ? Number(keyExpiresDays.trim()) : null;
    if (
      parsedDays !== null &&
      (!Number.isInteger(parsedDays) || parsedDays < 1 || parsedDays > 365)
    ) {
      setCreateKeyError(t(locale, "keyDaysError"));
      return;
    }

    setCreateKeyBusy(true);
    try {
      const res = await adminApi.createApiKey({
        name: trimmedName,
        scopes: keyScopes,
        expiresInDays: parsedDays,
      });
      setCreateKeyOpen(false);
      setCreatedKey(res.apiKey);
      void loadApiKeys();
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        setCreateKeyOpen(false);
        onUnauthorized?.();
        return;
      }
      setCreateKeyError(err instanceof AdminApiError ? err.message : t(locale, "errorGeneric"));
    } finally {
      setCreateKeyBusy(false);
    }
  };

  const handleRevokeApiKey = async () => {
    if (!revokeKeyTarget) return;
    setRevokingKey(true);
    try {
      await adminApi.deleteApiKey(revokeKeyTarget.id);
      setRevokeKeyTarget(null);
      toast(t(locale, "securityApiKeyRevoked"), "success");
      await loadApiKeys();
    } catch (err) {
      if (err instanceof AdminApiError && err.status === 401) {
        setRevokeKeyTarget(null);
        onUnauthorized?.();
        return;
      }
      toast(err instanceof AdminApiError ? err.message : t(locale, "errorGeneric"), "error");
    } finally {
      setRevokingKey(false);
    }
  };

  const handleCopyText = async (text: string) => {
    const ok = await copyToClipboard(text);
    toast(ok ? t(locale, "copied") : t(locale, "copyFailed"), ok ? "success" : "warning");
  };

  const overview = overviewState.data;
  const totpSecret = extractTotpSecret(totpUri);
  const totpDialogTitle =
    totpStep === "password"
      ? t(locale, "securityTotpStepPassword")
      : totpStep === "verify"
        ? t(locale, "securityTotpStepScan")
        : t(locale, "securityTotpStepRecovery");

  return (
    <section
      className="settings-section"
      id="account-security"
      tabIndex={-1}
      aria-labelledby="settings-security-heading"
    >
      <h2 className="section-title" id="settings-security-heading">
        {t(locale, "settingsGroupSecurity")}
      </h2>

      <div className="security-unit">
        <h3>{t(locale, "securityPasswordTitle")}</h3>
        <div className="settings-row">
          <span className="meta">{session?.user.email ?? "—"}</span>
          <Button onClick={openPasswordDialog}>{t(locale, "securityChangePassword")}</Button>
        </div>
      </div>

      <div className="security-unit">
        <h3>{t(locale, "securitySessionsTitle")}</h3>
        {sessionsState.status === "loading" && sessionsState.sessions.length === 0 ? (
          <p className="meta">{t(locale, "loading")}</p>
        ) : sessionsState.status === "fresh_required" ? (
          <FeedbackNote tone="info">{t(locale, "securityFreshSessionRequired")}</FeedbackNote>
        ) : sessionsState.status === "error" ? (
          <div className="form-stack">
            <FeedbackNote tone="error">{sessionsState.message}</FeedbackNote>
            <div className="od-cluster">
              <Button onClick={() => void loadSessions()}>
                <Icon icon={RefreshCw} size={14} />
                <span>{t(locale, "retry")}</span>
              </Button>
            </div>
          </div>
        ) : (
          <>
            {sessionsState.sessions.map((session) => (
              <div className="settings-row" key={session.id}>
                <div>
                  <div>{summarizeUserAgent(session.userAgent, locale)}</div>
                  <div className="meta">{formatLocalDateTime(session.createdAt, locale)}</div>
                </div>
                {session.current ? (
                  <SemanticStamp tone="success">{t(locale, "securityCurrentDevice")}</SemanticStamp>
                ) : (
                  <span className="meta">{t(locale, "securityOtherDevice")}</span>
                )}
              </div>
            ))}
            <div className="settings-row">
              <span className="meta">
                {otherSessionCount === 0 ? t(locale, "securityNoOtherSessions") : ""}
              </span>
              {otherSessionCount > 0 ? (
                <Button tone="error" onClick={() => setConfirmRevokeSessions(true)}>
                  {t(locale, "securitySignOutOthers")}
                </Button>
              ) : null}
            </div>
          </>
        )}
      </div>

      <div className="security-unit">
        <h3>{t(locale, "securityTotpTitle")}</h3>
        {overviewState.status === "loading" && !overview ? (
          <p className="meta">{t(locale, "loading")}</p>
        ) : overviewState.status === "error" && !overview ? (
          <div className="form-stack">
            <FeedbackNote tone="error">{overviewState.message}</FeedbackNote>
            <div className="od-cluster">
              <Button onClick={() => void loadOverview()}>
                <Icon icon={RefreshCw} size={14} />
                <span>{t(locale, "retry")}</span>
              </Button>
            </div>
          </div>
        ) : overview?.twoFactorEnabled ? (
          <div className="settings-row">
            <SemanticStamp tone="success">
              {overview.backupCodeCount > 0
                ? tf(locale, "securityTotpEnabled", { count: overview.backupCodeCount })
                : t(locale, "securityTotpEnabledSimple")}
            </SemanticStamp>
            <div className="od-cluster">
              <Button onClick={openResetBackup}>{t(locale, "securityTotpResetRecovery")}</Button>
              <Button tone="error" onClick={openDisableTotp}>
                {t(locale, "securityTotpDisable")}
              </Button>
            </div>
          </div>
        ) : (
          <div className="settings-row">
            <SemanticStamp tone="info">{t(locale, "securityTotpDisabled")}</SemanticStamp>
            <Button variant="primary" onClick={openTotpSetup}>
              <Icon icon={ShieldCheck} size={14} />
              <span>{t(locale, "securityTotpSetup")}</span>
            </Button>
          </div>
        )}
      </div>

      <div className="security-unit">
        <h3>{t(locale, "securityPasskeysTitle")}</h3>
        {overviewState.status === "loading" && !overview ? (
          <p className="meta">{t(locale, "loading")}</p>
        ) : overviewState.status === "error" && !overview ? (
          <div className="form-stack">
            <FeedbackNote tone="error">{t(locale, "securityPasskeyLoadFailed")}</FeedbackNote>
            <div className="od-cluster">
              <Button onClick={() => void loadOverview()}>
                <Icon icon={RefreshCw} size={14} />
                <span>{t(locale, "retry")}</span>
              </Button>
            </div>
          </div>
        ) : (
          <>
            {overview && overview.passkeys.length > 0 ? (
              overview.passkeys.map((pk) => (
                <div className="settings-row" key={pk.id}>
                  <div>
                    <div>{pk.name || t(locale, "securityPasskeyDefaultName")}</div>
                    <div className="meta">
                      {pk.deviceType}
                      {pk.backedUp ? " · synced" : ""}
                      {pk.createdAt ? ` · ${formatLocalDateTime(pk.createdAt, locale)}` : ""}
                    </div>
                  </div>
                  <Button tone="error" onClick={() => setRemovePasskeyTarget(pk)}>
                    <Icon icon={Trash2} size={14} />
                    <span>{t(locale, "remove")}</span>
                  </Button>
                </div>
              ))
            ) : (
              <p className="meta">{t(locale, "securityPasskeysEmpty")}</p>
            )}
            <div className="settings-row">
              <span />
              <Button onClick={openAddPasskey}>
                <Icon icon={KeyRound} size={14} />
                <span>{t(locale, "securityAddPasskey")}</span>
              </Button>
            </div>
          </>
        )}
      </div>

      <div className="security-unit">
        <h3>{t(locale, "securityApiKeysTitle")}</h3>
        <p className="meta">{t(locale, "securityApiKeysDesc")}</p>

        {apiKeysState.stale ? (
          <div className="settings-row">
            <FeedbackNote tone="warning">{apiKeysState.message}</FeedbackNote>
            <Button onClick={() => void loadApiKeys()}>
              <Icon icon={RefreshCw} size={14} />
              <span>{t(locale, "retry")}</span>
            </Button>
          </div>
        ) : null}

        {apiKeysState.status === "loading" ? (
          <p className="meta">{t(locale, "loading")}</p>
        ) : apiKeysState.status === "error" ? (
          <div className="form-stack">
            <FeedbackNote tone="error">{apiKeysState.message}</FeedbackNote>
            <div className="od-cluster">
              <Button onClick={() => void loadApiKeys()}>
                <Icon icon={RefreshCw} size={14} />
                <span>{t(locale, "retry")}</span>
              </Button>
            </div>
          </div>
        ) : (
          <>
            {apiKeysState.keys.length > 0 ? (
              apiKeysState.keys.map((item) => (
                <div className="settings-row" key={item.id}>
                  <div>
                    <div>
                      <strong>{item.name}</strong>{" "}
                      <span className="meta">
                        <code>
                          {item.prefix}
                          {item.start}…
                        </code>
                      </span>
                    </div>
                    <div className="meta">
                      {formatPermissions(item.permissions)}
                      {" · "}
                      {formatLocalDateTime(item.createdAt, locale)}
                      {item.expiresAt
                        ? ` · exp ${formatLocalDateTime(item.expiresAt, locale)}`
                        : ""}
                    </div>
                  </div>
                  <Button tone="error" onClick={() => setRevokeKeyTarget(item)}>
                    {t(locale, "securityApiKeyRevoke")}
                  </Button>
                </div>
              ))
            ) : (
              <p className="meta">{t(locale, "securityApiKeysEmpty")}</p>
            )}
            <div className="settings-row">
              <span />
              <Button onClick={openCreateKey}>
                <Icon icon={Plus} size={14} />
                <span>{t(locale, "securityCreateApiKey")}</span>
              </Button>
            </div>
          </>
        )}
      </div>

      <Dialog
        open={passwordOpen}
        onClose={() => !passwordBusy && setPasswordOpen(false)}
        dismissible={!passwordBusy}
        title={t(locale, "securityChangePassword")}
        id="dialog-change-password"
      >
        <form className="form-stack" onSubmit={handleChangePassword} noValidate>
          {passwordError ? <FeedbackNote tone="error">{passwordError}</FeedbackNote> : null}
          <Field label={t(locale, "securityCurrentPassword")} htmlFor="pw-current" required>
            <input
              id="pw-current"
              type="password"
              autoComplete="current-password"
              value={currentPassword}
              disabled={passwordBusy}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </Field>
          <Field
            label={t(locale, "securityNewPassword")}
            htmlFor="pw-new"
            hint={t(locale, "setupPasswordHint")}
            required
          >
            <input
              id="pw-new"
              type="password"
              autoComplete="new-password"
              value={newPassword}
              disabled={passwordBusy}
              aria-describedby={getFieldDescribedBy("pw-new", { hint: true })}
              onChange={(e) => setNewPassword(e.target.value)}
            />
          </Field>
          <Field label={t(locale, "securityConfirmNewPassword")} htmlFor="pw-confirm" required>
            <input
              id="pw-confirm"
              type="password"
              autoComplete="new-password"
              value={confirmNewPassword}
              disabled={passwordBusy}
              onChange={(e) => setConfirmNewPassword(e.target.value)}
            />
          </Field>
          <Checkline
            label={t(locale, "securityRevokeOthers")}
            checked={revokeOthersOnPassword}
            disabled={passwordBusy}
            onChange={(e) => setRevokeOthersOnPassword(e.target.checked)}
          />
          <div className="od-cluster">
            <Button type="submit" variant="primary" disabled={passwordBusy}>
              {passwordBusy ? t(locale, "saving") : t(locale, "securitySavePassword")}
            </Button>
            <Button type="button" disabled={passwordBusy} onClick={() => setPasswordOpen(false)}>
              {t(locale, "cancel")}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={confirmRevokeSessions}
        onClose={() => setConfirmRevokeSessions(false)}
        onConfirm={() => void handleRevokeOtherSessions()}
        title={t(locale, "securitySignOutOthers")}
        message={t(locale, "securitySignOutOthersConfirm")}
        confirmLabel={t(locale, "securitySignOutOthers")}
        destructive
        busy={revokingSessions}
      />

      <Dialog
        open={totpSetupOpen}
        onClose={() => {
          if (totpBusy) return;
          if (totpStep === "backup" && !recoveryAck) return;
          setTotpSetupOpen(false);
        }}
        dismissible={!totpBusy && (totpStep !== "backup" || recoveryAck)}
        title={totpDialogTitle}
        id="dialog-totp-setup"
      >
        {totpStep === "password" ? (
          <form className="form-stack" onSubmit={handleTotpEnableStart} noValidate>
            <p className="meta">{t(locale, "securityTotpConfirmPasswordHint")}</p>
            <Field
              label={t(locale, "authPassword")}
              htmlFor="totp-enable-pw"
              required
              error={totpError || undefined}
            >
              <input
                ref={totpPwRef}
                id="totp-enable-pw"
                type="password"
                autoComplete="current-password"
                value={totpPassword}
                disabled={totpBusy}
                aria-invalid={totpError ? "true" : undefined}
                aria-describedby={getFieldDescribedBy("totp-enable-pw", {
                  error: Boolean(totpError),
                })}
                onChange={(e) => {
                  setTotpPassword(e.target.value);
                  if (totpError) setTotpError("");
                }}
              />
            </Field>
            <div className="od-cluster">
              <Button type="submit" variant="primary" disabled={totpBusy}>
                {totpBusy ? t(locale, "authVerifying") : t(locale, "confirm")}
              </Button>
              <Button type="button" disabled={totpBusy} onClick={() => setTotpSetupOpen(false)}>
                {t(locale, "cancel")}
              </Button>
            </div>
          </form>
        ) : totpStep === "verify" ? (
          <form className="form-stack" onSubmit={handleTotpVerify} noValidate>
            <p className="meta">{t(locale, "securityTotpQrHint")}</p>
            <QrCodeSvg value={totpUri} label={t(locale, "securityTotpTitle")} />
            {totpSecret ? (
              <details>
                <summary className="quiet meta">{t(locale, "securityTotpManualKeyToggle")}</summary>
                <div className="od-cluster" style={{ marginBlockStart: 8 }}>
                  <code className="recovery-code">{totpSecret}</code>
                  <Button type="button" onClick={() => void handleCopyText(totpSecret)}>
                    <Icon icon={Copy} size={14} />
                    <span>{t(locale, "copy")}</span>
                  </Button>
                </div>
              </details>
            ) : null}
            <Field
              label={t(locale, "authTotpCode")}
              htmlFor="totp-verify-code"
              required
              error={totpError || undefined}
            >
              <input
                ref={totpCodeRef}
                id="totp-verify-code"
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                value={totpCode}
                disabled={totpBusy}
                aria-invalid={totpError ? "true" : undefined}
                aria-describedby={getFieldDescribedBy("totp-verify-code", {
                  error: Boolean(totpError),
                })}
                onChange={(e) => {
                  setTotpCode(e.target.value);
                  if (totpError) setTotpError("");
                }}
              />
            </Field>
            <div className="od-cluster">
              <Button type="submit" variant="primary" disabled={totpBusy}>
                {totpBusy ? t(locale, "authVerifying") : t(locale, "securityTotpConfirmBtn")}
              </Button>
              <Button type="button" disabled={totpBusy} onClick={() => setTotpSetupOpen(false)}>
                {t(locale, "cancel")}
              </Button>
            </div>
          </form>
        ) : (
          <div className="form-stack">
            <FeedbackNote tone="warning">{t(locale, "securityRecoveryDesc")}</FeedbackNote>
            <div className="surface-inset form-grid">
              {recoveryCodes.map((code) => (
                <code className="recovery-code" key={code}>
                  {code}
                </code>
              ))}
            </div>
            <Checkline
              label={t(locale, "securityRecoveryAckLabel")}
              checked={recoveryAck}
              onChange={(e) => setRecoveryAck(e.target.checked)}
            />
            <div className="od-cluster">
              <Button onClick={() => void handleCopyText(recoveryCodes.join("\n"))}>
                <Icon icon={Copy} size={14} />
                <span>{t(locale, "securityCopyAllRecovery")}</span>
              </Button>
              <Button
                variant="primary"
                disabled={!recoveryAck}
                onClick={() => setTotpSetupOpen(false)}
              >
                {t(locale, "done")}
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog
        open={resetBackupOpen}
        onClose={() => {
          if (resetBackupBusy) return;
          if (resetBackupStep === "codes" && !resetBackupAck) return;
          setResetBackupOpen(false);
        }}
        dismissible={!resetBackupBusy && (resetBackupStep !== "codes" || resetBackupAck)}
        title={
          resetBackupStep === "codes"
            ? t(locale, "securityRecoveryTitle")
            : t(locale, "securityTotpResetRecovery")
        }
        id="dialog-totp-reset-backup"
      >
        {resetBackupStep === "password" ? (
          <form className="form-stack" onSubmit={handleResetBackupCodes} noValidate>
            <p className="meta">{t(locale, "securityTotpResetRecoveryConfirm")}</p>
            <Field
              label={t(locale, "authPassword")}
              htmlFor="totp-reset-pw"
              required
              error={resetBackupError || undefined}
            >
              <input
                id="totp-reset-pw"
                type="password"
                autoComplete="current-password"
                value={resetBackupPassword}
                disabled={resetBackupBusy}
                aria-invalid={resetBackupError ? "true" : undefined}
                aria-describedby={getFieldDescribedBy("totp-reset-pw", {
                  error: Boolean(resetBackupError),
                })}
                onChange={(e) => {
                  setResetBackupPassword(e.target.value);
                  if (resetBackupError) setResetBackupError("");
                }}
              />
            </Field>
            <div className="od-cluster">
              <Button type="submit" variant="primary" disabled={resetBackupBusy}>
                {resetBackupBusy ? t(locale, "saving") : t(locale, "confirm")}
              </Button>
              <Button
                type="button"
                disabled={resetBackupBusy}
                onClick={() => setResetBackupOpen(false)}
              >
                {t(locale, "cancel")}
              </Button>
            </div>
          </form>
        ) : (
          <div className="form-stack">
            <FeedbackNote tone="warning">{t(locale, "securityRecoveryDesc")}</FeedbackNote>
            <div className="surface-inset form-grid">
              {recoveryCodes.map((code) => (
                <code className="recovery-code" key={code}>
                  {code}
                </code>
              ))}
            </div>
            <Checkline
              label={t(locale, "securityRecoveryAckLabel")}
              checked={resetBackupAck}
              onChange={(e) => setResetBackupAck(e.target.checked)}
            />
            <div className="od-cluster">
              <Button onClick={() => void handleCopyText(recoveryCodes.join("\n"))}>
                <Icon icon={Copy} size={14} />
                <span>{t(locale, "securityCopyAllRecovery")}</span>
              </Button>
              <Button
                variant="primary"
                disabled={!resetBackupAck}
                onClick={() => setResetBackupOpen(false)}
              >
                {t(locale, "done")}
              </Button>
            </div>
          </div>
        )}
      </Dialog>

      <Dialog
        open={disableTotpOpen}
        onClose={() => !disableTotpBusy && setDisableTotpOpen(false)}
        dismissible={!disableTotpBusy}
        title={t(locale, "securityTotpDisable")}
        id="dialog-totp-disable"
      >
        <form className="form-stack" onSubmit={handleDisableTotp} noValidate>
          <p className="meta">{t(locale, "securityTotpDisableConfirm")}</p>
          <Field
            label={t(locale, "authPassword")}
            htmlFor="totp-disable-pw"
            required
            error={disableTotpError || undefined}
          >
            <input
              id="totp-disable-pw"
              type="password"
              autoComplete="current-password"
              value={disableTotpPassword}
              disabled={disableTotpBusy}
              aria-invalid={disableTotpError ? "true" : undefined}
              aria-describedby={getFieldDescribedBy("totp-disable-pw", {
                error: Boolean(disableTotpError),
              })}
              onChange={(e) => {
                setDisableTotpPassword(e.target.value);
                if (disableTotpError) setDisableTotpError("");
              }}
            />
          </Field>
          <div className="od-cluster">
            <Button type="submit" tone="error" disabled={disableTotpBusy}>
              {disableTotpBusy ? t(locale, "saving") : t(locale, "securityTotpDisable")}
            </Button>
            <Button
              type="button"
              disabled={disableTotpBusy}
              onClick={() => setDisableTotpOpen(false)}
            >
              {t(locale, "cancel")}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={addPasskeyOpen}
        onClose={() => !passkeyBusy && setAddPasskeyOpen(false)}
        dismissible={!passkeyBusy}
        initialFocusRef={passkeyNameRef}
        title={t(locale, "securityAddPasskey")}
        id="dialog-add-passkey"
      >
        <form className="form-stack" onSubmit={handleAddPasskey} noValidate>
          {passkeyNotice ? (
            <FeedbackNote tone={passkeyNotice.tone}>{passkeyNotice.message}</FeedbackNote>
          ) : null}
          <Field label={t(locale, "securityPasskeyDeviceName")} htmlFor="passkey-name">
            <input
              ref={passkeyNameRef}
              id="passkey-name"
              type="text"
              maxLength={64}
              value={passkeyName}
              disabled={passkeyBusy}
              onChange={(e) => {
                setPasskeyName(e.target.value);
                if (passkeyNotice) setPasskeyNotice(null);
              }}
            />
          </Field>
          <div className="od-cluster">
            <Button type="submit" variant="primary" disabled={passkeyBusy}>
              {passkeyBusy
                ? t(locale, "authPasskeyPending")
                : t(locale, "securityPasskeyConfirmAdd")}
            </Button>
            <Button type="button" disabled={passkeyBusy} onClick={() => setAddPasskeyOpen(false)}>
              {t(locale, "cancel")}
            </Button>
          </div>
        </form>
      </Dialog>

      <ConfirmDialog
        open={removePasskeyTarget !== null}
        onClose={() => setRemovePasskeyTarget(null)}
        onConfirm={() => void handleRemovePasskey()}
        title={t(locale, "securityPasskeyRemoveTitle")}
        message={t(locale, "securityPasskeyRemoveConfirm")}
        confirmLabel={t(locale, "remove")}
        destructive
        busy={removingPasskey}
      />

      <Dialog
        open={createKeyOpen}
        onClose={() => !createKeyBusy && setCreateKeyOpen(false)}
        dismissible={!createKeyBusy}
        title={t(locale, "securityCreateApiKey")}
        id="dialog-create-api-key"
      >
        <form className="form-stack" onSubmit={handleCreateApiKey} noValidate>
          {createKeyError ? <FeedbackNote tone="error">{createKeyError}</FeedbackNote> : null}
          <Field label={t(locale, "securityApiKeyName")} htmlFor="apikey-name" required>
            <input
              id="apikey-name"
              type="text"
              maxLength={32}
              value={keyName}
              disabled={createKeyBusy}
              onChange={(e) => setKeyName(e.target.value)}
            />
          </Field>
          <fieldset className="tag-options">
            <legend className="field-label">{t(locale, "securityApiKeyScopes")}</legend>
            <div className="form-stack">
              {ALL_API_KEY_SCOPES.map((scope) => (
                <Checkline
                  key={scope}
                  label={`${t(locale, `scope_${scope}`)} (${scope})`}
                  checked={keyScopes.includes(scope)}
                  disabled={createKeyBusy}
                  onChange={() => toggleScope(scope)}
                />
              ))}
            </div>
          </fieldset>
          <Field label={t(locale, "securityApiKeyExpires")} htmlFor="apikey-expires">
            <input
              id="apikey-expires"
              type="number"
              min={1}
              max={365}
              step={1}
              value={keyExpiresDays}
              disabled={createKeyBusy}
              onChange={(e) => setKeyExpiresDays(e.target.value)}
            />
          </Field>
          <div className="od-cluster">
            <Button type="submit" variant="primary" disabled={createKeyBusy}>
              {createKeyBusy ? t(locale, "saving") : t(locale, "securityApiKeyGenerate")}
            </Button>
            <Button type="button" disabled={createKeyBusy} onClick={() => setCreateKeyOpen(false)}>
              {t(locale, "cancel")}
            </Button>
          </div>
        </form>
      </Dialog>

      <Dialog
        open={createdKey !== null}
        onClose={() => setCreatedKey(null)}
        title={t(locale, "securityApiKeyCreatedTitle")}
        id="dialog-created-api-key"
      >
        {createdKey ? (
          <div className="form-stack">
            <FeedbackNote tone="warning">{t(locale, "securityApiKeyCreatedNotice")}</FeedbackNote>
            <Field label={t(locale, "textToCopy")} htmlFor="created-apikey-value">
              <input
                id="created-apikey-value"
                type="text"
                readOnly
                value={createdKey.key}
                className="recovery-code"
                onFocus={(e) => e.currentTarget.select()}
              />
            </Field>
            <div className="od-cluster">
              <Button variant="primary" onClick={() => void handleCopyText(createdKey.key)}>
                <Icon icon={Copy} size={14} />
                <span>{t(locale, "securityApiKeyCopy")}</span>
              </Button>
              <Button onClick={() => setCreatedKey(null)}>{t(locale, "close")}</Button>
            </div>
          </div>
        ) : null}
      </Dialog>

      <ConfirmDialog
        open={revokeKeyTarget !== null}
        onClose={() => setRevokeKeyTarget(null)}
        onConfirm={() => void handleRevokeApiKey()}
        title={t(locale, "securityApiKeyRevoke")}
        message={tf(locale, "securityApiKeyRevokeConfirm", { name: revokeKeyTarget?.name ?? "" })}
        confirmLabel={t(locale, "securityApiKeyRevoke")}
        destructive
        busy={revokingKey}
      />
    </section>
  );
}
