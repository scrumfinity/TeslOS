"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Check, RefreshCw, ScanLine } from "lucide-react";
import QRCode from "qrcode";
import { authClient, pair } from "@/lib/client";

export function Credentials({
  google,
  done,
  callback,
}: {
  google: boolean;
  done: () => void;
  callback: string;
}) {
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(data?: FormData) {
    setBusy(true);
    setError("");
    try {
      if (!data) {
        const result = await authClient.signIn.social({
          provider: "google",
          callbackURL: callback,
          errorCallbackURL:
            callback + (callback.includes("?") ? "&" : "?") + "failed=1",
        });
        if (result.error) throw Error();
        return;
      }
      const email = String(data.get("email")).trim(),
        password = String(data.get("password"));
      const result = register
        ? await authClient.signUp.email({
            email,
            password,
            name: email.split("@")[0],
          })
        : await authClient.signIn.email({ email, password });
      if (result.error)
        setError(
          result.error.status === 429
            ? "Příliš mnoho pokusů. Chvíli počkejte."
            : register
              ? "Registrace se nezdařila. Zkontrolujte e-mail nebo se přihlaste."
              : "Zkontrolujte e-mail a heslo.",
        );
      else done();
    } catch {
      setError("Přihlášení se nezdařilo. Zkuste to znovu.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <form
      className="stack"
      onSubmit={(e) => {
        e.preventDefault();
        void submit(new FormData(e.currentTarget));
      }}
    >
      {google && (
        <button
          className="soft"
          type="button"
          disabled={busy}
          onClick={() => submit()}
        >
          Pokračovat přes Google
        </button>
      )}
      <input
        name="email"
        placeholder="E-mail"
        aria-label="E-mail"
        autoComplete="email"
        type="email"
        required
      />
      <input
        name="password"
        placeholder={register ? "Heslo (alespoň 10 znaků)" : "Heslo"}
        aria-label="Heslo"
        type="password"
        required
        autoComplete={register ? "new-password" : "current-password"}
        minLength={10}
        maxLength={128}
      />
      {error && <p role="alert">{error}</p>}
      <button className="primary" disabled={busy}>
        {register ? "Vytvořit účet" : "Přihlásit se"}
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => {
          setError("");
          setRegister(!register);
        }}
      >
        {register ? "Už mám účet" : "Založit účet"}
      </button>
    </form>
  );
}
export function Login({ google }: { google: boolean }) {
  const [local, setLocal] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [qr, setQr] = useState<{ image: string; url: string; code: string }>();
  const [message, setMessage] = useState("");
  const [seconds, setSeconds] = useState(300);
  useEffect(() => {
    if (local) return;
    let stopped = false,
      timer: ReturnType<typeof setTimeout>,
      clock: ReturnType<typeof setInterval>;
    function fail(e: unknown) {
      if (!stopped)
        setMessage(e instanceof Error ? e.message : "Spojení se nezdařilo.");
    }
    async function start() {
      const { url, code, expires } = await pair("start");
      if (stopped) return;
      const image = await QRCode.toDataURL(url, { width: 460, margin: 3 });
      if (stopped) return;
      setQr({ image, url, code });
      clock = setInterval(() => {
        const left = Math.ceil((expires - Date.now()) / 1000);
        setSeconds(Math.max(0, left));
        if (left <= 0) {
          clearTimeout(timer);
          clearInterval(clock);
          setMessage("Kód vypršel.");
        }
      }, 1000);
      async function poll() {
        const { state } = await pair("poll", { code });
        if (stopped) return;
        if (state === "connected") location.reload();
        else if (state === "waiting")
          timer = setTimeout(() => poll().catch(fail), 2200);
        else
          setMessage(
            state === "denied" ? "Párování bylo zamítnuto." : "Kód už neplatí.",
          );
      }
      timer = setTimeout(() => poll().catch(fail), 2200);
    }
    const init = setTimeout(() => start().catch(fail), 0);
    return () => {
      stopped = true;
      clearTimeout(init);
      clearTimeout(timer);
      clearInterval(clock);
    };
  }, [attempt, local]);
  function reset() {
    setMessage("");
    setQr(undefined);
    setSeconds(300);
    setAttempt((a) => a + 1);
  }
  return (
    <div className="center stack">
      <ScanLine size={30} />
      <h2>Přihlášení do TeslOS</h2>
      {local ? (
        <Credentials
          google={google}
          callback="/"
          done={() => location.reload()}
        />
      ) : message ? (
        <>
          <p role="alert">{message}</p>
          <button className="primary" onClick={reset}>
            <RefreshCw />
            Nový kód
          </button>
        </>
      ) : qr ? (
        <>
          <p>Naskenujte kód telefonem a potvrďte připojení této obrazovky.</p>
          <a
            href={qr.url}
            target="_blank"
            rel="noreferrer"
            className="qr"
            style={{ backgroundImage: "url(" + qr.image + ")" }}
            aria-label="Otevřít párování"
          />
          <strong>
            {qr.code.slice(0, 6).toUpperCase()} · {Math.floor(seconds / 60)}:
            {String(seconds % 60).padStart(2, "0")}
          </strong>
          {/^http:/.test(qr.url) && (
            <small>
              Localhost funguje pouze na tomto počítači. Pro telefon nastavte
              HTTPS adresu TeslOS.
            </small>
          )}
        </>
      ) : (
        <p>Generuji kód…</p>
      )}
      <button
        className="soft"
        onClick={() => {
          reset();
          setLocal(!local);
        }}
      >
        {local ? "Zobrazit QR kód" : "Přihlásit se na této obrazovce"}
      </button>
    </div>
  );
}

export function Mobile({
  code,
  google,
  failed,
}: {
  code: string;
  google: boolean;
  failed: boolean;
}) {
  const { data, isPending, error, refetch } = authClient.useSession();
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  async function decide(approve: boolean) {
    setBusy(true);
    setProblem("");
    try {
      setStatus((await pair("decide", { code, approve })).state);
    } catch (e) {
      setProblem((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="mobile">
      <section className="sheet stack center">
        <strong>TeslOS</strong>
        {!/^[a-f0-9]{32}$/.test(code) ? (
          <p>Neplatný odkaz. Naskenujte nový kód.</p>
        ) : status ? (
          <>
            {status === "approved" && <Check size={40} />}
            <h2>
              {status === "approved"
                ? "Připojení schváleno"
                : status === "denied"
                  ? "Připojení zamítnuto"
                  : "Kód vypršel nebo už byl použit."}
            </h2>
            <Link href="/">Otevřít TeslOS</Link>
          </>
        ) : (
          <>
            <h2>Připojit obrazovku</h2>
            <h1>{code.slice(0, 6).toUpperCase()}</h1>
            <p>
              Pokračujte pouze tehdy, když tento kód vidíte na své obrazovce.
            </p>
            {isPending ? (
              <p>Ověřuji účet…</p>
            ) : error ? (
              <button onClick={() => refetch()}>Zkusit znovu</button>
            ) : data ? (
              <>
                <p>{data.user.email}</p>
                <button
                  className="primary"
                  disabled={busy}
                  onClick={() => decide(true)}
                >
                  Povolit přístup
                </button>
                <button disabled={busy} onClick={() => decide(false)}>
                  Zamítnout
                </button>
                {problem && <p role="alert">{problem}</p>}
              </>
            ) : (
              <>
                {failed && <p role="alert">Google přihlášení se nezdařilo.</p>}
                <Credentials
                  google={google}
                  callback={"/pair?code=" + code}
                  done={() => void refetch()}
                />
              </>
            )}
          </>
        )}
      </section>
    </main>
  );
}
