"""Post one chat line for each transaction of the wallets you watch, and for each coin that comes in or goes out. One
logsSubscribe with mentions per wallet hears every transaction that names it. A payment in USDC often names only the
wallet's USDC account, so a programSubscribe on each token program, filtered by owner, hears those: the account's
getSignaturesForAddress gives the transaction, and getTransaction what it did to the wallet's coins. After a reconnect
getTokenAccounts shows which coins changed meanwhile. With NOTIFY_URL set, each line goes to that Discord or Slack
webhook; without it, the line is printed. It runs until you stop it."""
import asyncio
import base64
import json
import os
import re
import sys
import time
from decimal import Decimal
from urllib.parse import urlsplit

import httpx
from carbium import AsyncCarbium, CarbiumError, CarbiumSocket

EXAMPLE_WALLET = "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9"
MAX_WALLETS = 3  # three subscriptions each, and the FREE plan holds 10 per account
CONFIRMED = {"commitment": "confirmed"}
TOKEN_PROGRAMS = ("TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA", "TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb")
WRAPPED_SOL = "So11111111111111111111111111111111111111112"  # comes and goes inside swaps, which name the wallet anyway
WRAPPED_SOL_BYTES = bytes.fromhex("069b8857feab8184fb687f634618c035dac439dc1aeb3b5598a0f00000000001")
# Coins called by name. Every other coin shows its mint: anyone can call a coin USDC.
NAMED = {"EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v": "USDC", "Es9vMFrzaCERmJfrF4H2FYD4KCoNkY11McCe8BenwNYB": "USDT"}
HOLD = 3.0  # seconds a line waits for what its transaction did to the wallet's coins
LOOKS = (0.2, 0.5, 1, 2, 4)  # seconds before each look for a transaction: the index can be a moment behind the socket
AGAIN = (5, 30, 120)  # seconds before a failed catch-up is tried again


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


def short(address: str) -> str:
    return f"{address[:4]}…{address[-4:]}"


def complain(error: CarbiumError, **about: str) -> None:
    print(json.dumps({**about, "status": error.http_status, "code": error.code, "message": error.message}), file=sys.stderr)


