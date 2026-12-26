"""Offline checks of wallet-notifier/notifier.py: a stand-in for the service plays payments, and the printed lines are read.
Usage: python scripts/test_wallet_notifier.py wallet-notifier   (needs that folder's requirements.txt installed)"""
import asyncio
import base64
import contextlib
import io
import sys

sys.path.insert(0, sys.argv[1])
import notifier as N

N.HOLD, N.LOOKS, N.AGAIN = 0.6, (0.02, 0.05, 0.05, 0.05, 0.05), (0.05, 0.05)  # seconds, so the whole run stays short
W, W2 = "5tzFkiKscXHK5ZXCGbXZxdw7gTjjD1mBwuoFbhUvuAi9", "HA7t8N44QvoyGyLMYH7NhgiNFeVeUsYQGhtGgMPoQmKa"
USDC, ODD = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v", "FakeUSDCmint1111111111111111111111111111111"
PLACES = {USDC: 6, ODD: 3, N.WRAPPED_SOL: 9}
USD = 1_000_000


def unbase58(text):
    number = 0
    for c in text:
        number = number * 58 + "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz".index(c)
    return number.to_bytes(32)


class Service:
    """The calls the notifier makes, over token accounts {account: [owner, mint, amount]} and the transactions played."""

    def __init__(self):
        self.slot, self.history, self.bodies, self.asked = 100, {}, {}, {}
        self.accounts = {"U": [W, USDC, 10 * USD], "O": [W, ODD, 0]}
        self.refuse = {}  # method: how many calls to refuse
        self.hidden = set()  # signatures the address index does not hold yet
        self.stale = []  # answers getTokenAccounts gives first
        self.before_answer = {}  # method: what happens once while the call is away

    def call(self, method):
        self.asked[method] = self.asked.get(method, 0) + 1
        if self.refuse.get(method, 0):
            self.refuse[method] -= 1
            raise N.CarbiumError("rate_limit", "made up", http_status=429)

    def meanwhile(self, method):
        if method in self.before_answer:
            self.before_answer.pop(method)()

    async def get_slot(self, config=None):
        self.call("getSlot")
        return self.slot

    async def get_balance(self, wallet, config=None):
        return {"context": {"slot": self.slot}, "value": 5_000_000_000}

    async def get_token_accounts(self, *, owner, limit, cursor=None):
        self.call("getTokenAccounts")
        if self.stale:
            return self.stale.pop(0)
        rows = [{"address": a, "mint": m, "amount": n} for a, (o, m, n) in self.accounts.items() if o == owner and n]
        first = int(cursor or 0)
        page = {"last_indexed_slot": self.slot, "token_accounts": rows[first:first + limit], "cursor": str(first + limit)}
        self.meanwhile("getTokenAccounts")
        return page

    async def get_signatures_for_address(self, address, config):
        self.call("getSignaturesForAddress")
        page = []
        for entry in reversed(self.history.get(address, [])):
            if entry["signature"] == config.get("until"):
                break
            if entry["signature"] not in self.hidden:
                page.append(entry)
        self.meanwhile("getSignaturesForAddress")
        return page[:config["limit"]]

    async def get_transaction(self, signature, config):
        self.call("getTransaction")
        return self.bodies.get(signature)

    def play(self, signature, *names, err=None, slot=None, **moves):
        """One transaction that names the wallets in names and moves the token accounts in moves (account=amount)."""
        self.slot = slot or self.slot + 1
        rows = lambda: [{"owner": o, "mint": m, "uiTokenAmount": {"amount": str(n), "decimals": PLACES[m]}} for o, m, n in (self.accounts[a] for a in moves)]
        before = rows()
        for account, amount in moves.items():
            self.accounts[account][2] += 0 if err else amount
        self.bodies[signature] = {"slot": self.slot, "meta": {"preTokenBalances": before, "postTokenBalances": rows()}}
        for address in (*names, *moves):
            self.history.setdefault(address, []).append({"signature": signature, "slot": self.slot, "err": err})

    def coin(self, account):
        """The account as programSubscribe sends it: its 165 bytes in base64."""
        owner, mint, amount = self.accounts[account]
        raw = unbase58(mint) + unbase58(owner) + amount.to_bytes(8, "little") + bytes(36) + b"\1" + bytes(56)
        data = {"lamports": 2039280, "data": [base64.b64encode(raw).decode(), "base64"], "owner": N.TOKEN_PROGRAMS[0], "space": 165}
        return {"context": {"slot": self.slot}, "value": {"pubkey": account, "account": data}}

    def logs(self, signature, err=None):
        return {"context": {"slot": self.slot}, "value": {"signature": signature, "err": err, "logs": []}}


