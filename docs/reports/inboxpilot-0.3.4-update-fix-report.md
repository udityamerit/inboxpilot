# InboxPilot 0.3.4: update fix report

Fix report for an update failure found while shipping [InboxPilot 0.3.3](inboxpilot-0.3.3-security-report.md). It explains what failed, why, how the fix works inside the app and setup, and how it was tested.

## 1. Summary

Installing 0.3.3 over 0.3.2 on the development PC failed twice with "Windows is still using files in ...\Programs\InboxPilot", although InboxPilot was closed and no file in the folder was open. The cause was an Ollama model runner (`llama-server.exe`) that InboxPilot had started and then left running. Its current folder was InboxPilot's program folder, and Windows does not rename a folder that a running program has as its current folder.

The same failure would have stopped the self-installing updates that 0.3.3 introduced: any update after InboxPilot had started Ollama and loaded a model. 0.3.4 removes the cause and makes setup work even when an older version's Ollama still holds the folder.

| Area | Before (0.3.3) | Now (0.3.4) |
| --- | --- | --- |
| Where InboxPilot runs | In its program folder, and every program it started inherited that folder | In your user folder, so nothing it starts keeps the program folder in use |
| Ollama started by InboxPilot | Started in the program folder | Started in your user folder |
| Closing InboxPilot | Ended `ollama serve` only; its model runners kept running with the model in memory | Ends `ollama serve` together with its model runners |
| Setup, folder in use | Tried to rename the folder for 6 seconds, then stopped | Replaces the folder's contents instead, and puts everything back if a file cannot be moved |

## 2. What happened

The 0.3.3 setup (`/UPDATE`) stopped at the step that renames the old program folder aside. A check with Windows' Restart Manager over all 3,603 files found no program holding any of them, and every file could be opened exclusively. Every subfolder could be renamed, but the folder itself could not. That pattern means a program has the folder as its **current folder**: Windows keeps a handle on the current folder of every running program.

Reading the current folder of every process found one match: `llama-server.exe`, Ollama's model runner, started at 00:19 by the installed InboxPilot 0.3.2. Its parent, `ollama serve`, no longer existed, so no program could talk to the runner. It only held a model in memory and the program folder in use. Two more runners of the same kind, left by development runs on 6 December, still held the development folders they were started in.

After the orphaned runner was stopped, the 0.3.3 setup installed without a problem.

## 3. Why it happened

Three defects added up.

1. **The current folder was passed on.** A shortcut, **Start with Windows** and setup all open `InboxPilot.exe` in its program folder. The app started its local service there, and the service started `ollama serve` without choosing a folder. A program inherits the current folder of the program that starts it, so Ollama and every model runner it started had the program folder as their current folder.
2. **Closing left the runners behind.** When the service closed, it ended the Ollama it had started with `child.kill()`. On Windows that ends only that one process. The runners that `ollama serve` had started kept running, each with a model in memory, until Windows restarted.
3. **Setup needed to rename the whole folder.** Setup moves the old folder aside and the new version into place, which keeps an update all-or-nothing. With a handle on the folder, each of its 12 attempts failed and the update stopped.

```mermaid
flowchart LR
  exe["InboxPilot.exe<br/>in the program folder"] -->|starts, same folder| svc["Local service<br/>in the program folder"]
  svc -->|starts, same folder| serve["ollama serve<br/>in the program folder"]
  serve -->|starts, same folder| run["llama-server<br/>model in memory"]
  svc -. "on close: ends serve only" .-> serve
  run -->|keeps running, holds the folder| setup["Setup cannot rename<br/>the program folder"]
```

## 4. The fix

The fix works in three layers: the app no longer passes its folder on, the service ends what it started, and setup copes with a folder that an older version left in use.

```mermaid
flowchart TB
  start["Setup: rename the old folder aside"] -->|works| done["Move the new version in"]
  start -->|"in use after 1.5 s"| swap["Move each entry aside,<br/>then each new entry in"]
  swap -->|all moved| clean["Remove the old entries"]
  swap -->|an entry is in use| back["Move every entry back,<br/>try again until 6 s"]
  back --> fail["Previous version kept,<br/>message with what to close"]
```

### The app: start outside the program folder