class Notifier:
    def __init__(self, wallets: list[str], carbium: AsyncCarbium, chat: httpx.AsyncClient, url: str | None) -> None:
        self.wallets, self.carbium, self.chat, self.url = wallets, carbium, chat, url
        self.start: dict[str, int] = {}  # the slot each wallet is watched from: nothing older is told
        self.floor = dict.fromkeys(wallets, 0)  # each wallet's newest slot: a catch-up takes nothing older
        self.last: dict[str, str] = {}  # each wallet's newest signature, where a catch-up stops
        self.mark: dict[str, tuple] = {}  # both as they stood when the socket dropped, until the catch-up is done
        self.seen: dict[str, str | None] = {}  # each signature is told once: the wallet its line names, None once it is out
        self.effects: dict[str, str] = {}  # what a waiting line will say: "+25 USDC"
        self.lines: asyncio.Queue[tuple] = asyncio.Queue()  # for send(), in order: due, wallet, word, slot, link
        self.coins: dict[str, dict[str, int]] = {w: {} for w in wallets}  # each wallet's token accounts, as last heard
        self.changed: asyncio.Queue[str] = asyncio.Queue()  # token accounts for look_up()
        self.due: dict[str, tuple] = {}  # for each of them: wallet, slot, and whether the socket reported the change
        self.told: dict[str, int] = {}  # each token account's newest slot that was looked up
        self.tasks: set[asyncio.Task] = set()

    def spawn(self, work) -> None:
        task = asyncio.get_running_loop().create_task(work)
        self.tasks.add(task)
        task.add_done_callback(self.tasks.discard)

    def on_logs(self, wallet: str, note: dict) -> None:
        self.tell(wallet, note["context"]["slot"], note["value"]["signature"], note["value"]["err"])

    def tell(self, wallet: str, slot: int, signature: str, err: object) -> None:
        self.last[wallet], self.floor[wallet] = signature, max(self.floor[wallet], slot)
        self.queue(wallet, "failed" if err else "ok", slot, signature, 0 if err else HOLD)

    def queue(self, wallet: str, word: str, slot: int, signature: str, hold: float) -> None:
        if signature in self.seen:
            return
        self.seen[signature] = wallet
        if len(self.seen) > 10000:
            del self.seen[next(iter(self.seen))]
        self.lines.put_nowait((time.monotonic() + hold, wallet, word, slot, f"tx/{signature}"))

    def on_coin(self, wallet: str, note: dict) -> None:
        raw = base64.b64decode(note["value"]["account"]["data"][0])  # a token account: mint, owner, amount and more
        if raw[:32] != WRAPPED_SOL_BYTES:
            self.coin(wallet, note["value"]["pubkey"], int.from_bytes(raw[64:72], "little"), note["context"]["slot"], True)

    def coin(self, wallet: str, account: str, amount: int, slot: int, live: bool) -> None:
        if self.coins[wallet].get(account) == amount:  # written to, with nothing moved
            return
        self.coins[wallet][account] = amount
        if account not in self.due:
            self.changed.put_nowait(account)
        self.due[account] = (wallet, slot, live)

    async def look_up(self) -> None:
        """Finds the transactions behind each change, one account at a time: a busy wallet waits, it never floods."""
        while True:
            account = await self.changed.get()
            wallet, slot, live = self.due.pop(account)  # from here on a new change is a look-up of its own
            after, answered, reached, new = self.told.get(account, self.start[wallet] + 1), False, False, []
            for pause in LOOKS:
                await asyncio.sleep(pause)
                try:
                    page = await self.carbium.get_signatures_for_address(account, {"limit": 100, **CONFIRMED})
                except CarbiumError as error:
                    complain(error, look_up=account)
                    continue
                answered, reached = True, bool(page) and page[0]["slot"] >= slot
                new = [e for e in page if e["slot"] >= after and not e["err"] and self.seen.get(e["signature"], wallet)]
                if reached or (new and not live):
                    break
            for entry in reversed(new):  # oldest first
                await self.explain(wallet, entry["slot"], entry["signature"])
            if reached or (answered and not live):
                self.told[account] = max(after, page[0]["slot"] if page else 0)
            else:  # told with the account in place of the transaction, and not again when the transaction shows up
                self.told[account] = max(after, slot + 1)
                self.lines.put_nowait((0.0, wallet, "ok", slot, f"account/{account}"))

    async def explain(self, wallet: str, slot: int, signature: str) -> None:
        """Tells a transaction with what it did to the wallet's coins, read from the balances the transaction carries."""
        wallet = self.seen.get(signature, wallet)
        if signature in self.effects:  # another of its coins was here first
            return
        change, decimals = {}, {}
        try:
            async with asyncio.timeout(HOLD):
                found = await self.carbium.get_transaction(signature, {"encoding": "json", "maxSupportedTransactionVersion": 1, **CONFIRMED})
            for side, sign in (("preTokenBalances", -1), ("postTokenBalances", 1)):
                for row in found["meta"][side]:
                    if row.get("owner") == wallet and row["mint"] != WRAPPED_SOL:
                        change[row["mint"]] = change.get(row["mint"], 0) + sign * int(row["uiTokenAmount"]["amount"])
                        decimals[row["mint"]] = row["uiTokenAmount"]["decimals"]
        except (CarbiumError, TimeoutError, TypeError):  # refused, too slow, or not there yet: a line without amounts
            return self.queue(wallet, "ok", slot, signature, 0)
        moved = [(Decimal(n).scaleb(-decimals[mint]).normalize(), NAMED.get(mint) or short(mint)) for mint, n in change.items() if n]
        if moved and self.seen.get(signature, wallet):
            self.effects[signature] = ", ".join(f"{amount:+,f} {name}" for amount, name in moved)
            self.queue(wallet, "ok", slot, signature, 0)

    async def read_coins(self, wallet: str, since: int = 0) -> dict[str, int]:
        """The amount in each of the wallet's token accounts, from an index that has reached the slot since."""
        coins, cursor, waits = {}, None, 0
        while True:
            page = await self.carbium.get_token_accounts(owner=wallet, limit=1000, cursor=cursor)
            if page["last_indexed_slot"] < since:
                waits += 1
                if waits > 60:
                    raise CarbiumError("upstream", "the coin index did not catch up in a minute")
                await asyncio.sleep(1)
                continue
            coins.update((row["address"], row["amount"]) for row in page["token_accounts"] if row["mint"] != WRAPPED_SOL)
            cursor = page.get("cursor")
            if len(page["token_accounts"]) < 1000:
                return coins

    async def send(self) -> None:
        """The one sender: lines go out in order, one at a time. A 429 waits the Retry-After the chat sends, 5 tries."""
        while True:
            due, wallet, word, slot, link = await self.lines.get()
            await asyncio.sleep(max(0.0, due - time.monotonic()))
            signature = link.partition("/")[2]
            if signature in self.seen:
                self.seen[signature] = None
            what = ", ".join(filter(None, (word, self.effects.pop(signature, None))))
            line = f"{short(wallet)} {what} at slot {slot}: https://solscan.io/{link}"
            if not self.url:
                print(line, flush=True)
                continue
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
        if state == "backoff":  # no notification comes while the socket is away
            for wallet in self.start:
                self.mark.setdefault(wallet, (self.last.get(wallet), self.floor[wallet]))

    def on_reseed(self, info: dict) -> None:
        for wallet in self.start:
            self.spawn(self.catch_up(wallet))

    async def catch_up(self, wallet: str) -> None:
        """Tells what the wallet did, and which of its coins changed, while the socket was away. It starts from where the
        wallet stood at the drop: a line told since the reconnect is newer than the ones missed. self.seen drops the overlap."""
        last, floor = self.mark.setdefault(wallet, (self.last.get(wallet), self.floor[wallet]))
        for pause in (*AGAIN, None):
            try:
                now = await self.carbium.get_slot(CONFIRMED)
                config = {"limit": 100, **CONFIRMED, **({"until": last} if last else {})}
                for entry in reversed(await self.carbium.get_signatures_for_address(wallet, config)):  # oldest first
                    if entry["slot"] >= floor:
                        self.tell(wallet, entry["slot"], entry["signature"], entry["err"])
                coins = await self.read_coins(wallet, now)
                break
            except CarbiumError as error:
                complain(error, catch_up=wallet)
                if pause is None:
                    return  # the mark stays: the next reconnect starts from it
                await asyncio.sleep(pause)
        self.mark.pop(wallet, None)
        for account in self.coins[wallet].keys() | coins.keys():  # an account that is gone holds nothing
            if coins.get(account, 0) != self.coins[wallet].get(account, 0):
                self.coin(wallet, account, coins.get(account, 0), now, False)