async def run(story, wallets=(W,), started=True, setup=lambda s: None):
    s, out, err = Service(), io.StringIO(), io.StringIO()
    setup(s)
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        n = N.Notifier(list(wallets), s, None, None)
        n.spawn(n.send())
        if started:
            for w in wallets:
                n.start[w] = n.floor[w] = s.slot
                n.coins[w].update(await n.read_coins(w))
            n.spawn(n.look_up())
        await story(s, n)
        await quiet(n)
        for task in list(n.tasks):
            task.cancel()
    return out.getvalue().splitlines(), s, err.getvalue()


async def quiet(n):
    still = 0
    for _ in range(200):
        if still == 8:
            break
        await asyncio.sleep(0.05)
        still = 0 if n.lines.qsize() or n.due or len(n.tasks) > 2 else still + 1
    await asyncio.sleep(N.HOLD)


def line(what, slot, link, wallet=W):
    return f"{N.short(wallet)} {what} at slot {slot}: https://solscan.io/{link}"


STORIES = []


def story(name, want, **options):
    return lambda play: STORIES.append((name, want, play, options))


@story("a payment that names only the USDC account", [line("ok, +25 USDC", 101, "tx/P")])
async def _(s, n):
    s.play("P", U=25 * USD); n.on_coin(W, s.coin("U"))


@story("one that names the wallet too: one line, with the amount", [line("ok, +25 USDC", 101, "tx/P")])
async def _(s, n):
    s.play("P", W, U=25 * USD); n.on_logs(W, s.logs("P")); n.on_coin(W, s.coin("U"))


@story("a swap: both coins, an unnamed one by its mint", [line("ok, -5.5 USDC, +1,234,500 Fake…1111", 101, "tx/S")])
async def _(s, n):
    s.play("S", W, U=-5_500_000, O=1_234_500_000); n.on_logs(W, s.logs("S")); n.on_coin(W, s.coin("U")); n.on_coin(W, s.coin("O"))


@story("failed transactions: told when they name the wallet, silent when they name only the coin", [line("failed", 101, "tx/F"), line("ok, +1 USDC", 103, "tx/P")])
async def _(s, n):
    s.play("F", W, err={"x": 1}, U=USD); n.on_logs(W, s.logs("F", {"x": 1})); s.play("G", err={"x": 1}, U=USD); s.play("P", U=USD); n.on_coin(W, s.coin("U"))


@story("two payments in one slot: each with its own amount", [line("ok, +1 USDC", 101, "tx/A"), line("ok, +2 USDC", 101, "tx/B")])
async def _(s, n):
    s.play("A", U=USD); s.play("B", slot=101, U=2 * USD); n.on_coin(W, s.coin("U"))


@story("a second payment while the first is looked up", [line("ok, +1 USDC", 101, "tx/A"), line("ok, +2 USDC", 102, "tx/B")])
async def _(s, n):
    s.play("A", U=USD); n.on_coin(W, s.coin("U"))
    s.before_answer["getSignaturesForAddress"] = lambda: (s.play("B", U=2 * USD), n.on_coin(W, s.coin("U")))


@story("a failed transaction is never told as ok, also when none can be read", [line("ok", 102, "tx/P")])
async def _(s, n):
    s.refuse["getTransaction"] = 2; s.play("G", err={"x": 1}, U=USD); s.play("P", U=USD); n.on_coin(W, s.coin("U"))


@story("a notice that comes after its payment was told: no third line, no second read", [line("ok, +1 USDC", 101, "tx/A"), line("ok, +2 USDC", 101, "tx/B"), line("ok, +5 USDC", 102, "tx/C")], asked={"getTransaction": 3})
async def _(s, n):
    s.play("A", U=USD); first = s.coin("U"); s.play("B", slot=101, U=2 * USD); second = s.coin("U"); n.on_coin(W, first)
    await quiet(n); n.on_coin(W, second); s.play("C", U=5 * USD); n.on_coin(W, s.coin("U"))


