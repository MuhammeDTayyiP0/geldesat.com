import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";

export function CookieBanner() {
  const [show, setShow] = useState(false);

  useEffect(() => {
    try {
      setShow(!localStorage.getItem("geldesat-cookie"));
    } catch {
      setShow(true);
    }
  }, []);

  if (!show) return null;

  function dismiss() {
    setShow(false);
    try {
      localStorage.setItem("geldesat-cookie", "essential");
    } catch {
      // Private mode: the banner simply comes back next time.
    }
  }

  return (
    <div role="region" aria-label="Çerez bilgisi" className="border-b border-border bg-surface">
      <div className="mx-auto flex max-w-6xl items-center gap-3 px-4 py-2">
        <p className="flex-1 text-sm leading-snug text-muted">
          Sadece oturum, güvenlik ve tercihler için zorunlu çerezler kullanıyoruz.{" "}
          <Link to="/sayfa/$slug" params={{ slug: "cerez" }} className="font-medium text-primary hover:underline">
            Çerez politikası
          </Link>
          .
        </p>
        <Button size="sm" className="shrink-0" onClick={dismiss}>
          Tamam
        </Button>
      </div>
    </div>
  );
}
