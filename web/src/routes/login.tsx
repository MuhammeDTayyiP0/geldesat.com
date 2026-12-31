import { Eye, EyeOff } from "lucide-react";
import { useCurrentUserState } from "@/lib/auth/use-current-user";
import { setFlash } from "@/lib/flash";
import { authErrorText, authRedirectErrorText } from "@/lib/auth/errors";
import { createFileRoute, Link } from "@tanstack/react-router";
import { errorText } from "@/lib/error-text";
import { useEffect, useState } from "react";
import { authClient, googleAuthEnabled } from "@/lib/auth/client";
import { Button } from "@/components/ui/button";
import { Input, Label } from "@/components/ui/input";
import { toast } from "sonner";
import { LogoMark } from "@/components/brand/LogoMark";
import { safeRedirect } from "@/lib/auth/sign-in-gate";

export const Route = createFileRoute("/login")({
  validateSearch: (search: Record<string, unknown>): { redirect?: string; mode?: "up"; error?: string; verified?: "1" } =>
    ({
      ...(typeof search.redirect === "string" ? { redirect: safeRedirect(search.redirect) } : {}),
      ...(search.mode === "up" ? { mode: "up" as const } : {}),
      ...(typeof search.error === "string" ? { error: search.error.slice(0, 60) } : {}),
      ...(search.verified === 1 || search.verified === "1" ? { verified: "1" as const } : {}),
    }),
  head: () => ({
    meta: [
      { title: "Giriş Yap / Kayıt Ol | GeldeSat" },
      { name: "robots", content: "noindex,nofollow" },
    ],
  }),
  component: Login,
});