@story("the address index is behind at first", [line("ok, +25 USDC", 101, "tx/P")])
async def _(s, n):
    s.play("P", U=25 * USD); s.hidden = {"P"}; n.on_coin(W, s.coin("U")); await asyncio.sleep(0.1); s.hidden = set()


@story("every look-up is refused: told once, with the account, and the next payment is told right", [line("ok", 101, "account/U"), line("ok, +2 USDC", 102, "tx/B")])
async def _(s, n):
    s.refuse["getSignaturesForAddress"] = 5; s.play("A", U=USD); n.on_coin(W, s.coin("U")); await quiet(n); s.play("B", U=2 * USD); n.on_coin(W, s.coin("U"))


@story("the index never shows the newest: the older one right, the newest with the account", [line("ok, +1 USDC", 101, "tx/A"), line("ok", 102, "account/U")])
async def _(s, n):
    s.hidden = {"B"}; s.play("A", U=USD); s.play("B", U=2 * USD); n.on_coin(W, s.coin("U"))


@story("a transaction that cannot be read: a line without an amount", [line("ok", 101, "tx/P")])
async def _(s, n):
    s.refuse["getTransaction"] = 1; s.play("P", U=USD); n.on_coin(W, s.coin("U"))


@story("a coin account opened after the start", [line("ok, +7 USDC", 101, "tx/P")])
async def _(s, n):
    s.accounts["N"] = [W, USDC, 0]; s.play("P", N=7 * USD); n.on_coin(W, s.coin("N"))


@story("a transfer of nothing says nothing and asks nothing", [], asked={"getSignaturesForAddress": 0})
async def _(s, n):
    s.play("Z", U=0); n.on_coin(W, s.coin("U"))


@story("wrapped SOL says nothing and asks nothing", [], asked={"getSignaturesForAddress": 0})
async def _(s, n):
    s.accounts["Q"] = [W, N.WRAPPED_SOL, 0]; s.play("S", Q=5); n.on_coin(W, s.coin("Q"))


@story("between two of your wallets: one line, the first one's own change", [line("ok, -1 USDC", 101, "tx/T")], wallets=(W, W2))
async def _(s, n):
    s.accounts["V"] = [W2, USDC, 0]; s.play("T", W, W2, U=-USD, V=USD)
    n.on_logs(W, s.logs("T")); n.on_logs(W2, s.logs("T")); n.on_coin(W2, s.coin("V")); n.on_coin(W, s.coin("U"))


@story("transactions from before the start stay out", [line("ok, +25 USDC", 101, "tx/P")])
async def _(s, n):
    s.history["U"] = [{"signature": "OLD", "slot": 50, "err": None}]; s.play("P", U=25 * USD); n.on_coin(W, s.coin("U"))


def away(n):
    n.on_state("backoff", None)


@story("away: what the wallet and its coins did meanwhile", sorted([line("ok, +1 USDC", 101, "tx/A"), line("ok, +2 USDC", 102, "tx/B"), line("ok", 103, "tx/X")]), sort=True)
async def _(s, n):
    away(n); s.play("A", U=USD); s.play("B", U=2 * USD); s.play("X", W); n.on_reseed({})


@story("away: a payment on each side of the reconnect while the coins are read", sorted([line("ok, +1 USDC", 101, "tx/A"), line("ok, +5 USDC", 102, "tx/B"), line("ok, +2 USDC", 103, "tx/C")]), sort=True)
async def _(s, n):
    away(n); s.play("A", U=USD)
    s.before_answer["getTokenAccounts"] = lambda: (s.play("B", U=5 * USD), n.on_coin(W, s.coin("U")))
    n.on_reseed({}); await quiet(n); s.play("C", U=2 * USD); n.on_coin(W, s.coin("U"))


@story("away: a coin emptied meanwhile, then paid into again", [line("ok, -10 USDC", 101, "tx/OUT"), line("ok, +4 USDC", 102, "tx/P")])
async def _(s, n):
    away(n); s.play("OUT", W, U=-10 * USD); n.on_reseed({}); await quiet(n); s.play("P", U=4 * USD); n.on_coin(W, s.coin("U"))


@story("away: the coin index is behind, then the read is refused once", [line("ok, +3 USDC", 101, "tx/A")])
async def _(s, n):
    s.stale = [{"last_indexed_slot": 100, "token_accounts": [{"address": "U", "mint": USDC, "amount": 10 * USD}]}]
    away(n); s.play("A", U=3 * USD); s.refuse["getTokenAccounts"] = 1; n.on_reseed({})


