# ⚡ Auto-start on sign-in

Sign in to the PC and Salary Flow comes up by itself; open it on the phone over Tailscale (`http://<pc-name>:8080`). Phone setup: [TAILSCALE.md](TAILSCALE.md).

```mermaid
flowchart LR
    S["🔑 Sign in"] --> D["🐳 Docker Desktop<br/>(start on sign-in)"]
    S --> T["start-on-login.ps1<br/>(Startup folder / Task Scheduler)"]
    T -->|waits for docker info| U["docker compose up -d<br/>--remove-orphans"]
    D -.-> U
    U --> B["backend healthy"] --> F["frontend healthy<br/>(/api via nginx)"]
    F --> P["📱 http://pc-name:8080"]
```

## Windows

One-time install (no admin needed; with admin it registers a Task Scheduler task, otherwise a Startup-folder shortcut):

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-autostart.ps1
```

It also switches on Docker Desktop's *Start when you sign in*. Remove with `-Uninstall`.

| Do this | Command (from the repo folder) |
|---|---|
| Status: containers, health, phone URL, autostart | `.\scripts\salary-flow.ps1` |
| Start now (waits for Docker + health) | `.\scripts\salary-flow.ps1 up` |
| Restart | `.\scripts\salary-flow.ps1 restart` |
| Rebuild after `git pull` | `.\scripts\salary-flow.ps1 rebuild` |
| Follow logs | `.\scripts\salary-flow.ps1 logs` |
| Stop (stays stopped until `up`) | `.\scripts\salary-flow.ps1 stop` |

If PowerShell blocks scripts, prefix with `powershell -ExecutionPolicy Bypass -File`.

Log of each sign-in run: `%LOCALAPPDATA%\SalaryFlow\autostart.log`.

**Test it:** sign out and back in (or restart), wait about 60 s, then run `.\scripts\salary-flow.ps1` and check that the last log line says `Healthy`. Then open the phone URL.

## Linux

```bash
sudo systemctl enable --now docker
mkdir -p ~/.config/systemd/user
sed "s#@ROOT@#$PWD#" scripts/linux/salary-flow.service > ~/.config/systemd/user/salary-flow.service
systemctl --user daemon-reload && systemctl --user enable --now salary-flow.service
```

Manage with `scripts/salary-flow.sh [status|up|restart|rebuild|logs|stop]`. Log: `~/.local/state/salary-flow/autostart.log`.

## macOS

Docker Desktop → Settings → General → **Start Docker Desktop when you sign in**. Then add `scripts/start-on-login.sh` to *System Settings → General → Login Items* (or a LaunchAgent). It opens Docker Desktop if needed and waits for it.

## What keeps it running

| Piece | Setting |
|---|---|
| Containers | `restart: unless-stopped`: back after reboots and Docker restarts; `stop` / `docker compose down` keeps them down |
| Health | backend: `/api/health`; frontend: `/api/health` through nginx, so it is healthy only when the whole path works |
| Port | `0.0.0.0:8080`: LAN and Tailscale (firewall: Tailscale only, see TAILSCALE.md) |
| Data | `./data` → `/app/data/finance.db` (SQLite WAL) |
| Dev servers | `npm run dev` uses `finance.dev.db` and ports 3000/5173, so it never clashes with Docker |
