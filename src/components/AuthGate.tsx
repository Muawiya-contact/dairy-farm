"use client";

import {
  useEffect,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { Session } from "@supabase/supabase-js";
import { usePathname } from "next/navigation";
import { getSupabase } from "@/lib/supabase";
import { friendlyError } from "@/lib/errors";
import {
  isPasswordSetupSession,
  passwordLinkError,
  passwordRecoveryRedirect,
  passwordSetupError,
} from "@/lib/auth-password";
import {
  assistantLogin,
  changeAssistantPin,
  validateNewPin,
  validatePin,
} from "@/lib/assistant-auth";
import { FarmAccessProvider, loadFarmAccess } from "@/lib/farm-access";
import LogoMark from "./LogoMark";
import { UI_TEXT } from "@/lib/text";

const requireAuth = process.env.NEXT_PUBLIC_REQUIRE_AUTH === "true";
const missingConfig =
  requireAuth &&
  (!process.env.NEXT_PUBLIC_SUPABASE_URL ||
    !process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY);

export default function AuthGate({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const queryClient = useQueryClient();
  const previousUser = useRef<string | null>(null);
  const [ready, setReady] = useState(!requireAuth || missingConfig);
  const [signedIn, setSignedIn] = useState(!requireAuth);
  const [userId, setUserId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loginMode, setLoginMode] = useState<"admin" | "assistant">("admin");
  const [phone, setPhone] = useState("");
  const [pin, setPin] = useState("");
  const [forgotPassword, setForgotPassword] = useState(false);
  const [resetSent, setResetSent] = useState(false);
  const [callbackUrl] = useState(() =>
    typeof window !== "undefined" ? window.location.href : "",
  );
  const [needsPassword, setNeedsPassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [error, setError] = useState(() =>
    missingConfig
      ? friendlyError(new Error(UI_TEXT.missingConnection))
      : (passwordLinkError(callbackUrl) ?? ""),
  );
  const [busy, setBusy] = useState(false);
  const access = useQuery({
    queryKey: ["farm-access", userId],
    queryFn: loadFarmAccess,
    enabled: requireAuth && !missingConfig && Boolean(userId) && !needsPassword,
    retry: false,
    // Permission changes are enforced by Postgres immediately. Refresh this
    // client snapshot too, so navigation follows an owner's shared-rule edit
    // without requiring the worker to change page or refocus the tab.
    refetchInterval: 15_000,
  });
  const refetchAccess = access.refetch;

  // Shared Super-worker permissions can be changed by the owner in another
  // browser. Recheck them on navigation, at a short interval, and when this
  // tab regains focus so a revoked page is not left visible until reload.
  useEffect(() => {
    if (!requireAuth || missingConfig || !userId || needsPassword) return;
    void refetchAccess();
  }, [pathname, userId, needsPassword, refetchAccess]);

  useEffect(() => {
    if (!requireAuth || missingConfig || !userId || needsPassword) return;
    const refresh = () => {
      void refetchAccess();
    };
    window.addEventListener("focus", refresh);
    return () => window.removeEventListener("focus", refresh);
  }, [userId, needsPassword, refetchAccess]);

  useEffect(() => {
    if (!requireAuth || missingConfig) return;
    const client = getSupabase();
    const applySession = (session: Session | null) => {
      const userId = session?.user.id ?? null;
      if (previousUser.current !== userId) queryClient.clear();
      previousUser.current = userId;
      if (isPasswordSetupSession(callbackUrl, session?.access_token))
        setNeedsPassword(true);
      setUserId(userId);
      setSignedIn(Boolean(session));
      setReady(true);
    };
    void client.auth
      .getSession()
      .then(({ data, error: sessionError }) => {
        if (sessionError) throw sessionError;
        applySession(data.session);
      })
      .catch((sessionError: Error) => {
        setError(friendlyError(sessionError));
        applySession(null);
      });
    const { data: listener } = client.auth.onAuthStateChange(
      (event, session) => {
        if (event === "PASSWORD_RECOVERY") setNeedsPassword(true);
        if (event === "SIGNED_OUT") setNeedsPassword(false);
        applySession(session);
      },
    );
    return () => listener.subscription.unsubscribe();
  }, [queryClient, callbackUrl]);

  const signIn = async (event: FormEvent) => {
    event.preventDefault();
    setNeedsPassword(false);
    setBusy(true);
    setError("");
    try {
      const result = await getSupabase().auth.signInWithPassword({
        email,
        password,
      });
      if (result.error) setError(friendlyError(result.error));
    } catch (signInError) {
      setError(friendlyError(signInError));
    } finally {
      setPassword("");
      setBusy(false);
    }
  };

  const signInAssistant = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      await assistantLogin(phone, pin);
    } catch (signInError) {
      setError(friendlyError(signInError));
    } finally {
      setPin("");
      setBusy(false);
    }
  };

  const sendPasswordReset = async (event: FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError("");
    setResetSent(false);
    try {
      const { error: resetError } =
        await getSupabase().auth.resetPasswordForEmail(email.trim(), {
          redirectTo: passwordRecoveryRedirect(window.location.href),
        });
      if (resetError) throw resetError;
      setResetSent(true);
    } catch (resetError) {
      setError(friendlyError(resetError));
    } finally {
      setBusy(false);
    }
  };

  const setAccountPassword = async (event: FormEvent) => {
    event.preventDefault();
    const validationError = passwordSetupError(newPassword, confirmation);
    if (validationError) {
      setError(validationError);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const { error: updateError } = await getSupabase().auth.updateUser({
        password: newPassword,
      });
      if (updateError) throw updateError;
      setNewPassword("");
      setConfirmation("");
      setNeedsPassword(false);
    } catch (updateError) {
      setError(friendlyError(updateError));
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setBusy(true);
    setError("");
    try {
      const { error: signOutError } = await getSupabase().auth.signOut();
      if (signOutError) throw signOutError;
    } catch (signOutError) {
      setError(friendlyError(signOutError));
    } finally {
      setBusy(false);
    }
  };

  const updateAssistantPin = async (event: FormEvent) => {
    event.preventDefault();
    const pinError = validatePin(currentPin) ?? validateNewPin(newPin);
    if (pinError) {
      setError(pinError);
      return;
    }
    if (newPin !== confirmPin) {
      setError("Naya PIN dono jagah aik jaisa likhein.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      await changeAssistantPin(currentPin, newPin);
      setCurrentPin("");
      setNewPin("");
      setConfirmPin("");
      await access.refetch();
    } catch (pinError) {
      setError(friendlyError(pinError));
    } finally {
      setBusy(false);
    }
  };

  if (!ready)
    return (
      <main className="mx-auto max-w-sm p-8 text-muted">
        Account check ho raha hai…
      </main>
    );
  if (!signedIn)
    return (
      <main className="mx-auto min-w-0 max-w-sm px-5 py-16">
        <h1 className="flex items-center gap-3 font-display text-3xl font-bold">
          <LogoMark size={48} />
          Dairy Farm
        </h1>
        <p className="mt-2 text-muted">
          Farm ke asal data ke liye apne account se sign in karein.
        </p>
        <div className="mt-6 grid grid-cols-2 rounded-xl border border-line bg-paper p-1">
          <button
            type="button"
            onClick={() => {
              setLoginMode("admin");
              setError("");
            }}
            aria-pressed={loginMode === "admin"}
            className={`min-h-11 rounded-lg font-semibold ${loginMode === "admin" ? "bg-berseem text-white" : "text-muted"}`}
          >
            Admin login
          </button>
          <button
            type="button"
            onClick={() => {
              setLoginMode("assistant");
              setForgotPassword(false);
              setError("");
            }}
            aria-pressed={loginMode === "assistant"}
            className={`min-h-11 rounded-lg font-semibold ${loginMode === "assistant" ? "bg-berseem text-white" : "text-muted"}`}
          >
            Mulazim login
          </button>
        </div>
        {loginMode === "assistant" ? (
          <form
            onSubmit={signInAssistant}
            className="mt-4 grid min-w-0 gap-3 rounded-2xl border border-line bg-paper p-5"
          >
            <label className="grid min-w-0 gap-1 font-semibold">
              Phone number
              <input
                type="tel"
                autoComplete="tel"
                inputMode="tel"
                required
                placeholder="03001234567"
                value={phone}
                onChange={(event) =>
                  setPhone(event.target.value.replace(/\D/g, "").slice(0, 11))
                }
                className="min-h-12 w-full min-w-0 rounded-xl border border-line px-3"
              />
            </label>
            <label className="grid min-w-0 gap-1 font-semibold">
              4 digit PIN
              <input
                type="password"
                autoComplete="current-password"
                inputMode="numeric"
                pattern="[0-9]{4}"
                maxLength={4}
                required
                placeholder="••••"
                value={pin}
                onChange={(event) =>
                  setPin(event.target.value.replace(/\D/g, "").slice(0, 4))
                }
                className="min-h-12 w-full min-w-0 rounded-xl border border-line px-3 text-center text-xl tracking-[0.45em]"
              />
            </label>
            <p className="text-sm text-muted">
              PIN bhool gaye? Farm malik se rabta karein.
            </p>
            <button
              disabled={busy}
              className="min-h-12 rounded-xl bg-berseem font-bold text-white disabled:opacity-50"
            >
              {busy ? "Dakhla ho raha hai…" : "Mulazim dakhla"}
            </button>
            {error && (
              <p role="alert" className="text-udhaar">
                {error}
              </p>
            )}
          </form>
        ) : forgotPassword ? (
          <form
            onSubmit={sendPasswordReset}
            className="mt-6 grid min-w-0 gap-3 rounded-2xl border border-line bg-paper p-5"
          >
            <label className="grid min-w-0 gap-1 font-semibold">
              Email
              <input
                type="email"
                autoComplete="email"
                required
                placeholder="name@example.com"
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  setResetSent(false);
                }}
                className="min-h-12 w-full min-w-0 rounded-xl border border-line px-3"
              />
            </label>
            <button
              disabled={busy || resetSent}
              className="min-h-12 rounded-xl bg-berseem font-bold text-white disabled:opacity-50"
            >
              {busy ? "Bheja ja raha hai…" : "Reset link bhejein"}
            </button>
            {resetSent && (
              <p role="status" className="text-muted">
                Agar is email ka farm account hai to reset link bhej diya gaya
                hai. Inbox aur Spam check karein.
              </p>
            )}
            {error && (
              <p role="alert" className="text-udhaar">
                {error}
              </p>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setForgotPassword(false);
                setError("");
                setResetSent(false);
              }}
              className="min-h-12 rounded-xl border border-line font-semibold disabled:opacity-50"
            >
              Wapas sign in
            </button>
          </form>
        ) : (
          <form
            onSubmit={signIn}
            className="mt-6 grid min-w-0 gap-3 rounded-2xl border border-line bg-paper p-5"
          >
            <label className="grid min-w-0 gap-1 font-semibold">
              Email
              <input
                type="email"
                autoComplete="email"
                required
                placeholder="name@example.com"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                className="min-h-12 w-full min-w-0 rounded-xl border border-line px-3"
              />
            </label>
            <label className="grid min-w-0 gap-1 font-semibold">
              Password
              <input
                type="password"
                autoComplete="current-password"
                required
                placeholder="Password"
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="min-h-12 w-full min-w-0 rounded-xl border border-line px-3"
              />
            </label>
            <button
              disabled={busy}
              className="min-h-12 rounded-xl bg-berseem font-bold text-white disabled:opacity-50"
            >
              {busy ? UI_TEXT.signingIn : UI_TEXT.signIn}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setForgotPassword(true);
                setError("");
              }}
              className="min-h-12 font-semibold text-berseem disabled:opacity-50"
            >
              Password bhool gaye?
            </button>
            {error && (
              <p role="alert" className="text-udhaar">
                {error}
              </p>
            )}
          </form>
        )}
      </main>
    );
  if (needsPassword)
    return (
      <main className="mx-auto max-w-sm px-5 py-16">
        <h1 className="flex items-center gap-3 font-display text-3xl font-bold">
          <LogoMark size={48} />
          Dairy Farm
        </h1>
        <p className="mt-2 text-muted">
          Apne farm account ka naya password banayein.
        </p>
        <form
          onSubmit={setAccountPassword}
          className="mt-6 grid gap-3 rounded-2xl border border-line bg-paper p-5"
        >
          <label className="grid gap-1 font-semibold">
            Naya password
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className="min-h-12 rounded-xl border border-line px-3"
            />
          </label>
          <label className="grid gap-1 font-semibold">
            Password dobara
            <input
              type="password"
              autoComplete="new-password"
              required
              minLength={8}
              value={confirmation}
              onChange={(event) => setConfirmation(event.target.value)}
              className="min-h-12 rounded-xl border border-line px-3"
            />
          </label>
          <button
            disabled={busy}
            className="min-h-12 rounded-xl bg-berseem font-bold text-white disabled:opacity-50"
          >
            {busy ? "Save ho raha hai…" : "Password save karein"}
          </button>
          {error && (
            <p role="alert" className="text-udhaar">
              {error}
            </p>
          )}
        </form>
      </main>
    );
  if (requireAuth && access.isPending)
    return (
      <main className="mx-auto max-w-sm p-8 text-muted" role="status">
        Farm access check ho raha hai…
      </main>
    );
  if (requireAuth && (access.isError || access.data?.role === "none"))
    return (
      <main className="mx-auto max-w-sm px-5 py-16">
        <h1 className="flex items-center gap-3 font-display text-3xl font-bold">
          <LogoMark size={48} />
          Dairy Farm
        </h1>
        <div className="mt-6 grid gap-4 rounded-2xl border border-line bg-paper p-5">
          <h2 className="font-display text-xl font-bold">
            {access.isError
              ? "Farm access check nahi ho saka"
              : "Is account ko farm access nahi hai"}
          </h2>
          <p className="text-muted">
            {access.isError
              ? friendlyError(access.error)
              : "Farm admin se rabta karein. Sirf manzoor shuda accounts farm ka data dekh sakte hain."}
          </p>
          <button
            type="button"
            onClick={() => void access.refetch()}
            disabled={busy || access.isFetching}
            className="min-h-12 rounded-xl border border-line font-semibold text-berseem disabled:opacity-50"
          >
            Dobara check karein
          </button>
          <button
            type="button"
            onClick={() => void signOut()}
            disabled={busy}
            className="min-h-12 rounded-xl bg-berseem font-bold text-white disabled:opacity-50"
          >
            {busy ? "Sign out ho raha hai…" : "Sign out"}
          </button>
          {error && (
            <p role="alert" className="text-udhaar">
              {error}
            </p>
          )}
        </div>
      </main>
    );
  if (requireAuth && access.data?.mustChangePin)
    return (
      <main className="mx-auto max-w-sm px-5 py-16">
        <h1 className="flex items-center gap-3 font-display text-3xl font-bold">
          <LogoMark size={48} />
          Naya PIN banayein
        </h1>
        <p className="mt-2 text-muted">
          Pehli dafa login par apna temporary PIN badalna zaroori hai.
        </p>
        <form
          onSubmit={updateAssistantPin}
          className="mt-6 grid gap-3 rounded-2xl border border-line bg-paper p-5"
        >
          <label className="grid gap-1 font-semibold">
            Temporary PIN
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              required
              value={currentPin}
              onChange={(event) =>
                setCurrentPin(event.target.value.replace(/\D/g, "").slice(0, 4))
              }
              className="min-h-12 rounded-xl border border-line px-3"
            />
          </label>
          <label className="grid gap-1 font-semibold">
            Naya 4 digit PIN
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              required
              value={newPin}
              onChange={(event) =>
                setNewPin(event.target.value.replace(/\D/g, "").slice(0, 4))
              }
              className="min-h-12 rounded-xl border border-line px-3"
            />
          </label>
          <label className="grid gap-1 font-semibold">
            Naya PIN dobara
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              required
              value={confirmPin}
              onChange={(event) =>
                setConfirmPin(event.target.value.replace(/\D/g, "").slice(0, 4))
              }
              className="min-h-12 rounded-xl border border-line px-3"
            />
          </label>
          <button
            disabled={busy}
            className="min-h-12 rounded-xl bg-berseem font-bold text-white disabled:opacity-50"
          >
            {busy ? "Save ho raha hai…" : "PIN save karein"}
          </button>
          {error && (
            <p role="alert" className="text-udhaar">
              {error}
            </p>
          )}
        </form>
      </main>
    );
  return (
    <FarmAccessProvider
      access={
        access.data ?? {
          role: "admin",
          permissions: { all: true },
          memberId: null,
          name: null,
          photoPath: null,
          mustChangePin: false,
        }
      }
    >
      {children}
    </FarmAccessProvider>
  );
}