`InboxPilot.exe` changes its current folder to your user folder first thing, and starts the local service there (`Paths.WorkFolder` in `scripts/desktop/InboxPilot.cs`). Every program InboxPilot starts, such as the service, Ollama or a browser opened for Google sign-in, now starts outside the program folder. All of InboxPilot's own paths are absolute, so nothing depended on the old current folder.

### The service: start Ollama in the user folder, end it completely

`OllamaProvider.start()` in `src/ollama.mjs` starts `ollama serve` with your user folder as its current folder, whatever folder the service itself runs in. `stopOwnedRuntime()` now calls `endProcessTree()`. On Windows that runs `taskkill /PID <pid> /T /F` from `System32` by its full path, which ends `ollama serve` and every process it started. If that fails, the process itself is ended, as before. On macOS and Linux, Ollama receives `SIGTERM` and stops its runners itself. InboxPilot still only stops an Ollama it started; an Ollama you started yourself is left alone.

### Setup: replace the contents when the folder itself is in use

`Swap()` in `scripts/installer/Setup.cs` still renames the old folder aside first. If the folder stays in use for 1.5 seconds, `SwapContents()` keeps the folder and swaps what is inside it:

1. Each entry of the folder moves to `InboxPilot.old-<id>`, next to it.
2. Each entry of the new version moves into the folder.
3. The old entries are deleted.

If any entry cannot be moved, because a file is really open, every entry that moved goes back, in reverse order. Both versions are then exactly as they were, and setup tries again until 6 seconds have passed. After that it shows the same message as before and keeps the previous version. The same applies to an empty folder that is in use, which setup used to delete. Setup still closes every running InboxPilot first, so the swap only meets programs that have the folder open, not InboxPilot itself.

This layer matters for computers that run 0.3.3 or older today. Their Ollama may still hold the program folder when they update, and the update to 0.3.4 runs 0.3.4's setup.

| File | Change |
| --- | --- |
| `scripts/desktop/InboxPilot.cs` | `Paths.WorkFolder`; the app and its service start in the user folder |
| `src/ollama.mjs` | `cwd` for `ollama serve`; `endProcessTree()`; `stopOwnedRuntime()` ends the whole tree |
| `scripts/installer/Setup.cs` | `Swap()` falls back to `SwapContents()`, with a full undo |
| `test/ollama.test.mjs` | 2 new tests: the start folder and the tree ending, including the fallbacks |

## 5. Tests and verification

| Check | Result |
| --- | --- |
| Test suite (`npm test`) | 140 tests pass, 2 of them new |
| Ollama, real, on a private port (11500), so the Ollama in use was not touched | 0.3.4 code: `ollama serve` and its runner run in the user folder, and closing ends both. 0.3.3 behaviour on the same run: the runner kept running after `ollama serve` ended. That reproduces the defect |
| Setup swap, compiled from `Setup.cs` and run on scratch folders | 6 of 6 cases pass. A free folder is renamed in 9 ms. A folder in use, and an empty folder in use, get their contents replaced in about 1.5 s. With an old or a new file locked, with or without the folder in use, setup stops with its message, and both versions are exactly as before, with no leftover folder |
| Desktop app 0.3.4, built and started from its package folder | The app and its service both run in the user folder. The window loads, the session reaches the window read-only, and the sidebar shows Version 0.3.4 |
| Real update on the development PC, 0.3.3 to 0.3.4 | A program held the program folder, so the folder could not be renamed: the condition in which the 0.3.3 setup failed. The 0.3.4 setup installed in about 10 s and logged that the contents were replaced. The installed files match the release package file for file (3,605 files, plus setup's marker and uninstaller), and no old or staging folder was left |
| Live update check against the published 0.3.4 release | Run as 0.3.3, the updater found 0.3.4 and chose the installer. The checksum and the release signature were valid, and the downloaded file is identical to the build. Run as 0.3.4, it offered nothing. With a different public key it refused the file (`UPDATE_SIGNATURE`) |

## 6. What remains

- **Runners left by earlier versions** keep running until Windows restarts, each holding a model in memory. Restarting Windows once ends them. A `llama-server.exe` in Task Manager is normal while Ollama has a model loaded; one that stays after Ollama is closed is such a leftover.
- **Uninstalling while a program holds the folder** removes every file but can leave the empty folder. Deleting it after restarting Windows is enough.

## 7. Next phase

Phase 0 of the [InboxPilot 1.0 plan](../roadmap/inboxpilot-1.0-plan.md): **Foundations** (0.4).
