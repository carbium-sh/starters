#!/usr/bin/env bash
# Proves one starter the way a user meets it, in fresh capped containers from the image its starter.json names:
#   install   the starter's install commands, nothing in it edited;
#   keyless   its run commands with no key: the documented refusal (keyless.match) and exit code (keyless.exit);
#             a server (starter.json "request": a path) runs with PORT=3000 and is asked GET <path> once it
#             answers, and then stopped: its HTTP status is checked against keyless.status and keyed.status instead;
#   planted   the same with made-up values, built at run time, for each key and secret starter.json lists (names
#             ending _KEY or _SECRET), handed over in an env file: none is ever printed, a made-up CARBIUM_KEY is
#             refused by the door, and a starter with no service key shows keyed.match with them;
#   delivery  for a webhook receiver (starter.json "deliver": path, match, refused): it runs with the made-up secret,
#             and scripts/probe.mjs POSTs one Standard Webhooks delivery it signs itself, then the same delivery with
#             one byte changed: 200 and a log line matching deliver.match, then 401 and one matching deliver.refused;
#   keyed     only when each of those names is set in the caller's environment (handed to docker by name, never
#             printed): the first line that proves a real answer (keyed.match); a long-running starter is stopped
#             once it shows;
#   no-key    a copy with .env and .env.local made from .env.example holding the made-up values: git add -A stages
#             neither, and no staged file holds a value.
# Sidecars named in starter.json (postgres) run on a per-run network; the legs get DATABASE_URL for it.
# Prints PASS, FAIL or SKIP per leg, exits 1 on any FAIL, and removes its containers, image and network.
#
# Usage: scripts/prove.sh <starter> [--packages local|registry] [--door live|standin] [--create]
#   --packages local  installs the builds in $LOCAL_PACKAGES through each tool's own setting, never by editing the
#                     starter: carbium-sdk-*.tgz with npm install --no-save before the starter's install,
#                     carbium-*.whl through PIP_FIND_LINKS, carbium-rs/ through a cargo [patch], and carbium-go/
#                     through a replace in a copy of go.mod read with GOFLAGS=-modfile (go mod tidy reads no go.work);
#                     the cargo and go files sit in the folder above the starter. Default: registry.
#   --door standin    the legs run on an internal network where scripts/standin.mjs answers for Carbium's hosts and
#                     refuses every key; the planted leg must reach it. Default: live, services.carbium.sh.
#   --create          proves the scaffold create-carbium-app makes from its packed tarball, in place of the folder.
# Needs bash, git, node, openssl and docker. Where docker has no address pool left, PROVE_SUBNET names a free private
# subnet for the run's one network.
set -euo pipefail

usage() { sed -n '2,/^set -euo/p' "$0" | sed '$d; s/^# \{0,1\}//' >&2; exit 2; }
starter='' packages=registry door=live create=''
while [ "$#" -gt 0 ]; do
  case "$1" in
    --packages) packages=${2:-}; shift 2 || usage ;;
    --door) door=${2:-}; shift 2 || usage ;;
    --create) create=1; shift ;;
    -h | --help | -*) usage ;;
    *) [ -z "$starter" ] || usage; starter=$1; shift ;;
  esac
done
here=$(cd "$(dirname "$0")" && pwd)
repo=$(git -C "$here" rev-parse --show-toplevel)
spec="$repo/$starter/starter.json"
if [ -z "$starter" ] || [ ! -f "$spec" ]; then echo "prove: no starter.json in ./$starter" >&2; usage; fi
case "$packages:$door" in local:live | local:standin | registry:live | registry:standin) ;; *) usage ;; esac
if [ "$packages" = local ]; then
  [ -d "${LOCAL_PACKAGES:-}" ] || { echo "prove: --packages local needs LOCAL_PACKAGES, a folder of local builds" >&2; exit 2; }
  LOCAL_PACKAGES=$(cd "$LOCAL_PACKAGES" && pwd)
fi