@story("away: the catch-up starts where the wallet stood at the drop", [line("ok", 101, "tx/W0"), line("ok", 103, "tx/W2"), line("ok", 102, "tx/W1")])
async def _(s, n):
    s.play("W0", W); n.on_logs(W, s.logs("W0")); away(n); s.play("W1", W); s.play("W2", W); n.on_logs(W, s.logs("W2")); n.on_reseed({})


@story("a first reconnect tells nothing older than the start", [])
async def _(s, n):
    s.history[W] = [{"signature": "OLD", "slot": 50, "err": None}]; away(n); n.on_reseed({})


@story("a drop while the start still reads tells nothing old", [], started=False)
async def _(s, n):
    s.history[W] = [{"signature": f"OLD{i}", "slot": i, "err": None} for i in range(30)]; away(n); n.on_reseed({})


def many(s):
    s.accounts = {**{f"C{i}": [W, ODD, 1] for i in range(1000)}, "U": [W, USDC, 10 * USD]}


@story("a wallet with more than a thousand coins is read to the end", [], setup=many, asked={"getTokenAccounts": 2, "getSignaturesForAddress": 0})
async def _(s, n):
    n.on_coin(W, s.coin("U"))


async def wiring():
    """watch() itself, with a stand-in socket: what it subscribes to, and that a notice reaches the right wallet."""
    service, subscribed, out, stop = Service(), [], io.StringIO(), []

    class Socket:
        def __init__(self, key, *, on_fatal, **callbacks): stop.append(on_fatal)
        async def __aenter__(self): return self
        async def __aexit__(self, *error): pass
        def add(self, *entry):
            subscribed.append(entry)
            ready = asyncio.get_running_loop().create_future(); ready.set_result(None)
            return type("Subscription", (), {"ready": ready})
        def logs_subscribe(self, filter, hear, config): return self.add("logs", filter, hear, config)
        def program_subscribe(self, program, hear, config): return self.add(program, config["filters"], hear, config)

    @contextlib.asynccontextmanager
    async def client(key):
        yield service
    N.CarbiumSocket, N.AsyncCarbium = Socket, client
    service.accounts["V"] = [W2, USDC, 0]
    with contextlib.redirect_stdout(out):
        task = asyncio.create_task(N.watch("key", [W, W2], None))
        await asyncio.sleep(0.1)
        service.play("P", V=3 * USD)
        next(hear for program, filters, hear, _ in subscribed if program == N.TOKEN_PROGRAMS[0] and filters[0]["memcmp"]["bytes"] == W2)(service.coin("V"))
        await asyncio.sleep(0.5)
        stop[0](RuntimeError("over"))
        with contextlib.suppress(RuntimeError):
            await task
    want = [("logs", {"mentions": [w]}) for w in (W, W2)] + [(p, [{"memcmp": {"offset": 32, "bytes": w}}]) for w in (W, W2) for p in N.TOKEN_PROGRAMS]
    check("the subscriptions of two wallets", [entry[:2] for entry in subscribed], want)
    check("all at confirmed, the accounts in base64", {(e[3]["commitment"], e[3].get("encoding")) for e in subscribed}, {("confirmed", None), ("confirmed", "base64")})
    check("a payment to the second wallet, through watch()", out.getvalue().splitlines()[2:], [line("ok, +3 USDC", 101, "tx/P", W2)])


failed = []


def check(name, got, want):
    print("PASS" if got == want else "FAIL", name, "" if got == want else f"\n   got  {got}\n   want {want}")
    if got != want:
        failed.append(name)


async def main():
    assert unbase58(N.WRAPPED_SOL) == N.WRAPPED_SOL_BYTES
    for name, want, play, options in STORIES:
        sort, asked = options.pop("sort", False), options.pop("asked", {})
        lines, service, errors = await run(play, **options)
        check(name, (sorted(lines) if sort else lines, {method: service.asked.get(method, 0) for method in asked}), (want, asked))
        if "Traceback" in errors:
            check(f"{name}: no crash", errors, "")
    await wiring()
    print(f"{len(failed)} failed" if failed else "all passed")
    return bool(failed)


sys.exit(asyncio.run(main()))
