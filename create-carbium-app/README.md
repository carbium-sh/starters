# create-carbium-app

The guide in your language: [Español](https://carbium.sh/es/sdk/starters) · [日本語](https://carbium.sh/ja/sdk/starters) · [Português](https://carbium.sh/pt/sdk/starters) · [한국어](https://carbium.sh/ko/sdk/starters) · [简体中文](https://carbium.sh/zh/sdk/starters) · [Bahasa Indonesia](https://carbium.sh/id/sdk/starters) · [Deutsch](https://carbium.sh/de/sdk/starters) · [Français](https://carbium.sh/fr/sdk/starters) · [Italiano](https://carbium.sh/it/sdk/starters)

Starts a project on Carbium's Solana services from one of the [Carbium starters](https://github.com/carbium-sh/starters).

```sh
npm create carbium-app@latest my-app -- --template node-indexer
pnpm create carbium-app my-app --template node-indexer
bun create carbium-app my-app --template node-indexer
```

```
create-carbium-app [folder] [-t|--template <name>] [-h|--help] [-v|--version]
```

npm needs the `--` before `--template`. In a terminal it asks for a missing folder or template; elsewhere a missing
template is an error that lists them. It copies the starter into a new, empty folder, refuses one that has anything in
it, and prints the next steps for your package manager. It never installs, runs git, overwrites a file or writes a key.
It needs Node 22.12 or later and has no dependencies.

`--help` lists the templates. Each one's README is in its folder in the starters repo.

A project made from a starter updates its SDK with the command in its README. Each starter carries
`.github/dependabot.yml`, so once the project is on GitHub, Dependabot opens the update pull requests.

MIT