# One field of starter.json; a list comes back joined with $2 (default: one per line).
get() { node -e 'const v = process.argv[2].split(".").reduce((o, k) => o?.[k], JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")))
  if (v !== undefined && v !== null) console.log(Array.isArray(v) ? v.join(process.argv[3] ?? "\n") : String(v))' "$spec" "$@"; }
# A starter.json regex (JavaScript, multiline) against a file; firstmatch also prints what it matched.
firstmatch() { node -e 'const m = require("fs").readFileSync(process.argv[2], "utf8").match(new RegExp(process.argv[1], "m"))
  if (m) console.log(m[0].slice(0, 120)); process.exit(m ? 0 : 1)' "$1" "$2"; }
matches() { firstmatch "$@" >/dev/null; }
image=$(get image) language=$(get language) install=$(get install ' && ') runcmd=$(get run ' && ')
keyless_match=$(get keyless.match) keyed_match=$(get keyed.match) long=$(get long_running) request=$(get request)
unit='exit'; [ -z "$request" ] || unit='HTTP'
keyless_want=$(get "keyless.$([ "$unit" = HTTP ] && echo status || echo exit)") keyed_status=$(get keyed.status)
deliver=$(get deliver.path) deliver_match=$(get deliver.match) deliver_refused=$(get deliver.refused)
for field in image language install runcmd keyless_want keyless_match keyed_match; do
  [ -n "${!field}" ] || { echo "prove: $spec has no ${field/_/.}" >&2; exit 2; }
done

prefix="${PROVE_PREFIX:-prove}-$starter-$$"
img="$prefix:installed" legnet=bridge
run=$(mktemp -d "${RUNNER_TEMP:-${TMPDIR:-/tmp}}/prove-$starter.XXXXXX")
cleanup() {
  for c in scaffold install standin postgres keyless{,-get} planted{,-get} delivery{,-get} keyed{,-get}; do docker rm -f "$prefix-$c" >/dev/null 2>&1 || true; done
  docker image rm -f "$img" >/dev/null 2>&1 || true
  docker network rm "$prefix" >/dev/null 2>&1 || true
  case "$run" in */prove-"$starter".*) rm -rf "$run" ;; esac
}
trap cleanup EXIT
failed=0
say() { printf '%-4s %s\n' "$1" "$2"; [ "$1" != FAIL ] || failed=1; }
# Every made-up value and every key or secret of the caller's: never shown, and a leg that prints one fails.
masks=()
mask() { local t=$1 m; for m in "${masks[@]}"; do t=${t//"$m"/[key]}; done; printf '%s\n' "$t"; }
printed() { local m all; all=$(<"$1"); for m in "${masks[@]}"; do [[ $all != *"$m"* ]] || return 0; done; return 1; }
tailof() { mask "$(tail -n "${2:-12}" "$1")" | sed 's/^/     | /'; }
# One line that says what a leg answered: a server's body, else the last line printed.
gist() {
  local t; if [ -n "$request" ]; then t=$(sed -n 2p "$run/$1-get.out"); else t=$(grep -v '^[[:space:]]*$' "$run/$1.out" | tail -n 1); fi
  t=$(mask "$t"); printf '%s' "${t:0:110}"
}
caps=(--memory=2g --cpus=2 --pids-limit=512)
# leg <name> <seconds> <stop regex or ''> <docker command...>: sets code to the exit status, 'stopped' or 'timeout'.
leg() {
  local name=$1 limit=$2 stop=$3 pid start=$SECONDS; shift 3
  "$@" >"$run/$name.out" 2>&1 &
  pid=$! code=
  while kill -0 "$pid" 2>/dev/null; do
    if [ -n "$stop" ] && matches "$stop" "$run/$name.out"; then code=stopped
    elif (( SECONDS - start >= limit )); then code=timeout
    else sleep 1; continue; fi
    docker kill "$prefix-$name" >/dev/null 2>&1 || true; wait "$pid" || true; return
  done
  if wait "$pid"; then code=0; else code=$?; fi
}

rand() { od -An -N8 -tx1 /dev/urandom | tr -d ' \n'; }
planted="c_serv_"; planted="${planted}PLANTED$(rand)"
export STANDIN_PLANTED=$planted
: >"$run/planted.env"; chmod 600 "$run/planted.env"
declare -A plantof=()
plantargs=(--env-file "$run/planted.env") secrets=() service='' secret_name=''
while IFS= read -r name; do
  case "$name" in
    CARBIUM_KEY) value=$planted service=1 ;;
    *ACCOUNT_KEY) value="c_acct_"; value="${value}PLANTED$(rand)" ;;
    *_KEY) value=$planted ;;
    *_SECRET) value="whsec_$(head -c 24 /dev/urandom | base64)" secret_name=${secret_name:-$name} ;;
    *) continue ;;
  esac
  plantof[$name]=$value secrets+=("$name") masks+=("$value")
  printf '%s=%s\n' "$name" "$value" >>"$run/planted.env"
  [ -z "${!name:-}" ] || masks+=("${!name}")
