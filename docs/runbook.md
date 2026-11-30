# Running it

Below, `sc` means `npm run -s cli --`.

## Always on

A computer that sleeps is not always on. Use a Mac that stays awake or a small Linux server.

**macOS (launchd).** Not tested as an installed service.

```sh
sed -e "s|__PROJECT__|$PWD|g" deploy/seo-crew.plist.template > ~/Library/LaunchAgents/com.seocrew.agents.plist
mkdir -p data && launchctl bootstrap gui/$(id -u) ~/Library/LaunchAgents/com.seocrew.agents.plist
launchctl bootout gui/$(id -u)/com.seocrew.agents    # to stop
```

**Linux (systemd).** Adjust paths in `deploy/seo-crew.service` (not tested), then `systemctl enable --now seo-crew`.

Keys are read from `.env` in the project folder: `chmod 600 .env`. Health: `http://127.0.0.1:8787/healthz` returns 200 or 503. Alerts append to `<dataDir>/alerts.jsonl`.

## Daily

| Question | Command |
|---|---|
| Healthy? | `sc status`, `npm run doctor` |
| What happened? | `sc incidents`, `sc failures`, `sc history --limit 100` |
| One job | `sc job <id>`, `sc evidence <id>`, `sc qa <id>`, `sc show <id> --html` |
| Releases and approvals | `sc releases`, `sc approvals` |
| Stop everything | `sc pause`, later `sc resume` |

## Owner approval

Create the key on **your** machine, outside the project:

```bash
npm run cli -- keygen --out ~/seo-crew-owner.pem
```

Add the printed public key to `approvers` and restart. If the key and database are on one machine:

```sh
sc jobs --state awaiting_approval
sc show <id> --html
sc approve <id> --revision <hash> --approver owner --key ~/seo-crew-owner.pem
```

Stronger, with the key never on the agent host:

```sh
sc approval-draft <id> --revision <hash> --approver owner > payload.json   # host
sc sign --file payload.json --key ~/seo-crew-owner.pem > signed.json      # your machine
sc submit-approval --file signed.json                                     # host
```

Approvals expire after `approvalTtlHours` and work once.

## When something needs attention

| Situation | Action |
|---|---|
| Job `failed` | read `sc failures`, fix the cause, `sc retry <id>` |
| Draft `blocked` | read `sc qa <id>`. `retry` asks for a new draft; blocked content never publishes |
| Revision limit or unchanged draft | `sc resubmit <id> --file page.json`, or `retry` |
| `release_ambiguous` | check your publishing repository, then `sc reconcile <id>` |
| `post_release_failure` | revert the commit by hand, check the live page, investigate |
| Worker died | nothing: the lease expires and the job is requeued |

## Care

- Backup: stop the service and copy `<dataDir>`.
- Never edit an applied migration; add `migrations/NNN_name.sql`.
- Logs and the database grow; rotate and review monthly.
- Recovery drill: `npm test`.
