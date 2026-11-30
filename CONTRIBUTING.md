# Contributing

Most useful now: run an untested path (live model, Search Console, a real publish, the GitHub dashboard, a Linux service, another site generator) and report what happened.

```bash
./setup.sh
npm run check
```

- Node 22.18+, TypeScript run directly, no runtime dependencies in the core. Please keep it that way.
- Tests never use the network. New behaviour needs a test.
- Safety rules (approval gate, QA independence, private dashboards, off-by-default publishing) are not weakened.
- Skill status must be honest: mark `automated` only when code does it. Edit `skills/catalog.source.txt`, run `npm run catalog`.
- Never commit keys, real site data or personal information. Use the fictional sample product.

Open an issue before large changes. Contributions are accepted under the MIT licence.