done < <(get env)

# The project as a user gets it, one folder below /work so the package settings for local builds stay outside it.
app=$starter
mkdir -p "$run/work" "$run/pkg"
# The helper image (the scaffold, the stand-in, scripts/probe.mjs) is fetched here: a pull inside a leg writes its
# progress into the output that leg is read from.
docker image inspect node:24-slim >/dev/null 2>&1 || docker pull -q node:24-slim >/dev/null || { echo 'prove: docker pull node:24-slim failed' >&2; exit 2; }
if [ -n "$create" ]; then
  app=my-app
  if ! (cd "$repo/create-carbium-app" && npm pack --silent --pack-destination "$run/pkg") >"$run/pack.out" 2>&1; then
    say FAIL "create: npm pack"; tailof "$run/pack.out"; exit 1
  fi
  tgz=$(cd "$run/pkg" && ls create-carbium-app-*.tgz)
  docker run --rm --name "$prefix-scaffold" "${caps[@]}" --network none --user "$(id -u):$(id -g)" -e HOME=/tmp \
    -e STARTER="$starter" -e TGZ="/pkg/$tgz" -v "$run/pkg:/pkg:ro" -v "$run/work:/work" -w /work node:24-slim sh -c \
    'npm exec --yes --offline --package="$TGZ" -- create-carbium-app my-app --template "$STARTER" </dev/null' \
    >"$run/scaffold.out" 2>&1 || { say FAIL "create: the scaffold"; tailof "$run/scaffold.out"; exit 1; }
  say PASS "create: npm exec $tgz scaffolded my-app with no network"
else
  git -C "$repo" ls-files -z -- "$starter/" | tar -C "$repo" --null -T - -cf - | tar -C "$run/work" -xf -
fi

pkgargs=() pre=''
if [ "$packages" = local ]; then
  pkgargs=(-v "$LOCAL_PACKAGES:/pkgs:ro")
  case "$language" in
    node) pre='npm install --no-save --no-audit --no-fund /pkgs/carbium-sdk-*.tgz && ' ;;
    python) pkgargs+=(-e PIP_FIND_LINKS=/pkgs -e UV_FIND_LINKS=/pkgs) ;;
    rust) mkdir -p "$run/work/.cargo"; printf '[patch.crates-io]\ncarbium = { path = "/pkgs/carbium-rs" }\n' >"$run/work/.cargo/config.toml" ;;
    # go mod tidy reads no go.work, so the replace sits in a copy of go.mod above the starter, used through -modfile.
    go) pre='cp go.mod /work/local.mod && GOFLAGS= go mod edit -replace=github.com/carbium-sh/carbium-go=/pkgs/carbium-go /work/local.mod && '
        pkgargs+=(-e GOFLAGS=-modfile=/work/local.mod) ;;
  esac
fi

# install: in a container that never sees a key; the legs then run from its committed filesystem.
docker create --name "$prefix-install" "${caps[@]}" --network bridge "${pkgargs[@]}" -w "/work/$app" "$image" \
  sh -c "$pre$install" >/dev/null
docker cp -q "$run/work/." "$prefix-install:/work"
leg install 1800 '' docker start -a "$prefix-install"
if [ "$code" = 0 ]; then
  say PASS "install: $install"
  docker commit "$prefix-install" "$img" >/dev/null
