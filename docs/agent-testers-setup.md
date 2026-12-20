# AI phone testers (mobile-agent-testers): setup guide

[mobile-agent-testers](https://github.com/pierridotite/mobile-agent-testers) runs AI testers on GitHub's cloud: one Claude agent per phone, each on its own Android emulator or iPhone simulator, each playing a persona (a small iPhone in Swedish at the largest text size, a Pixel at 200% text, Arabic right to left...). Each one uses the app like a new user and writes a bug report with screenshots.

It does not replace our own tests. Its own README says the agents aren't deterministic and some findings are wrong, so read the reports as hints, never as a gate on merging.

Nothing here touches this repo's code. It lives in a **separate** repo that builds this one.

## Before you start

- **Use a test company, never real data.** The testers tap everything, send messages and create jobs. Use the reviewer sandbox (`/reviewer-sandbox`) company and a test passenger and driver account.
- **Cost:** about $0.15–0.50 of Claude usage per phone per run (its measured figures). Four phones is roughly $1–2. On a Claude Pro/Max subscription it counts against your plan instead.
- **GitHub minutes:** free for a public repo. In a private repo each macOS (iPhone) minute counts ten times. The testers repo holds no app code and the reports are encrypted, so public is fine.
- **Keys never go in chat.** Everything secret below is typed into your own terminal or the GitHub website.

## 1. Make the testers repo (2 minutes, in the browser)

1. Open https://github.com/pierridotite/mobile-agent-testers
2. Green button **Use this template → Create a new repository**. Name it `transittrack-testers`, **Public**.

## 2. One-time setup on your computer

You need the GitHub CLI (`gh`), `openssl` and Claude Code. On Windows use the PowerShell script.

```bash
gh auth login
gh repo clone <your-username>/transittrack-testers
cd transittrack-testers
./setup.sh
```

On Windows: `.\setup.ps1`.

`setup.sh` makes a key pair (the private half stays in `~/.mobile-agent-testers`, never share it), sets a secret that encrypts the reports, and asks for Claude access. Pick one:

- **Subscription:** run `claude setup-token` in another terminal and paste the token it prints.
- **API key:** paste an Anthropic API key (pay per token).

It hides what you paste and stores it as a GitHub secret.

## 3. Try the demo first (about 20 minutes)

```bash
gh workflow run agent-testers.yml
gh run watch
bash scripts/collect.sh $(gh run list --workflow agent-testers.yml -L 1 --json databaseId -q '.[0].databaseId')
```

This runs 2 Android and 2 iPhone testers on its own demo app and writes `runs/<id>/SUMMARY.md`. If this works, the setup is right.

## 4. Point it at our app

TransitTrack is a Capacitor app, which the tool supports (`cap sync`, then a Gradle debug build for Android and an Xcode build for iPhone).

1. **Private repo access.** Our repo is private, so make a **read-only** token: GitHub → Settings → Developer settings → Fine-grained tokens, repository `jahvonm/transittrack`, permission *Contents: Read-only*. Add it to the testers repo: Settings → Secrets and variables → Actions → New secret `SOURCE_REPO_TOKEN`.
2. **Passenger app, both phones:**

```bash
gh workflow run agent-testers.yml \
  -f source_repo=jahvonm/transittrack -f app_dir=passenger-app \
  -f app_id=com.transittrack.app \
  -f android_personas=anna,malik -f ios_personas=clara,jonas
```

3. **Driver app:** the same with `app_dir=driver-app -f app_id=com.mcsweenstransport.driver`.
4. **If the automatic Android build fails** (the Android store build uses the `passenger` flavor in `android/`), give it your own build instead with `android_build` and `apk_path` (see the tool's `docs/configuration.md`). The iPhone build uses `passenger-app/ios` and `driver-app/ios` and is the one our CI already builds.

## 5. Give the testers a way in

Both apps need a login or a code. Write a short brief with the test account (see the tool's `briefs/` folder for examples) and pass it as an input. For the driver app, make a fresh code first: Admin → Kiosk tablets → **Add a driver's own phone** (codes last 7 days, one use). Put test accounts in the brief only if the testers repo is private or the account is a throwaway.

Also list your production host in the tool's `block_hosts` input so a tester can never write to real data.

## 6. Read the results

`collect.sh` decrypts the reports with your private key. For a map of every screen reached, run `python3 scripts/dashboard.py runs/<id>`. It runs on your machine and nothing leaves it.

Triage by hand: keep the personas that found real problems, ignore the rest. A finding is only worth fixing once you've seen it yourself.

## Optional: let Claude set it up

In Claude Code on your own computer:

```
/plugin marketplace add pierridotite/mobile-agent-testers
/plugin install mobile-agent-testers@mobile-agent-testers
```

Then ask it to set up the testers for the passenger app.

## To remove it

Delete the `transittrack-testers` repo and the `SOURCE_REPO_TOKEN` token. Nothing was added to the app.
