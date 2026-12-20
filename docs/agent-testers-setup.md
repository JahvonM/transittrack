# AI phone testers (mobile-agent-testers)

[mobile-agent-testers](https://github.com/pierridotite/mobile-agent-testers) runs AI testers on GitHub's cloud. Each one is a Claude agent on its own Android emulator, playing a rider (persona). It uses the passenger app like a new rider would and writes a bug report with screenshots.

The testers don't replace our own tests. The agents aren't deterministic and some findings are wrong, so read the reports as hints: fix a finding once you've seen it yourself.

## How it's set up

- **Repo:** [JahvonM/mcsween-app-testers](https://github.com/JahvonM/mcsween-app-testers), **private**. It holds no app code: each run builds the passenger app from this repo (public), with `scripts/build/mcsween-android.sh` (`assemblePassengerDebug`).
- **Testers** (`personas.json`), all staff-bus riders in Grenada:
  - Keisha: small phone, slightly larger text, patchy signal.
  - Devon: largest text, not used to apps.
  - Aaliyah: dark mode, taps fast.

  Two iPhone testers (Marcus, Simone) are set up but off: iPhone simulators cost 10× the minutes on a private repo.
- **Rules** (`briefs/mcsween.md`): the app talks to the **live** server. The testers never create accounts, submit forms, book anything or use real names, numbers or e-mails. They explore what a new rider can reach without signing in, and the reviewer demo (the driver's screen with a made-up bus).
- **Secrets** (set once by `setup`): `ARTIFACT_PASSPHRASE`, and `CLAUDE_CODE_OAUTH_TOKEN` (from `claude setup-token`, on a Claude Pro or Max plan) or `ANTHROPIC_API_KEY`. The reports are encrypted, and only the private key on the office PC (`%USERPROFILE%\.mobile-agent-testers\`) opens them. Don't delete that file.
- **Cost:** a run of three testers is about 1½ hours of GitHub Actions minutes (private repo), plus Claude usage on the plan.

## Run the testers

From the testers folder (`C:\Users\Gameo\mcsween-app-testers`) in PowerShell:

```
gh workflow run agent-testers.yml                               # the app on main
gh workflow run agent-testers.yml -f ref=claude/some-branch     # a branch before merging
gh run watch
```

A run takes about 30–40 minutes. It may wait in a queue while this repo's own checks run.

## Read the reports

```
& "C:\Program Files\Git\bin\bash.exe" scripts/collect.sh <run id>
```

This decrypts into `runs\<run id>\`: `SUMMARY.md`, and one folder per tester with `report.md`, the screenshots and `actions.tsv` (every tap, swipe and anything typed).

## Setting it up again (new PC)

1. Install the GitHub CLI (`winget install --id GitHub.cli`), Git for Windows and Claude Code (`npm install -g @anthropic-ai/claude-code`).
2. `gh auth login`, then `git clone https://github.com/JahvonM/mcsween-app-testers`.
3. Set your name for commits: `git config --global user.name "…"` and `git config --global user.email "…"`.
4. In the folder, run `& "C:\Program Files\Git\bin\bash.exe" setup.sh`. Use this, not `setup.ps1`: under Windows PowerShell, `setup.ps1` says "Run: gh auth login" even when signed in.
5. Choose **1** and paste the token from `claude setup-token`. It's long and wraps onto two lines, and pasting two lines saves only the first. Paste it into Notepad first, join it into one line, then copy and paste it. To replace it later: `gh secret set CLAUDE_CODE_OAUTH_TOKEN`.

A new key pair means reports from earlier runs can only be opened with the old key.

## To remove it

Delete the `mcsween-app-testers` repo. Nothing was added to the app.