function Login() {
  const { redirect, mode: startMode, error: redirectError, verified } = Route.useSearch();
  const { user } = useCurrentUserState();
  const next = safeRedirect(redirect);
  const [formError, setFormError] = useState("");
  const [mode, setMode] = useState<"in" | "up">(startMode ?? "in");
  useEffect(() => {
    if (startMode) setMode(startMode);
  }, [startMode]);
  // Google and e-mail links come back here with the reason they failed.
  useEffect(() => {
    if (redirectError) toast.error(authRedirectErrorText(redirectError));
  }, [redirectError]);
  // Already signed in (or just verified an e-mail link): nothing to do on this page.
  useEffect(() => {
    if (!user || redirectError) return;
    if (verified) setFlash("E-posta adresiniz doğrulandı.");
    window.location.replace(next);
  }, [user, redirectError, verified, next]);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [terms, setTerms] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [busy, setBusy] = useState(false);

  async function onEmail(e: React.FormEvent) {
    e.preventDefault();
    setFormError("");
    if (mode === "up" && !terms) {
      setFormError("Üyelik sözleşmesini kabul etmeden kayıt olunamaz.");
      return;
    }
    if (mode === "up" && name.trim().length < 2) {
      setFormError("Adınızı ve soyadınızı yazın.");
      return;
    }
    setBusy(true);
    let redirected = false;
    try {
      if (mode === "up") {
        const { error } = await authClient.signUp.email({ email, password, name: name.trim(), callbackURL: `/login?verified=1&redirect=${encodeURIComponent(next)}` });
        if (error) throw new Error(authErrorText(error));
        setFlash("Hesabınız oluşturuldu. E-postanıza gönderdiğimiz bağlantıyla adresinizi doğrulayın.");
      } else {
        const { error } = await authClient.signIn.email({ email, password });
        if (error) throw new Error(authErrorText(error));
      }
      redirected = true;
      window.location.href = next;
    } catch (err) {
      setFormError(errorText(err, "Giriş başarısız"));
    } finally {
      if (!redirected) setBusy(false);
    }
  }

  return (
    <div className="mx-auto grid min-h-[70dvh] max-w-lg place-items-center px-4 py-6 sm:py-12">
      <div className="w-full rounded-2xl border border-border bg-surface p-5 shadow-lift sm:p-9">
        <div className="mb-6 flex flex-col items-center gap-3 text-center">
          <LogoMark className="size-16 rounded-2xl bg-elevated p-2 text-brand" />
          <div>
            <h1 className="text-2xl font-bold tracking-tight">{mode === "up" ? "Hesap oluşturun" : "GeldeSat’a giriş yapın"}</h1>
            <p className="text-sm text-muted">İlan, mesaj ve favori için giriş yapın.</p>
          </div>
        </div>
        {googleAuthEnabled ? (
          <>
            <Button
              type="button"
              variant="outline"
              className="mt-6 w-full"
              onClick={() => void authClient.signIn.social({ provider: "google", callbackURL: next, errorCallbackURL: `/login?redirect=${encodeURIComponent(next)}` })}
            >
              Google ile devam et
            </Button>
            <p className="mt-2 text-xs text-muted">
              İlk kez Google ile devam ederek{" "}
              <Link to="/sayfa/$slug" params={{ slug: "uyelik" }} className="text-primary hover:underline">
                üyelik sözleşmesini
              </Link>
              ,{" "}
              <Link to="/sayfa/$slug" params={{ slug: "gizlilik" }} className="text-primary hover:underline">
                gizlilik politikasını
              </Link>{" "}
              ve{" "}
              <Link to="/sayfa/$slug" params={{ slug: "kvkk" }} className="text-primary hover:underline">
                KVKK aydınlatma metnini
              </Link>{" "}
              kabul etmiş olursunuz.
            </p>
            <div className="my-6 flex items-center gap-3 text-xs text-subtle">
              <span className="h-px flex-1 bg-border" />
              e-posta
              <span className="h-px flex-1 bg-border" />
            </div>
          </>
        ) : <div className="mt-6" />}
        <div className="mb-4 flex rounded-lg bg-elevated p-1 text-sm">
          <button type="button" aria-pressed={mode === "in"} className={`flex-1 rounded-md py-2 ${mode === "in" ? "bg-surface font-medium shadow-card" : "text-muted"}`} onClick={() => {setFormError(""); setMode("in");}}>
            Giriş yap
          </button>
          <button type="button" aria-pressed={mode === "up"} className={`flex-1 rounded-md py-2 ${mode === "up" ? "bg-surface font-medium shadow-card" : "text-muted"}`} onClick={() => {setFormError(""); setMode("up");}}>
            Üye ol
          </button>
        </div>
        <form onSubmit={onEmail} className="space-y-3">
          {mode === "up" ? (
            <div>
              <Label htmlFor="signup-name">Ad Soyad</Label>
              <Input
                id="signup-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Adınız ve soyadınız"
                required
                minLength={2}
                autoComplete="name"
              />
            </div>
          ) : null}
          <div>
            <Label htmlFor="auth-email">E-posta</Label>
            <Input id="auth-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required autoComplete="email" />
          </div>
          <div>
            <Label htmlFor="auth-password">Şifre</Label>
            <div className="relative">
              <Input id="auth-password" type={showPassword ? "text" : "password"} className="pr-12" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete={mode === "up" ? "new-password" : "current-password"} />
              <button
                type="button"
                aria-pressed={showPassword}
                aria-label={showPassword ? "Şifreyi gizle" : "Şifreyi göster"}
                onClick={() => setShowPassword((v) => !v)}
                className="absolute right-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center rounded-md text-muted hover:bg-elevated"
              >
                {showPassword ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </button>
            </div>
            {mode === "up" ? <p className="mt-1 text-xs text-muted">En az 8 karakter.</p> : null}
            {mode === "in" ? (
              <Link to="/sifre-sifirla" className="mt-1 inline-block text-xs text-primary hover:underline">
                Şifremi unuttum
              </Link>
            ) : null}
          </div>
          {mode === "up" ? (
            <div className="flex items-start gap-2 text-xs text-muted">
              <input id="login-terms" aria-label="Üyelik sözleşmesini, gizlilik politikasını ve KVKK aydınlatma metnini okudum, kabul ediyorum" type="checkbox" className="mt-0.5 size-5 shrink-0 accent-primary" checked={terms} onChange={(e) => setTerms(e.target.checked)} />
              <span>
                <Link to="/sayfa/$slug" params={{ slug: "uyelik" }} className="text-primary hover:underline">
                  Üyelik sözleşmesini
                </Link>
                ,{" "}
                <Link to="/sayfa/$slug" params={{ slug: "gizlilik" }} className="text-primary hover:underline">
                  gizlilik politikasını
                </Link>{" "}
                ve{" "}
                <Link to="/sayfa/$slug" params={{ slug: "kvkk" }} className="text-primary hover:underline">
                  KVKK aydınlatma metnini
                </Link>{" "}
                <label htmlFor="login-terms" className="cursor-pointer">
                  okudum, kabul ediyorum.
                </label>
              </span>
            </div>
          ) : null}
          {formError && <p role="alert" className="rounded-md bg-danger/10 p-3 text-sm font-medium text-danger">{formError}</p>}
          <Button type="submit" className="w-full" disabled={busy}>
            {busy ? "Gönderiliyor…" : mode === "up" ? "Hesap oluştur" : "Giriş yap"}
          </Button>
        </form>
      </div>
    </div>
  );
}
