# 📱 Use Salary Flow on your phone (Tailscale)

After these five steps (about 15 minutes), your phone opens Salary Flow from anywhere: home Wi-Fi, mobile data or abroad. Nobody else can reach it.

```mermaid
flowchart LR
    P["📱 iPhone<br/>Safari / Home icon<br/>Tailscale on"] -->|encrypted tunnel| FW["🛡️ Windows Firewall<br/>8080 open to 100.64.0.0/10 only"]
    FW --> APP["🐳 Salary Flow<br/>Docker on the PC<br/>data/finance.db"]
    O["👥 Others on the same Wi-Fi<br/>no Tailscale"] -.->|❌ blocked| FW
```

**You need:** the Windows PC that runs Docker, your phone, and a free Tailscale account.

> ⚠️ Salary Flow has **no login**. Whoever can reach port 8080 can read and change your finances. This setup allows only devices signed in to *your* Tailscale account.

---

## 1. Install Tailscale on the Windows PC

1. Download the installer from <https://tailscale.com/download> and run it.
2. Tray icon → **Log in**. Use the account you will also use on the phone.
3. Tray icon → **Preferences** → turn on **Run unattended**, so Tailscale stays connected after a reboot.
4. Note the PC's name and address: tray icon → **This device** (e.g. `my-pc`, `100.101.102.103`).

Check from PowerShell:

```powershell
tailscale status
tailscale ip -4
```

## 2. Install Tailscale on the phone

1. Install **Tailscale** from the App Store (iPhone) or Play Store (Android).
2. Sign in with **the same account**.
3. Allow the VPN configuration when asked. Only tailnet traffic goes through it, not your normal browsing.
4. Turn the switch **on**. Your PC should be listed under *My devices* with a green dot.

## 3. Open port 8080 to Tailscale only

In an **Administrator** PowerShell (Start → type `PowerShell` → right-click → *Run as administrator*):

```powershell
New-NetFirewallRule -DisplayName "Salary Flow (Tailscale)" -Direction Inbound -Protocol TCP -LocalPort 8080 -RemoteAddress 100.64.0.0/10 -Action Allow
```

Check it:

```powershell
Get-NetFirewallRule -DisplayName "Salary Flow (Tailscale)" | Select-Object DisplayName, Enabled, Action
```

You should see `Enabled: True` and `Action: Allow`. You only need to do this once.

## 4. Open the app on the phone

With Tailscale on, open Safari (or Chrome) and type:

| Address | Use when |
|---|---|
| `http://my-pc:8080` | First choice. Replace `my-pc` with your PC's Tailscale name. |
| `http://100.x.x.x:8080` | The name doesn't load. Use the PC's Tailscale IP. |

Type `http://` in full, because the app doesn't serve `https://`. The connection is still encrypted by Tailscale.

## 5. Add to Home Screen

| Phone | Steps |
|---|---|
| iPhone (Safari) | **Share** → **Add to Home Screen** → **Add** |
| Android (Chrome) | **⋮** → **Add to Home screen** / **Install app** |

The app opens full-screen with the Salary Flow icon. Tap the round **+** in the bottom bar to log spending.

---

## 🩺 Troubleshooting

| What you see | Likely cause | Fix |
|---|---|---|
| "Cannot connect" | Tailscale off on the phone or PC | Turn it on at both ends. The PC must show a green dot in the phone app. |
| Times out, PC online in Tailscale | Firewall rule missing | Re-run step 3 as Administrator. |
| "Server not found" for the name | MagicDNS off or a typo | Use the `100.x` IP, or enable MagicDNS at <https://login.tailscale.com/admin/dns>. |
| "Can't reach the server" card in the app | Backend container stopped | On the PC, in the `riel-flow` folder: `docker compose ps`, then `docker compose up -d`. |
| Nothing works after a PC restart | Docker Desktop not running yet | Start Docker Desktop and set it to start at sign-in. |
| Works on the PC, not on the phone | `localhost` typed on the phone | `localhost` means the phone itself. Use the PC's Tailscale name or IP. |

Quick check on the PC itself: open <http://localhost:8080>.

## 🔒 Security and undo

- Don't share your tailnet with others unless they may see your money.
- **Lost phone:** remove it at <https://login.tailscale.com/admin/machines> (⋯ → **Remove**). It loses access immediately.
- **Back up regularly:** Settings → Backup → *Download .db*, and keep copies off the PC.
- **Never use Tailscale Funnel** for this app. Funnel publishes it to the public internet.

To turn off phone access:

```powershell
Remove-NetFirewallRule -DisplayName "Salary Flow (Tailscale)"
```

The app keeps working on the PC at `http://localhost:8080`.
