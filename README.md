# Ryoni

A Linux desktop for OMP. Chat in a project, or describe a task and let Controller give it to the right bot. You can watch the work as it happens.

![Controller and two example teams at work in Ryoni](docs/teams.png)

## Install

**Ryoku** · On builds with Ryoni support, open **Ryoku Hub → Installed apps → Ryoku apps**. Switch Ryoni on. The same row handles updates and removal.

**Other Linux desktops** · On x86-64 Linux with glibc, Git, FFmpeg and [desktop dependencies](docs/RELEASE.md#linux-requirements), run as your regular user.

```sh
curl -fL https://github.com/Ryoku-dev/ryoni/releases/latest/download/install.sh -o ryoni-install.sh
bash ryoni-install.sh
```

**Updates** · When a stable release is available, select **Update** above **Settings**. On a per-user install, select **Download**, then **Install and restart** when your chats are idle. On Ryoku, **Update and restart** uses the same authorization prompt as Ryoku Hub. Manage daily checks in **Settings → About**.

**Upgrading an older copy** · If About has no Ryoni update controls, quit Ryoni and run both installer commands above again as the same user with the original `XDG_DATA_HOME`. If you used the default, leave it unset. Your workspace and edited skills stay in place. For a Hub installation, use **Installed apps** in Hub.

If you see **“Existing …/bin/ryoni would be overwritten”**, leave the launcher in place. The installer couldn't confirm that the link belongs to this installation. [Check the install location](docs/RELEASE.md#launcher-conflicts) before retrying.

Use `bash ryoni-install.sh --remove` to uninstall a per-user copy while keeping your workspace.

Open **Ryoni** from the launcher. Connect a provider or explore first. Electron, Node, OMP, [Prowl Engine](https://github.com/neur0map/prowl-engine) and [RTK](https://github.com/rtk-ai/rtk) are included. **Settings → About** controls OMP updates and whether new agent sessions should prefer shorter Git and test output.

![Ryoni welcome screen](docs/welcome.png)

Open [Settings → Agent Vault](docs/AGENT-VAULT.md) to connect Composio apps, set up a fixed HTTPS service or give a project tool access to one API route. Keep credentials encrypted locally or use an Infisical session for managed services. Project secrets use the bundled Varlock proxy. Each agent action requires your approval.

In a project chat, type `/skill:ponytail` for a small, focused change, `/skill:ryoni-debug` to investigate a failure or `/skill:ryoni-review` to review a diff. Manage the [starter skills](docs/RELEASE.md#included-skills) in **Settings → Skills**.

New workspaces start with Controller. The teams above and the sample dashboard below are examples. No accounts, conversations or usage history come with the app.

![Ryoni dashboard with sample usage enabled](docs/dashboard.png)

[Downloads](https://github.com/Ryoku-dev/ryoni/releases/latest) · [Build and release guide](docs/RELEASE.md) · [License](LICENSE) · [Credits](desktop/licenses/README.md)
