"""Load a wallet's history into SQLite and a CSV: the slot, time, status, fee and SOL change of each transaction.
getSignaturesForAddress lists the wallet's transactions, newest first; getTransaction reads each one's fee and
balances. Each run adds what is new since the last run, oldest first and at most LIMIT of it, writes the CSV again
and exits. Run it again for more."""
import csv
import json
import os
import sqlite3
import sys
from datetime import datetime, timezone
from decimal import Decimal

from carbium import Carbium, CarbiumError

EXAMPLE_WALLET = "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9"
PAGE = 1000  # getSignaturesForAddress returns at most 1,000 signatures per call
MAX_PAGES = 5  # how far one run looks back for new signatures: 5,000
DATABASE, CSV = "history.db", "history.csv"
COLUMNS = ("wallet", "signature", "slot", "block_time", "status", "fee_lamports", "sol_change_lamports")


def load_dotenv(path: str = ".env") -> None:
    """Sets each NAME=value line of .env (git-ignored) that the environment leaves empty."""
    if os.path.exists(path):
        with open(path) as lines:
            for line in lines:
                name, sep, value = line.strip().partition("=")
                if sep and name.strip() and not name.startswith("#") and not os.environ.get(name.strip()):
                    os.environ[name.strip()] = value.strip().strip("'\"")


def new_signatures(carbium: Carbium, wallet: str, newest: str | None, limit: int) -> tuple[list[dict], int, bool]:
    """The signatures after `newest`, oldest first and at most `limit`; how many more wait; whether `newest` was reached.
    On the first run (no `newest`) the history starts with the latest `limit`."""
    if newest is None:
        return list(reversed(carbium.get_signatures_for_address(wallet, {"limit": min(limit, PAGE)}))), 0, True
    found, before = [], None
    for _ in range(MAX_PAGES):
        page = carbium.get_signatures_for_address(wallet, {"limit": PAGE, "until": newest, **({"before": before} if before else {})})
        found += page
        if len(page) < PAGE:
            return list(reversed(found))[:limit], max(0, len(found) - limit), True
        before = page[-1]["signature"]
    return list(reversed(found))[:limit], len(found) - limit, False


def row(wallet: str, entry: dict, tx: dict | None) -> tuple:
    """One history row. The wallet's SOL change comes from the balances at its place among the account keys."""
    fee = change = None
    if tx is not None:
        meta = tx["meta"]
        loaded = meta.get("loadedAddresses") or {}
        keys = tx["transaction"]["message"]["accountKeys"] + loaded.get("writable", []) + loaded.get("readonly", [])
        fee = meta["fee"]
        if wallet in keys:
            at = keys.index(wallet)
            change = meta["postBalances"][at] - meta["preBalances"][at]
    return (wallet, entry["signature"], entry["slot"], entry.get("blockTime"), "failed" if entry.get("err") else "ok", fee, change)


def write_csv(db: sqlite3.Connection, path: str) -> None:
    with open(path, "w", newline="") as file:
        out = csv.writer(file)
        out.writerow(("wallet", "signature", "slot", "time", "status", "fee_lamports", "sol_change"))
        for wallet, signature, slot, block_time, status, fee, change in db.execute(f"SELECT {', '.join(COLUMNS)} FROM history ORDER BY wallet, slot, rowid"):
            when = datetime.fromtimestamp(block_time, timezone.utc).isoformat() if block_time is not None else ""
            out.writerow((wallet, signature, slot, when, status, fee, "" if change is None else f"{Decimal(change).scaleb(-9):f}"))


def main() -> int:
    load_dotenv()
    api_key = os.environ.get("CARBIUM_KEY")
    if not api_key:
        print("set CARBIUM_KEY to your c_serv_ key", file=sys.stderr)
        return 2
    wallet = os.environ.get("WALLET") or EXAMPLE_WALLET
    limit = int(os.environ.get("LIMIT") or 10)

    db = sqlite3.connect(DATABASE)
    db.execute("CREATE TABLE IF NOT EXISTS history (wallet TEXT NOT NULL, signature TEXT NOT NULL, slot INTEGER NOT NULL, block_time INTEGER,"
               " status TEXT NOT NULL, fee_lamports INTEGER, sol_change_lamports INTEGER, PRIMARY KEY (wallet, signature))")
    last = db.execute("SELECT signature FROM history WHERE wallet = ? ORDER BY slot DESC, rowid DESC LIMIT 1", (wallet,)).fetchone()
    try:
        with Carbium(api_key) as carbium:
            entries, waiting, reached = new_signatures(carbium, wallet, last[0] if last else None, limit)
            for entry in entries:  # oldest first, so the newest stored row is where the next run starts
                tx = carbium.get_transaction(entry["signature"], {"maxSupportedTransactionVersion": 1})
                with db:
                    db.execute(f"INSERT OR IGNORE INTO history ({', '.join(COLUMNS)}) VALUES (?, ?, ?, ?, ?, ?, ?)", row(wallet, entry, tx))
    except CarbiumError as error:
        print(json.dumps({"status": error.http_status, "code": error.code, "message": error.message}), file=sys.stderr)
        return 1
    write_csv(db, CSV)
    rows = db.execute("SELECT count(*) FROM history WHERE wallet = ?", (wallet,)).fetchone()[0]
    # gap: more than MAX_PAGES pages came since the last run, so the rows between were skipped.
    print(json.dumps({"wallet": wallet, "added": len(entries), "waiting": waiting, "rows": rows, "gap": not reached, "database": DATABASE, "csv": CSV}))
    return 0


if __name__ == "__main__":
    sys.exit(main())
