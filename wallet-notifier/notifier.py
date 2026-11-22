"""Post one chat line for each transaction of the wallets you watch. One logsSubscribe with mentions per wallet says
when a transaction touches it; getBalance reads the balance it starts from; after a reconnect getSignaturesForAddress
fills in what came while the socket was away. With NOTIFY_URL set, each line goes to that Discord or Slack webhook;
without it, the line is printed. It runs until you stop it."""
import asyncio
import json
import os
import re
import sys
from decimal import Decimal
from urllib.parse import urlsplit

import httpx
from carbium import AsyncCarbium, CarbiumError, CarbiumSocket

EXAMPLE_WALLET = "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9"
MAX_WALLETS = 10  # the FREE plan holds 10 subscriptions per account
CONFIRMED = {"commitment": "confirmed"}


def load_dotenv(path: str = ".env") -> None:
    """Sets each NAME=value line of .env (git-ignored) that the environment leaves empty."""
    if os.path.exists(path):
        with open(path) as lines:
            for line in lines:
                name, sep, value = line.strip().partition("=")
                if sep and name.strip() and not name.startswith("#") and not os.environ.get(name.strip()):
                    os.environ[name.strip()] = value.strip().strip("'\"")


def chat_body(url: str, line: str) -> dict:
    """Discord takes {content}; Slack and most others take {text}."""
    return {"content": line} if re.search(r"(^|\.)discord(app)?\.com$", urlsplit(url).hostname or "") else {"text": line}


class Notifier:
    def __init__(self, wallets: list[str], carbium: AsyncCarbium, chat: httpx.AsyncClient, url: str | None) -> None:
        self.wallets, self.carbium, self.chat, self.url = wallets, carbium, chat, url
        self.seen: dict[str, None] = {}  # signatures already told, oldest first: a transaction of two wallets is told once
        self.last: dict[str, str] = {}  # each wallet's newest signature, where a backfill stops
        self.floor = dict.fromkeys(wallets, 0)  # each wallet's newest slot: a backfill takes nothing older
        self.mark: dict[str, tuple[str | None, int]] | None = None  # last and floor of each wallet when the socket dropped
        self.started = False  # the starting balances are read
        self.lines: asyncio.Queue[str] = asyncio.Queue()  # chat lines, sent in order by send()
        self.tasks: set[asyncio.Task] = set()

    def spawn(self, work) -> None:
        task = asyncio.get_running_loop().create_task(work)
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)

    def on_logs(self, wallet: str, note: dict) -> None:
        self.tell(wallet, note["context"]["slot"], note["value"]["signature"], note["value"]["err"])

    def tell(self, wallet: str, slot: int, signature: str, err: object) -> None:
        self.last[wallet], self.floor[wallet] = signature, max(self.floor[wallet], slot)
        if signature in self.seen:
            return
        self.seen[signature] = None
        if len(self.seen) > 10000:
            del self.seen[next(iter(self.seen))]
        line = f"{wallet[:4]}…{wallet[-4:]} {'failed' if err else 'ok'} at slot {slot}: https://solscan.io/tx/{signature}"
        if self.url:
            self.lines.put_nowait(line)
        else:
            print(line, flush=True)

    async def send(self) -> None:
        """The one sender: lines go out in order, one at a time. A 429 waits the Retry-After the chat sends, 5 tries."""
        while True:
            line = await self.lines.get()
            for tries_left in range(4, -1, -1):
                try:
                    answer = await self.chat.post(self.url, json=chat_body(self.url, line))
                except httpx.HTTPError as error:  # never the URL itself: it holds the chat webhook's token
                    print(f"the chat post failed: {type(error).__name__}", file=sys.stderr)
                    break
                if answer.status_code != 429:
                    if answer.status_code >= 300:
                        print(f"the chat webhook answered {answer.status_code}", file=sys.stderr)
                    break
                if not tries_left:
                    print("the chat webhook answered 429 five times: gave up on one line", file=sys.stderr)
                    break
                try:
                    wait = float(answer.headers.get("retry-after", "1"))  # Discord and Slack both send it
                except ValueError:
                    wait = 1.0
                await asyncio.sleep(min(max(wait, 0.0), 300.0))

    def on_state(self, state: str, info: object) -> None:
        if state == "backoff" and self.started and self.mark is None:  # no notification comes while the socket is away
            self.mark = {w: (self.last.get(w), self.floor[w]) for w in self.wallets}

    def on_reseed(self, info: dict) -> None:
        self.spawn(self.backfill())

    async def backfill(self) -> None:
        # From where each wallet stood when the socket dropped: a live transaction told since the reconnect has moved
        # self.last past the ones missed while away. self.seen drops the overlap.
        mark, self.mark = self.mark or {w: (self.last.get(w), self.floor[w]) for w in self.wallets}, None
        for wallet in self.wallets:
            last, floor = mark[wallet]
            config = {"limit": 100, **CONFIRMED, **({"until": last} if last else {})}
            try:
                entries = await self.carbium.get_signatures_for_address(wallet, config)
            except CarbiumError as error:
                print(json.dumps({"backfill": wallet, "status": error.http_status, "code": error.code, "message": error.message}), file=sys.stderr)
                continue
            for entry in reversed(entries):  # oldest first
                if entry["slot"] >= floor:
                    self.tell(wallet, entry["slot"], entry["signature"], entry["err"])


async def watch(api_key: str, wallets: list[str], url: str | None) -> None:
    fatal = asyncio.get_running_loop().create_future()
    on_fatal = lambda error: fatal.done() or fatal.set_result(error)
    on_error = lambda error: print(json.dumps({"refused": error.method, "code": error.code, "message": error.message}), file=sys.stderr)
    async with AsyncCarbium(api_key) as carbium, httpx.AsyncClient(timeout=10) as chat:
        notifier = Notifier(wallets, carbium, chat, url)
        if url:
            notifier.spawn(notifier.send())
        # The key travels in the x-api-key header of the handshake, never in the address.
        async with CarbiumSocket(api_key, on_reseed=notifier.on_reseed, on_fatal=on_fatal, on_error=on_error, on_state=notifier.on_state) as socket:
            subs = [socket.logs_subscribe({"mentions": [w]}, lambda note, w=w: notifier.on_logs(w, note), CONFIRMED) for w in wallets]
            await asyncio.gather(*(sub.ready for sub in subs))
            for wallet in wallets:
                balance = await carbium.get_balance(wallet, CONFIRMED)
                notifier.floor[wallet] = max(notifier.floor[wallet], balance["context"]["slot"])
                print(f"watching {wallet} {Decimal(balance['value']).scaleb(-9):f} SOL at slot {balance['context']['slot']}", flush=True)
            notifier.started = True
            raise await fatal  # until the socket gives up for good, for example on a revoked key


def main() -> int:
    load_dotenv()
    api_key = os.environ.get("CARBIUM_KEY")
    if not api_key:
        print("set CARBIUM_KEY to your c_serv_ key", file=sys.stderr)
        return 2
    wallets = [w.strip() for w in (os.environ.get("WATCH_ADDRESSES") or EXAMPLE_WALLET).split(",") if w.strip()]
    if not 1 <= len(wallets) <= MAX_WALLETS:
        print(f"set WATCH_ADDRESSES to 1 to {MAX_WALLETS} wallets, comma separated", file=sys.stderr)
        return 2
    try:
        asyncio.run(watch(api_key, wallets, os.environ.get("NOTIFY_URL") or None))
    except CarbiumError as error:
        print(json.dumps({"status": error.http_status, "code": error.code, "message": error.message}), file=sys.stderr)
        return 1
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
