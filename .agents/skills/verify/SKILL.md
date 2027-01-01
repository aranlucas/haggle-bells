---
name: verify
description: Verify Haggle Bells locally after changes to the negotiation flow, offline preview, release scripts or practice experience. Use before merging or deploying.
---

# Verify Haggle Bells

Run from the root in a fresh checkout on Node 24. Keep gateway, Fly, Board and provider credentials unset. The portable preview uses fictional calls and works without a network connection.

1. Run `pnpm install --frozen-lockfile` and `pnpm run check`. Expect lint, TypeScript and the Vitest suite to pass. Run `pnpm run build`, `pnpm run build:preview` and `pnpm run build:demo`.
2. Open `dist-preview/index.html` in a temporary browser profile with the network disabled. Choose **Try the Subaru example**, then **Check my request**. Answer “Seattle, installed, I’m not sure if I need rotors.”
3. Review the shop script, run the simulated calls and compare the quoted totals. Confirm that picking a winner stays in the preview. Reload to check that the temporary notes clear.
4. On Linux run `bash test/pull-main.sh` to check the archive inputs on a package manager change and rollback. Then run `bash test/deploy-sprite.sh`. This fixture creates a temporary home and fakes the services. Confirm it covers failed restarts and restores the previous release. Leave the live Sprite and webhook untouched.
5. Close the preview, discard the temporary profile and report the commands, observed outcome and any checks skipped on this host.
