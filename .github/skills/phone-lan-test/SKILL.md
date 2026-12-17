---
name: phone-lan-test
description: "Test the FamilyDashBoard production build from a phone or Pixel emulation over the LAN. Use when: a layout looks broken on mobile, the page is blank or unscrollable on a phone, CSP/SRI/asset errors appear only on a LAN IP, or before claiming a mobile layout fix."
argument-hint: "Optional device name (default 'Pixel 7') and LAN URL"
---

# Skill: phone-lan-test

Reproduce phone access without a physical device by serving `dist/` on the LAN address and driving it with Playwright device emulation. The LAN origin is plain HTTP and not a secure context, which exposes defects that `localhost` hides.

## Known LAN-only failure causes

| Symptom                                                      | Cause                                                        | Fix                                          |
| ------------------------------------------------------------ | ------------------------------------------------------------ | -------------------------------------------- |
| Blank page, `ERR_SSL_PROTOCOL_ERROR` on every asset          | `upgrade-insecure-requests` in the CSP (rule 57)             | Keep it out of `src/index.html`              |
| `Failed to find a valid digest in the 'integrity' attribute` | SRI computed before Vite rewrote the chunk (rule 58)         | Hash emitted files in `writeBundle`          |
| Two columns / horizontal overflow at 412px                   | Unlayered `:root` overriding layered `--grid-cols` (rule 18) | Keep `:root` inside `@layer tokens`          |
| Page cannot scroll                                           | Unlayered `body { overflow: hidden }` in `base.css`          | Override in `screen-modes.css` (unlayered)   |
| Worker calls blocked by CORS                                 | LAN origin not in the Worker allowlist                       | Expected; cards fall back to the proxy chain |

## Steps

1. Build the production bundle (never run it concurrently with another build):

   ```powershell
   npm run build
   ```

2. Serve it on all interfaces in a background terminal:

   ```powershell
   npm exec --no -- vite preview --host 0.0.0.0 --port 4173
   ```

3. Find the LAN IP (prefer the Wi-Fi adapter):

   ```powershell
   Get-NetIPAddress -AddressFamily IPv4 | Where-Object { $_.IPAddress -match '^(192\.168|10\.|172\.)' } | Select-Object IPAddress, InterfaceAlias
   ```

4. Run the probe. Redirect to a file and read it, because long terminal output can come back empty:

   ```powershell
   node .github/skills/phone-lan-test/probe.mjs http://<LAN-IP>:4173/FamilyDashBoard/ "Pixel 7" *> "$env:TEMP/FamilyDashBoard/phone-probe.txt"; Get-Content "$env:TEMP/FamilyDashBoard/phone-probe.txt"
   ```

   The probe prints JSON (failed same-origin requests, SRI/CSP console errors, horizontal overflow, scrollability, card heights) and saves `phone-lan.png` to `$env:TEMP/FamilyDashBoard/`. Exit code 1 means a blocking defect.

5. View the screenshot with the image viewer, fix the cause, rebuild, and rerun. Add or extend a regression assertion in `tests/unit/styles/phone-lan-regression.test.ts`.

6. On a real phone, open `http://<LAN-IP>:4173/FamilyDashBoard/` on the same Wi-Fi. Allow inbound TCP 4173 in Windows Firewall if it times out. Stop the preview server when done.

## Rules

- Only claim a mobile fix after the probe exits 0 against the LAN IP.
- Do not weaken the CSP, remove SRI, or lower the viewport to silence the probe.
- Write all probe output under `$env:TEMP/FamilyDashBoard/`.
