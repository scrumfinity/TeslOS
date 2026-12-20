import { useEffect, useState } from "react";
import QRCode from "qrcode";
import { ExternalLink, RefreshCw, Unlink } from "lucide-react";
import {
  beginStremio,
  checkStremio,
  type StremioAccount,
  type StremioTask,
} from "@/lib/stremio-account";
export function StremioLink({
  account,
  change,
  signed,
  failed,
}: {
  account?: StremioAccount | null;
  signed: boolean;
  failed: boolean;
  change: (task: StremioTask, key?: string) => Promise<void>;
}) {
  const [ticket, setTicket] = useState<{
    link: string;
    code: string;
    qr: string;
  }>();
  const [attempt, retry] = useState(0);
  const [warning, warn] = useState("");
  const [busy, setBusy] = useState(false);
  async function run(task: StremioTask) {
    setBusy(true);
    warn("");
    try {
      await change(task);
    } catch {
      warn("Změnu se nepodařilo dokončit. Zkontrolujte připojení.");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    if (account || failed) return;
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
            if (connected) await change("connect", connected);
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
  }, [account, failed, attempt, change]);
  if (account || failed)
    return (
      <div className="stack">
        <h2>Účet Stremio</h2>
        {account && (
          <>
            <p>{account.name}</p>
            <strong>Tituly v knihovně · {account.library.length}</strong>
            <strong>
              Doplňky se streamy ·{" "}
              {account.addons.filter((a) => a.kind === "Streamy").length}
            </strong>
            {account.missing.length > 0 && (
              <p role="alert">
                Nepodařilo se načíst {account.missing.join(" a ")}.
              </p>
            )}
            <small>
              {account.device
                ? "Připojení je uložené v tomto prohlížeči na 30 dní."
                : "Připojení je uložené u vašeho účtu TeslOS."}
            </small>
            {account.device && signed && (
              <button
                disabled={busy}
                className="primary"
                onClick={() => run("save")}
              >
                Převést připojení k účtu TeslOS
              </button>
            )}
          </>
        )}
        {failed && (
          <p role="alert">
            Stremio neodpovědělo nebo platnost přihlášení vypršela. Zkuste
            obnovit účet, případně ho odpojte a znovu připojte.
          </p>
        )}
        {warning && <p role="alert">{warning}</p>}
        <button className="soft" disabled={busy} onClick={() => run("sync")}>
          <RefreshCw /> Obnovit knihovnu a doplňky
        </button>
        <button disabled={busy} onClick={() => run("disconnect")}>
          <Unlink />{" "}
          {account?.device || !signed
            ? "Odpojit na této obrazovce"
            : "Odpojit Stremio od účtu"}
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
            TeslOS načte knihovnu a doplňky. Připojení uloží šifrovaně{" "}
            {signed ? "k vašemu účtu TeslOS" : "na 30 dní do tohoto prohlížeče"}
            . Heslo zadáváte jen u Stremia.
          </small>
        </>
      ) : (
        <p>Čekám na kód ze Stremia…</p>
      )}
    </div>
  );
}