else
  say FAIL "install ($code): $install"; tailof "$run/install.out" 25
fi
docker rm -f "$prefix-install" >/dev/null

# The legs' own network: internal under the stand-in, so nothing else is reachable; else only when a sidecar needs one.
legargs=()
if [ "$failed" = 0 ] && { [ "$door" = standin ] || [ -n "$(get sidecars)$request$deliver" ]; }; then
  legnet=$prefix
  docker network create ${PROVE_SUBNET:+--subnet "$PROVE_SUBNET"} "$([ "$door" = standin ] && echo --internal || echo --driver=bridge)" "$legnet" >/dev/null
fi
if [ "$door" = standin ] && [ "$failed" = 0 ]; then
  pki=$run/pki; mkdir -p "$pki"; ec=(-newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes)
  openssl req -x509 "${ec[@]}" -days 1 -subj '/CN=prove stand-in authority' -addext basicConstraints=critical,CA:TRUE \
    -addext keyUsage=critical,keyCertSign,cRLSign -keyout "$pki/ca-key.pem" -out "$pki/ca.pem" 2>/dev/null
  openssl req "${ec[@]}" -subj /CN=services.carbium.sh -keyout "$pki/leaf-key.pem" -out "$pki/leaf.csr" 2>/dev/null
  printf '%s\n' 'subjectAltName=DNS:services.carbium.sh,DNS:carbium.sh,DNS:tokens.carbium.io,DNS:dex.carbium.io' \
    'basicConstraints=critical,CA:FALSE' 'keyUsage=critical,digitalSignature' 'extendedKeyUsage=serverAuth' \
    'subjectKeyIdentifier=hash' 'authorityKeyIdentifier=keyid' >"$pki/leaf.ext"
  openssl x509 -req -in "$pki/leaf.csr" -CA "$pki/ca.pem" -CAkey "$pki/ca-key.pem" -CAcreateserial -days 1 -extfile "$pki/leaf.ext" -out "$pki/leaf.pem" 2>/dev/null
  chmod a+r "$pki"/*.pem
  docker run -d --name "$prefix-standin" --network "$legnet" --memory=256m --cpus=1 --pids-limit=64 -e STANDIN_PLANTED \
    --network-alias services.carbium.sh --network-alias carbium.sh --network-alias tokens.carbium.io --network-alias dex.carbium.io \
    -v "$pki:/pki:ro" -v "$here/standin.mjs:/standin.mjs:ro" node:24-slim node /standin.mjs >/dev/null
  for _ in $(seq 30); do docker logs "$prefix-standin" 2>&1 | grep -q 'stand-in on 443 and 9443' && break; sleep 1; done
  legargs=(-v "$pki/ca.pem:/pki/ca.pem:ro" -e NODE_EXTRA_CA_CERTS=/pki/ca.pem -e SSL_CERT_FILE=/pki/ca.pem)
fi
while IFS= read -r sidecar; do
  if [ -z "$sidecar" ] || [ "$failed" != 0 ]; then continue; fi
  case "$sidecar" in
    postgres)
      docker run -d --name "$prefix-postgres" --network "$legnet" --network-alias postgres --memory=1g --cpus=1 \
        --pids-limit=256 -e POSTGRES_HOST_AUTH_METHOD=trust postgres:18 >/dev/null
      for _ in $(seq 60); do docker exec "$prefix-postgres" pg_isready -q -h 127.0.0.1 -U postgres 2>/dev/null && break; sleep 1; done
      legargs+=(-e DATABASE_URL=postgres://postgres@postgres:5432/postgres) ;;
    *) say FAIL "sidecar $sidecar: prove.sh knows only postgres" ;;
  esac
done < <(get sidecars)

# runleg <name> <seconds> <stop regex or ''> [docker run options]: the run commands in a fresh container from the install.
runleg() {
  local name=$1 limit=$2 stop=$3 server path=$request probe=get; shift 3
  [ "$name" != delivery ] || path=$deliver probe=deliver
  local cmd=(docker run --rm --name "$prefix-$name" "${caps[@]}" --network "$legnet" "${pkgargs[@]}" "${legargs[@]}" "$@" "$img" sh -c "$runcmd")
  if [ -z "$path" ]; then leg "$name" "$limit" "$stop" "${cmd[@]}"; return; fi
  # A server: scripts/probe.mjs calls it from a container beside it once it answers, then it is stopped.
  "${cmd[@]:0:2}" -e PORT=3000 "${cmd[@]:2}" >"$run/$name.server" 2>&1 &
  server=$!
  leg "$name-get" "$limit" '' docker run --rm --name "$prefix-$name-get" --network "$legnet" --memory=256m --cpus=1 --pids-limit=64 \
    -e URL="http://$prefix-$name:3000$path" -e PROBE="$probe" -e SECRET_NAME="$secret_name" "${plantargs[@]}" \
    -v "$here/probe.mjs:/probe.mjs:ro" node:24-slim node /probe.mjs
  # A receiver answers first and logs after: give its lines a moment to land.
  if [ "$probe" = deliver ]; then
    for _ in $(seq 10); do matches "$deliver_match" "$run/$name.server" && matches "$deliver_refused" "$run/$name.server" && break; sleep 1; done
  fi
  docker kill "$prefix-$name" >/dev/null 2>&1 || true; wait "$server" || true
  cat "$run/$name-get.out" "$run/$name.server" >"$run/$name.out"
  if [ "$code" = 0 ]; then code=$(sed -n '1s/^HTTP //p' "$run/$name-get.out"); else code="no answer ($code)"; fi
}
if [ "$failed" = 0 ]; then
  runleg keyless 120 ''
  if [ "$code" = "$keyless_want" ] && matches "$keyless_match" "$run/keyless.out"; then say PASS "keyless: $unit $code: $(gist keyless)"
  else say FAIL "keyless: $code (want $keyless_want), /$keyless_match/ $(matches "$keyless_match" "$run/keyless.out" && echo seen || echo 'not seen')"; tailof "$run/keyless.out"; fi

  # Without a service key nothing remote can refuse: a long-running starter is stopped once it is up.
  runleg planted 120 "$([ -z "$service" ] && [ "$long" = true ] && printf '%s' "$keyed_match")" "${plantargs[@]}"
  why=''
  if printed "$run/planted.out"; then why='a made-up value was printed'
  elif [ -z "$service" ]; then
    [ "$code" = stopped ] || { [ "$long" != true ] && [ "$code" = 0 ] && matches "$keyed_match" "$run/planted.out"; } \
      || why="$code: keyed.match never showed with the made-up values"
  elif ! [[ $code =~ ^[0-9]+$ ]] || [ "$code" = 0 ] || [[ -n $request && $code == 2?? ]]; then why="$code: the made-up key was not refused"
  elif matches "$keyed_match" "$run/planted.out"; then why='a made-up key got a real answer'
  elif [ "$door" = standin ] && ! docker logs "$prefix-standin" 2>&1 | grep -q 'the planted key'; then why='the call never reached the stand-in with the key'
  fi
  if [ -n "$why" ]; then say FAIL "planted: $why"; tailof "$run/planted.out"
  elif [ -n "$service" ]; then say PASS "planted: refused, $unit $code, never printed: $(gist planted)"
  else say PASS "planted: up with made-up ${secrets[*]:-values}, never printed: $(firstmatch "$keyed_match" "$run/planted.out")"; fi

  if [ -n "$deliver" ]; then
    why=''
    if [ -z "$secret_name" ]; then why='starter.json env names no _SECRET to sign with'
    else
      runleg delivery 120 '' "${plantargs[@]}"
      good=$(sed -n '1s/^HTTP //p' "$run/delivery-get.out"); bad=$(sed -n '2s/^HTTP \([0-9]*\) .*/\1/p' "$run/delivery-get.out")
      if printed "$run/delivery.out"; then why='a made-up value was printed'
      elif [ "$good" != 200 ]; then why="the signed delivery got ${good:-no answer}, want HTTP 200"
      elif [ "$bad" != 401 ]; then why="the delivery with one byte changed got ${bad:-no answer}, want HTTP 401"
      elif ! matches "$deliver_match" "$run/delivery.server"; then why="no /$deliver_match/ line for the signed delivery"
      elif ! matches "$deliver_refused" "$run/delivery.server"; then why="no /$deliver_refused/ line for the changed one"
      fi
    fi
    if [ -z "$why" ]; then say PASS "delivery: signed 200, one byte changed 401: $(firstmatch "$deliver_refused" "$run/delivery.server")"
    else say FAIL "delivery: $why"; tailof "$run/delivery.out"; fi
  fi

  missing=''
  for name in "${secrets[@]}"; do [ -n "${!name:-}" ] || missing+=" $name"; done
  if [ -n "$missing" ]; then say SKIP "keyed:$missing not set"
  elif [ "$door" = standin ] && [ -n "$service" ]; then say SKIP "keyed: the stand-in refuses every key"
  else
    keyargs=()
    while IFS= read -r name; do [ -n "$name" ] && [ -n "${!name:-}" ] && keyargs+=(-e "$name"); done < <(get env)
    runleg keyed 180 "$([ "$long" = true ] && printf '%s' "$keyed_match")" "${keyargs[@]}"
    why=
    if printed "$run/keyed.out"; then why='a key was printed'
    elif ! matches "$keyed_match" "$run/keyed.out"; then why="$code, /$keyed_match/ not seen"
    elif [ -n "$request" ] && [ "$code" != "$keyed_status" ]; then why="HTTP $code, want $keyed_status"
    elif [ -z "$request" ] && [ "$long" != true ] && [ "$code" != 0 ]; then why="exit $code after the answer"
    fi
    if [ -z "$why" ]; then say PASS "keyed: $(firstmatch "$keyed_match" "$run/keyed.out")$([ "$code" = stopped ] && echo ' (stopped once seen)')"
    else say FAIL "keyed: $why"; tailof "$run/keyed.out"; fi
  fi
