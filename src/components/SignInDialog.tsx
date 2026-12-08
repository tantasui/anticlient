import React, { useEffect, useRef, useState } from "react";
import {
  cancelSignIn,
  openSignInPage,
  startSignIn,
  submitSignInCode,
  type AuthEvent,
} from "../lib/tauri";
import { IconClose, IconMark } from "./Icons";

type Phase =
  | { kind: "idle" }
  | { kind: "starting" }
  | { kind: "waiting"; url: string }
  | { kind: "verifying"; url: string }
  | { kind: "failed"; message: string };

interface SignInDialogProps {
  onSignedIn: () => void;
  onClose: () => void;
}

/**
 * Signs the `agy` CLI in without a terminal. `agy` opens a Google sign-in
 * page and accepts either the browser callback or a pasted authorization code;
 * it waits about a minute before giving up.
 */
export const SignInDialog: React.FC<SignInDialogProps> = ({ onSignedIn, onClose }) => {
  const [phase, setPhase] = useState<Phase>({ kind: "idle" });
  const [code, setCode] = useState("");
  const codeRef = useRef<HTMLInputElement | null>(null);
  const activeRef = useRef(false);

  useEffect(() => {
    return () => {
      if (activeRef.current) void cancelSignIn();
    };
  }, []);

  useEffect(() => {
    if (phase.kind === "waiting") codeRef.current?.focus();
  }, [phase.kind]);

  const handleEvent = (event: AuthEvent) => {
    if (event.type === "url") {
      setPhase({ kind: "waiting", url: event.url });
      void openSignInPage(event.url).catch(() => {
        // The link stays visible in the dialog if the browser can't be opened.
      });
    } else if (event.type === "signed_in") {
      activeRef.current = false;
      onSignedIn();
    } else {
      activeRef.current = false;
      setPhase({ kind: "failed", message: event.message });
    }
  };

  const begin = async () => {
    setCode("");
    setPhase({ kind: "starting" });
    try {
      activeRef.current = true;
      await startSignIn(handleEvent);
    } catch (err) {
      activeRef.current = false;
      setPhase({ kind: "failed", message: String(err) });
    }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (phase.kind !== "waiting" || !code.trim()) return;
    setPhase({ kind: "verifying", url: phase.url });
    try {
      await submitSignInCode(code.trim());
    } catch (err) {
      setPhase({ kind: "failed", message: String(err) });
    }
  };

  return (
    <div className="signin-overlay" role="dialog" aria-modal="true" aria-labelledby="signin-title">
      <div className="signin-card">
        <button type="button" className="popover-close-btn signin-close" onClick={onClose} title="Close">
          <IconClose size={13} />
        </button>

        <span className="signin-mark">
          <IconMark size={28} />
        </span>
        <h2 id="signin-title">Sign in to Antigravity</h2>

        {phase.kind === "idle" && (
          <>
            <p>
              The <code>agy</code> CLI isn't signed in, so Anticlient can't load models or send
              messages yet. Sign in with the Google account you use for Antigravity.
            </p>
            <button type="button" className="signin-primary" onClick={() => void begin()}>
              Sign in with Google
            </button>
          </>
        )}

        {phase.kind === "starting" && <p>Starting sign-in…</p>}

        {(phase.kind === "waiting" || phase.kind === "verifying") && (
          <>
            <p>
              Finish signing in in your browser. If the page shows an authorization code, paste it
              here. Sign-in times out after about a minute.
            </p>
            <form className="signin-code-row" onSubmit={(e) => void submit(e)}>
              <input
                ref={codeRef}
                className="utility-input"
                placeholder="Authorization code"
                value={code}
                disabled={phase.kind === "verifying"}
                onChange={(e) => setCode(e.target.value)}
                autoComplete="off"
                spellCheck={false}
              />
              <button
                type="submit"
                className="signin-primary"
                disabled={phase.kind === "verifying" || !code.trim()}
              >
                {phase.kind === "verifying" ? "Checking…" : "Continue"}
              </button>
            </form>
            <button
              type="button"
              className="signin-link"
              onClick={() => void openSignInPage(phase.url)}
            >
              Browser didn't open? Open the sign-in page again
            </button>
          </>
        )}

        {phase.kind === "failed" && (
          <>
            <p className="signin-error">{phase.message}</p>
            <button type="button" className="signin-primary" onClick={() => void begin()}>
              Try again
            </button>
          </>
        )}

        <p className="signin-footnote">
          You can also sign in from a terminal by running <code>agy</code>.
        </p>
      </div>
    </div>
  );
};
