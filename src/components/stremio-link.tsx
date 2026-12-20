import { useEffect, useRef, useState } from "react";
import QRCode from "qrcode";
import { Check, ExternalLink, RefreshCw, Unlink } from "lucide-react";
import {
  beginStremio,
  checkStremio,
  type StremioAccount,
} from "@/lib/stremio-account";
export function StremioLink({
  account,
  change,
}: {
  account?: StremioAccount;
  change: (value?: StremioAccount) => void;
}) {
  const [ticket, setTicket] = useState<{
    link: string;
    code: string;
    qr: string;
  }>();
  const [attempt, retry] = useState(0);
  const [warning, warn] = useState("");
  const [busy, setBusy] = useState(false);
  const refresh = useRef<AbortController | null>(null);
  useEffect(() => {
    if (account) return () => refresh.current?.abort();
    const ctrl = new AbortController(),
      signal = ctrl.signal;
    let timer: ReturnType<typeof setTimeout>;
    async function start() {
      try {
        const ticket = await beginStremio(signal);
        const qr = await QRCode.toDataURL(ticket.link, {
          width: 460,
          margin: 3,
        });
        if (signal.aborted) return;
        setTicket({ ...ticket, qr });
        const until = Date.now() + 180000;
        async function poll() {
          if (signal.aborted) return;
          if (Date.now() > until) {
            warn("Čas pro potvrzení vypršel.");
            return;
          }
          try {
            const connected = await checkStremio(ticket.code, signal);
            if (signal.aborted) return;
            if (connected) change(connected);
            else timer = setTimeout(poll, 3000);
          } catch {
            if (!signal.aborted)
              warn("Přihlášení se nepodařilo ověřit. Zkuste nový kód.");
          }
        }
        timer = setTimeout(poll, 3000);
      } catch {
        if (!signal.aborted)
          warn("Stremio nevydalo přihlašovací kód. Zkontrolujte připojení.");
      }
    }
    timer = setTimeout(start, 0);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [account, attempt, change]);
  if (account)
    return (
      <div className="stack">
        <h2>Účet Stremio</h2>
        <p>{account.name}</p>
        <strong>Tituly v knihovně · {account.library.length}</strong>
        <strong>Doplňky se streamy · {account.addons.length}</strong>
        {account.addons.map((a) => (
          <div className="line" key={a.base}>
            <Check />
            {a.name}
          </div>
        ))}
        {account.missing.length > 0 && (
          <p role="alert">
            Nepodařilo se načíst {account.missing.join(" a ")}.
          </p>
        )}
        <small>Připojení platí do obnovení nebo zavření této stránky.</small>
        {warning && <p role="alert">{warning}</p>}
        <button
          className="soft"
          disabled={busy}
          onClick={async () => {
            const ctrl = new AbortController();
            refresh.current = ctrl;
            setBusy(true);
            warn("");
            try {
              const result = await account.refresh(ctrl.signal);
              if (!ctrl.signal.aborted) change(result);
            } catch {
              warn("Obnovení se nezdařilo. Zkuste účet znovu připojit.");
            } finally {
              setBusy(false);
            }
          }}
        >
          <RefreshCw />
          Obnovit knihovnu a doplňky
        </button>
        <button disabled={busy} onClick={() => change()}>
          <Unlink />
          Odpojit na této obrazovce
        </button>
      </div>
    );
  return (
    <div className="center stack">
      <h2>Připojit Stremio</h2>
      {warning ? (
        <>
          <p role="alert">{warning}</p>
          <button
            className="primary"
            onClick={() => {
              setTicket(undefined);
              warn("");
              retry((i) => i + 1);
            }}
          >
            Nový kód
          </button>
        </>
      ) : ticket ? (
        <>
          <p>Naskenujte kód a potvrďte přihlášení přímo ve Stremiu.</p>
          <a
            href={ticket.link}
            className="qr"
            aria-label="Přihlásit se ve Stremiu"
            style={{ backgroundImage: "url(" + ticket.qr + ")" }}
            target="_blank"
            rel="noreferrer"
          />
          <strong>{ticket.code}</strong>
          <a
            className="soft"
            href={ticket.link}
            target="_blank"
            rel="noreferrer"
          >
            Otevřít Stremio <ExternalLink size={16} />
          </a>
          <small>
            TeslOS načte knihovnu a doplňky pro tuto stránku. Heslo zadáváte jen
            u Stremia.
          </small>
        </>
      ) : (
        <p>Čekám na kód ze Stremia…</p>
      )}
    </div>
  );
}