fi

# no-key: git with this machine's own settings and global ignores turned off.
nk=$run/nokey
cp -a "$run/work/$app" "$nk"
if [ ! -f "$nk/.env.example" ]; then say FAIL "no-key: no .env.example"
else
  while IFS= read -r line || [ -n "$line" ]; do
    if [[ $line =~ ^([A-Za-z_][A-Za-z0-9_]*)=$ ]]; then printf '%s%s\n' "$line" "${plantof[${BASH_REMATCH[1]}]:-$planted}"; else printf '%s\n' "$line"; fi
  done <"$nk/.env.example" >"$nk/.env"
  cp "$nk/.env" "$nk/.env.local"
  g() { GIT_CONFIG_GLOBAL=/dev/null GIT_CONFIG_NOSYSTEM=1 XDG_CONFIG_HOME="$run/none" git -C "$nk" -c core.excludesFile="$run/none" "$@"; }
  g init -q && g add -A
  staged=$(g diff --cached --name-only | grep -E '(^|/)\.env' | grep -vE '(^|/)\.env\.example$' | tr '\n' ' ' || true)
  values=(-e "$planted"); for v in "${plantof[@]}"; do values+=(-e "$v"); done
  if cmp -s "$nk/.env" "$nk/.env.example"; then say FAIL "no-key: .env.example has no empty NAME= line to plant a value in"
  elif [ -n "$staged" ]; then say FAIL "no-key: git add -A stages $staged"
  elif g grep --cached -q -F "${values[@]}"; then say FAIL "no-key: a staged file holds a made-up value"
  else
    g add -f .env  # the known positive: a forced .env must be seen, or this check proves nothing
    if g grep --cached -q -F "${values[@]}"; then say PASS "no-key: .env and .env.local stay out of git add -A"
    else say FAIL "no-key: the check missed a forced .env"; fi
  fi
fi

if [ "$failed" = 0 ]; then echo "=== $starter${create:+ (create)} PASS"; else echo "=== $starter${create:+ (create)} FAIL"; exit 1; fi
