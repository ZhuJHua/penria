import { ArrowLeft, KeyRound } from "lucide-react";
import { type FormEvent, useEffect, useRef, useState } from "react";
import { isSafeAdminRedirect } from "@/components/admin/api";
import { isNetworkError, isPasskeyCancelledError } from "@/components/admin/format";
import {
  Button,
  FeedbackNote,
  Field,
  FieldError,
  getFieldDescribedBy,
  Icon,
  useSite,
} from "@/components/ui";
import { t, tf } from "@/i18n";
import { authClient } from "@/lib/auth-client";
import type { PageData } from "@/lib/site";
import { AdminAppProvider } from "./admin-app-provider";

function AdminLoginPage() {
  const { locale, toast } = useSite();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [twoFactorStep, setTwoFactorStep] = useState(false);
  const [useRecovery, setUseRecovery] = useState(false);
  const [proofCode, setProofCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [passkeyBusy, setPasskeyBusy] = useState(false);

  // Scoped feedback by method so Passkey cancellation never flags email/password fields invalid.
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passkeyFeedback, setPasskeyFeedback] = useState<{
    tone: "info" | "error";
    message: string;
  } | null>(null);
  const [totpError, setTotpError] = useState<string | null>(null);

  const emailInputRef = useRef<HTMLInputElement>(null);
  const passwordInputRef = useRef<HTMLInputElement>(null);
  const proofInputRef = useRef<HTMLInputElement>(null);
  const pendingFocusRef = useRef<"password" | "proof" | null>(null);

  useEffect(() => {
    if (twoFactorStep && !busy) {
      requestAnimationFrame(() => proofInputRef.current?.focus());
    }
  }, [twoFactorStep, useRecovery, busy]);

  useEffect(() => {
    if (!twoFactorStep && pendingFocusRef.current === "password") {
      pendingFocusRef.current = null;
      requestAnimationFrame(() => passwordInputRef.current?.focus());
    }
  }, [twoFactorStep]);

  useEffect(() => {
    if (!busy && pendingFocusRef.current === "proof") {
      pendingFocusRef.current = null;
      requestAnimationFrame(() => proofInputRef.current?.focus());
    }
  }, [busy]);

  function completeSignIn() {
    const redirectTarget = new URLSearchParams(window.location.search).get("redirect");
    const target = isSafeAdminRedirect(redirectTarget) ?? "/admin";
    window.location.replace(target.includes("#") ? target : target + window.location.hash);
  }

  async function handlePasswordSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || passkeyBusy) return;
    const trimmedEmail = email.trim();
    if (!trimmedEmail || !password) {
      setPasswordError(t(locale, "authInvalidCredentials"));
      if (!trimmedEmail) emailInputRef.current?.focus();
      else passwordInputRef.current?.focus();
      return;
    }

    setBusy(true);
    setPasswordError(null);
    setPasskeyFeedback(null);
    try {
      const result = await authClient.signIn.email({
        email: trimmedEmail,
        password,
      });
      if (result.error) {
        if (result.error.status === 429) {
          setPasswordError(t(locale, "authRateLimited"));
        } else if (isNetworkError(result.error)) {
          setPasswordError(t(locale, "authNetworkError"));
        } else {
          setPasswordError(t(locale, "authInvalidCredentials"));
        }
        return;
      }
      const data = result.data as { twoFactorRedirect?: boolean } | null | undefined;
      if (data?.twoFactorRedirect) {
        setTwoFactorStep(true);
        setUseRecovery(false);
        setProofCode("");
        setPassword("");
        setTotpError(null);
        return;
      }
      completeSignIn();
    } catch (error) {
      setPasswordError(
        isNetworkError(error) ? t(locale, "authNetworkError") : t(locale, "authInvalidCredentials"),
      );
    } finally {
      setBusy(false);
    }
  }

  async function handlePasskeySignIn() {
    if (busy || passkeyBusy) return;
    setPasskeyBusy(true);
    setPasskeyFeedback(null);
    setPasswordError(null);
    try {
      const result = await authClient.signIn.passkey();
      if (result?.error) {
        if (result.error.status === 429) {
          setPasskeyFeedback({ tone: "error", message: t(locale, "authRateLimited") });
        } else if (isPasskeyCancelledError(result.error)) {
          setPasskeyFeedback({ tone: "info", message: t(locale, "authPasskeyCancelled") });
        } else if (isNetworkError(result.error)) {
          setPasskeyFeedback({ tone: "error", message: t(locale, "authNetworkError") });
        } else {
          setPasskeyFeedback({ tone: "error", message: t(locale, "authPasskeyFailed") });
        }
        return;
      }
      completeSignIn();
    } catch (error) {
      if (isPasskeyCancelledError(error)) {
        setPasskeyFeedback({ tone: "info", message: t(locale, "authPasskeyCancelled") });
      } else if (isNetworkError(error)) {
        setPasskeyFeedback({ tone: "error", message: t(locale, "authNetworkError") });
      } else {
        setPasskeyFeedback({ tone: "error", message: t(locale, "authPasskeyFailed") });
      }
    } finally {
      setPasskeyBusy(false);
    }
  }

  async function handleTwoFactorSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const clean = proofCode.trim();
    if (!clean) {
      setTotpError(t(locale, useRecovery ? "authInvalidRecovery" : "authInvalidTotp"));
      proofInputRef.current?.focus();
      return;
    }

    setBusy(true);
    setTotpError(null);
    try {
      const result = useRecovery
        ? await authClient.twoFactor.verifyBackupCode({ code: clean })
        : await authClient.twoFactor.verifyTotp({ code: clean });
      if (result.error) {
        if (result.error.status === 429) {
          setTotpError(t(locale, "authRateLimited"));
        } else if (isNetworkError(result.error)) {
          setTotpError(t(locale, "authNetworkError"));
        } else {
          setTotpError(t(locale, useRecovery ? "authInvalidRecovery" : "authInvalidTotp"));
        }
        pendingFocusRef.current = "proof";
        return;
      }
      toast(t(locale, "authSignIn"), "success");
      completeSignIn();
    } catch (error) {
      setTotpError(
        isNetworkError(error)
          ? t(locale, "authNetworkError")
          : t(locale, useRecovery ? "authInvalidRecovery" : "authInvalidTotp"),
      );
      pendingFocusRef.current = "proof";
    } finally {
      setBusy(false);
    }
  }

  const trimmedEmail = email.trim();
  const passwordErrorId = passwordError ? "login-password-error" : undefined;

  return (
    <>
      <div className="page-head">
        <h1 className="page-title">
          {t(locale, twoFactorStep ? "authTwoFactorTitle" : "authSignIn")}
        </h1>
      </div>

      {twoFactorStep ? (
        <>
          <p className="profile-note meta">
            {tf(locale, "authTwoFactorForEmail", { email: trimmedEmail })}
          </p>
          <form className="auth-form form-stack" onSubmit={handleTwoFactorSubmit} noValidate>
            <Field
              label={t(locale, useRecovery ? "authRecoveryCode" : "authTotpCode")}
              htmlFor="login-proof"
              hint={t(locale, useRecovery ? "authRecoveryHint" : "authTotpHint")}
              error={totpError}
            >
              <input
                ref={proofInputRef}
                id="login-proof"
                type="text"
                inputMode={useRecovery ? "text" : "numeric"}
                autoComplete="one-time-code"
                autoCapitalize={useRecovery ? "characters" : "none"}
                maxLength={useRecovery ? 24 : 6}
                required
                disabled={busy}
                value={proofCode}
                aria-invalid={totpError ? "true" : undefined}
                aria-describedby={getFieldDescribedBy("login-proof", {
                  hint: true,
                  error: Boolean(totpError),
                })}
                onChange={(e) => {
                  setProofCode(e.currentTarget.value);
                  if (totpError) setTotpError(null);
                }}
              />
            </Field>

            <div className="auth-options">
              <Button type="submit" variant="primary" disabled={busy}>
                {busy ? t(locale, "authVerifying") : t(locale, "authVerifySubmit")}
              </Button>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() => {
                  setUseRecovery((prev) => !prev);
                  setProofCode("");
                  setTotpError(null);
                }}
              >
                {t(locale, useRecovery ? "authUseTotpCode" : "authUseRecoveryCode")}
              </Button>
            </div>

            <div>
              <Button
                variant="quiet"
                disabled={busy}
                onClick={() => {
                  pendingFocusRef.current = "password";
                  setTwoFactorStep(false);
                  setUseRecovery(false);
                  setProofCode("");
                  setTotpError(null);
                }}
              >
                <Icon icon={ArrowLeft} size={15} />
                {t(locale, "authBackToSignIn")}
              </Button>
            </div>
          </form>
        </>
      ) : (
        <form
          className="auth-form form-stack"
          method="post"
          onSubmit={handlePasswordSubmit}
          noValidate
        >
          <Field label={t(locale, "authEmail")} htmlFor="login-email">
            <input
              ref={emailInputRef}
              id="login-email"
              name="email"
              type="email"
              autoComplete="username"
              required
              disabled={busy || passkeyBusy}
              value={email}
              aria-invalid={passwordError ? "true" : undefined}
              aria-describedby={passwordErrorId}
              onChange={(e) => {
                setEmail(e.currentTarget.value);
                if (passwordError) setPasswordError(null);
              }}
            />
          </Field>

          <Field label={t(locale, "authPassword")} htmlFor="login-password">
            <input
              ref={passwordInputRef}
              id="login-password"
              name="password"
              type="password"
              autoComplete="current-password"
              maxLength={128}
              required
              disabled={busy || passkeyBusy}
              value={password}
              aria-invalid={passwordError ? "true" : undefined}
              aria-describedby={passwordErrorId}
              onChange={(e) => {
                setPassword(e.currentTarget.value);
                if (passwordError) setPasswordError(null);
              }}
            />
          </Field>

          <FieldError id={passwordErrorId}>{passwordError}</FieldError>

          {passkeyFeedback ? (
            <FeedbackNote tone={passkeyFeedback.tone}>{passkeyFeedback.message}</FeedbackNote>
          ) : null}

          <div className="auth-options">
            <Button type="submit" variant="primary" disabled={busy || passkeyBusy}>
              {busy ? t(locale, "authSigningIn") : t(locale, "authSignInSubmit")}
            </Button>
            <Button disabled={busy || passkeyBusy} onClick={() => void handlePasskeySignIn()}>
              <Icon icon={KeyRound} size={15} />
              {passkeyBusy ? t(locale, "authPasskeyPending") : t(locale, "authUsePasskey")}
            </Button>
          </div>
        </form>
      )}
    </>
  );
}

export default function AdminLoginPageIsland({ page }: { page: PageData }) {
  return (
    <AdminAppProvider page={page} variant="auth">
      <AdminLoginPage />
    </AdminAppProvider>
  );
}
