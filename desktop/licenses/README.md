- **Runtime** [OMP](https://github.com/can1357/oh-my-pi) · [Prowl Engine](https://github.com/neur0map/prowl-engine) · [RTK](https://github.com/rtk-ai/rtk) · [Ponytail](https://github.com/DietrichGebert/ponytail) · [Ryoku](https://github.com/Ryoku-dev/ryoku)
- **Interface** [T3 Code](https://github.com/pingdotgg/t3code) · [Orca](https://github.com/stablyai/orca) · [Paperclip](https://github.com/paperclipai/paperclip)
- **Art and type** [Open Bot Avatar](https://github.com/DominikScholz/open-bot-avatar) · [Phosphor Icons](https://github.com/phosphor-icons/react) · [IBM Plex Sans](https://github.com/IBM/plex)

---

## Ryoni

[Ryoni](https://github.com/Ryoku-dev/ryoni) is released under the [GNU GPL version 3](../../LICENSE).

## Runtime and desktop

- [OMP](https://github.com/can1357/oh-my-pi) runs the agents. Ryoni includes its official installer. [MIT license](omp.txt)
- [Prowl Engine](https://github.com/neur0map/prowl-engine) indexes projects locally for code search and source references. [MIT license](prowl.txt)
- [RTK OSS v1.3.0](https://github.com/rtk-ai/rtk/releases/tag/v1.3.0) shortens command output. [Apache 2.0 license](rtk.txt)
- [Ponytail by DietrichGebert](https://github.com/DietrichGebert/ponytail/tree/542ac6b59d2a178360218b27d3a4cd438fcea19e/skills/ponytail) guides coding tasks toward simple, complete changes. [MIT license](ponytail.txt)
- [Ryoku](https://github.com/Ryoku-dev/ryoku) supplies the desktop appearance bridge and color palettes. [GPL license](../../LICENSE)
- [cron-parser](https://github.com/harrisiirak/cron-parser) and [rrule](https://github.com/jkbrzt/rrule) calculate when automations run. [MIT license](cron-parser-MIT.txt) and [BSD license](rrule-BSD.txt)

## Interface

- Ryoni adapts several parts of **T3 Code**, including [buttons, text fields and the sidebar](https://github.com/pingdotgg/t3code/tree/98a435d242584e85c1053ce7996f6e0e6ed9f9c8), [workspace dialogs and settings](https://github.com/pingdotgg/t3code/tree/0546d8a7003288140259faa75bdaa2700350ba20), and [patterns for tooltips, model selection, idle chats and snoozing](https://github.com/pingdotgg/t3code/tree/be97dbc73dc463b45ebbf2db21160be5468c766a), and the [chat layout, side panel, command palette and colors](https://github.com/pingdotgg/t3code/tree/84246c6753edb74b91e47235c069926fc48a6644). [MIT license](t3code-MIT.txt)
- Ryoni uses **Orca**’s [tabs, switches, task status and Bot Home controls](https://github.com/stablyai/orca/tree/03d73f1932d9edb85841a0f37ae602948c528900) and [patterns for projects, bot conversations and connectors](https://github.com/stablyai/orca/tree/8fc87289a96d8103ec8fb0a9161a90b952abf11f). [MIT license](orca-MIT.txt)
- **Paperclip** provided the [organization chart](https://github.com/paperclipai/paperclip/tree/aafa46bd5bea80e75f0188c51890b34a55f41436/ui/src/pages/org-chart). Ryoni adapts its layout, reporting lines, cards and transitions for teams, workers and schedules. The [inbox, task page and run handling](https://github.com/paperclipai/paperclip/tree/4ce71b873a55101cc0894818c9ce6a5577f5f27c) follow it too. [MIT license](paperclip-MIT.txt)
- [xterm.js](https://github.com/xtermjs/xterm.js) draws the terminal. [MIT license](xterm-MIT.txt)
- [highlight.js](https://github.com/highlightjs/highlight.js) colors code. [BSD license](highlightjs-BSD.txt)

## Artwork and type

- [Open Bot Avatar](https://github.com/DominikScholz/open-bot-avatar) supplies the renderer, starter characters (v0.5.2) and [gallery](https://github.com/DominikScholz/open-bot-avatar/tree/e10afe49d46da8ffcc6545f5d6e8ba1de4ea8c5d/gallery). Ryoni adds its own crown and colors. [MIT license](open-bot-avatar-MIT.txt)
- [Phosphor Icons](https://github.com/phosphor-icons/react) supplies the interface icons. [MIT license](phosphor-MIT.txt)
- [IBM Plex Sans](https://github.com/IBM/plex) is Ryoni’s interface typeface. [Open Font License](ibm-plex-sans-OFL.txt)
- [Orca’s OMP icon](https://github.com/stablyai/orca/blob/8fc87289a96d8103ec8fb0a9161a90b952abf11f/src/renderer/src/components/agent/icons/agent-icon-glyphs.tsx#L29-L62) has a tighter crop in Ryoni’s sidebar. [Orca](https://github.com/stablyai/orca/tree/8fc87289a96d8103ec8fb0a9161a90b952abf11f) also provided the OpenAI, Claude, Google and connector marks. [MIT license](orca-MIT.txt)
- [Composio’s logo catalog](https://logos.composio.dev/api/composio) supplies additional app logos. All brand marks identify the corresponding services.

## Additional notices

[Cliplab](cliplab-MIT.txt) · [YAML](yaml-ISC.txt)

The app package includes Node’s license in `runtime`, Electron and Chromium notices in `electron`, and dependency notices in `desktop/licenses`.
