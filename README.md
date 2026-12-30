# vscode-ctrmml

VS Code extension + LSP for ctrmml.

If you prefer Zed, see https://github.com/ulalume/zed-ctrmml

> ⚠️ **Early Development**: This project is in active development and features may be incomplete.

## Features

- Syntax highlighting for MML.
- LSP completions: metadata keywords and values (including `#timesig` / `#group`), MML commands, platform values, PCM file paths, and the PCM instrument list at `@N pcm`.
- Chord, dyad, and (opt-in) arpeggio completions on track lines; chord bodies are stacked upward by default.
- Measure fill: typing `|` offers rests to complete the current measure.
- FM instrument completion: auto-scan workspace for instrument files (.dmp, .fui, .fur, .gin, .ginpkg, etc.) and insert FM parameters as MML. Multi-patch files use two-step selection (file → patch). Re-picking a patch replaces the previously inserted parameter block.
- Instruments view in the secondary side bar: the FM, PSG, PCM and 2op instruments of the song in an editor, with a keyboard to try them. The Edit lens above a definition opens it.
- MML Help view: the documentation of the command at the cursor.
- License view: a form for the title, the authors and the license.
- Piano Roll view in the panel: the notes of the song, the playback position, and channels to mute.
- Buttons at the top right of the editor: play, play from cursor, stop, the piano roll and the export.
- Export tab: songs of the workspace as VGM or WAV files, a Genesis ROM or MDSLINK files, with their length and size. Also in the context menu of songs and folders in the Explorer.

## Usage

- Every command is in the Command Palette too, under `ctrmml`.
- The status bar names the song that plays. Click it to stop.
- Default keyboard shortcuts:
  - Play: `Shift + F5`, or macOS `Cmd + Alt + Shift + P`, Windows/Linux `Ctrl + Alt + Shift + P`.
  - Play from cursor: `F5`, or macOS `Cmd + Alt + P`, Windows/Linux `Ctrl + Alt + P`.
  - Stop: `F5` while a song plays, or macOS `Cmd + Alt + .`, Windows/Linux `Ctrl + Alt + .`.

## Settings

Changing `ctrmml.languageServer.path`, `args` or `env` restarts the language server. The completion settings and `command_path` apply without a restart; other `initializationOptions` keys apply after reloading the window.

| Setting | Default | Description |
| --- | --- | --- |
| `ctrmml.languageServer.path` | `""` | Path to the ctrmml-lsp binary. If empty, the extension downloads it automatically. |
| `ctrmml.languageServer.args` | `[]` | Command-line arguments passed to ctrmml-lsp. |
| `ctrmml.languageServer.env` | `{}` | Extra environment variables passed to ctrmml-lsp. |
| `ctrmml.languageServer.initializationOptions` | `null` | Initialization options for ctrmml-lsp. |
| `ctrmml.completion.arpeggio.enabled` | `false` | Enable arpeggio (broken-chord) completions when typing a note letter on a track line. |
| `ctrmml.completion.arpeggio.pattern` | `"up"` | Traversal pattern for arpeggio completions: `up`, `down`, `updown`, `downup`, or `alberti`. Only used when arpeggio is enabled. |
| `ctrmml.completion.chordStackMode` | `"stack_up"` | How chord and dyad completion bodies are voiced: `stack_up` (octave-carrying) or `plain` (close voicing). |
| `ctrmml.completion.fmPickerHierarchy` | `"auto"` | Style of the FM instrument picker on `@N fm` lines. `auto` and `on` give the two-step file → patch picker, `off` a flat list. |

`ctrmml.languageServer.initializationOptions` is merged over the `ctrmml.completion.*` settings and wins per field (snake_case or camelCase spelling), and may also carry other server options such as `command_path`.

## Install

Download the latest VSIX from GitHub Releases:
https://github.com/ulalume/vscode-ctrmml/releases/latest

Install it in VS Code:

```sh
code --install-extension /path/to/vscode-ctrmml-vX.Y.Z.vsix
```

Or use the UI:

- Extensions view -> "..." menu -> Install from VSIX...

## Build

Needs Emscripten, CMake and wasm-pack.

```sh
npm ci
npm run shared   # fills vendor/ from megamml and ctrmml-cmd
npm run compile
npm test         # opens a VS Code window
```

## Dependencies

- language-server: https://github.com/ulalume/language-server-ctrmml
- cmd: https://github.com/ulalume/ctrmml-cmd
- views: https://github.com/ulalume/megamml (`shared/`)
- ym2612_format: https://github.com/ulalume/ym2612_format

## License

MIT. The licenses of the components are in [licenses/THIRD_PARTY_NOTICES.md](licenses/THIRD_PARTY_NOTICES.md).