async def watch(api_key: str, wallets: list[str], url: str | None) -> None:
    fatal = asyncio.get_running_loop().create_future()
    on_fatal = lambda error: fatal.done() or fatal.set_result(error)
    on_error = lambda error: print(json.dumps({"refused": error.method, "code": error.code, "message": error.message}), file=sys.stderr)
    async with AsyncCarbium(api_key) as carbium, httpx.AsyncClient(timeout=10) as chat:
        notifier = Notifier(wallets, carbium, chat, url)
        notifier.spawn(notifier.send())
        # The key travels in the x-api-key header of the handshake, never in the address.
        async with CarbiumSocket(api_key, on_reseed=notifier.on_reseed, on_fatal=on_fatal, on_error=on_error, on_state=notifier.on_state) as socket:
            subs = [socket.logs_subscribe({"mentions": [w]}, lambda note, w=w: notifier.on_logs(w, note), CONFIRMED) for w in wallets]
            for w in wallets:  # a token account holds its owner at byte 32, in both programs
                config = {**CONFIRMED, "encoding": "base64", "filters": [{"memcmp": {"offset": 32, "bytes": w}}]}
                subs += [socket.program_subscribe(program, lambda note, w=w: notifier.on_coin(w, note), config) for program in TOKEN_PROGRAMS]
            await asyncio.gather(*(sub.ready for sub in subs))
            for wallet in wallets:
                balance = await carbium.get_balance(wallet, CONFIRMED)
                notifier.start[wallet] = slot = balance["context"]["slot"]
                notifier.floor[wallet] = max(notifier.floor[wallet], slot)
                print(f"watching {wallet} {Decimal(balance['value']).scaleb(-9):f} SOL at slot {slot}", flush=True)
            for wallet in wallets:
                for account, amount in (await notifier.read_coins(wallet)).items():
                    notifier.coins[wallet].setdefault(account, amount)
            notifier.spawn(notifier.look_up())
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
        complain(error)
        return 1
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
