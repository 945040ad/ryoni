# Ryoni

A Linux desktop for OMP. Chat in a project, ask Controller to assemble a team, then follow the work on a task board or calendar.

![Controller and three example teams in Ryoni](docs/teams.png)

## Install

**Ryoku** · On builds with Ryoni support, open **Ryoku Hub → Installed apps → Ryoku apps**. Switch Ryoni on. The same row handles updates and removal.

**Other Linux desktops** · On x86-64 Linux with glibc, Git, FFmpeg and [desktop dependencies](docs/RELEASE.md#linux-requirements), run as your regular user.

```sh
curl -fL https://github.com/Ryoku-dev/ryoni/releases/latest/download/install.sh -o ryoni-install.sh
bash ryoni-install.sh
```

**Updating a per-user install, including v0.1.1** · Quit Ryoni, then run both commands above again as the same user with the original `XDG_DATA_HOME`. If you used the default, leave it unset. Your workspace and edited skills stay in place. For a Hub installation, update through Hub.

If you see **“Existing …/bin/ryoni would be overwritten”**, leave the launcher in place. The installer couldn't confirm that the link belongs to this installation. [Check the install location](docs/RELEASE.md#launcher-conflicts) before retrying.

Use `bash ryoni-install.sh --remove` to uninstall a per-user copy while keeping your workspace.

Open **Ryoni** from the launcher. Connect a provider or explore first. Electron, Node, OMP and [Prowl Engine](https://github.com/neur0map/prowl-engine) are included. Choose automatic or manual OMP updates in **Settings → About**.

![Ryoni welcome screen](docs/welcome.png)

New workspaces start with Controller and three starter skills. The teams above and the sample dashboard below are examples. No accounts, conversations or usage history come with the app.

![Ryoni dashboard with sample usage enabled](docs/dashboard.png)

[Downloads](https://github.com/Ryoku-dev/ryoni/releases/latest) · [Build and release guide](docs/RELEASE.md) · [License](LICENSE) · [Credits](desktop/licenses/README.md)
