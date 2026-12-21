# Export verification — 2026-12-21

The installed plugin identified by the user is SWA Creative Studio, v1.0.0-rc.4. Its current release ID was identical across the source inventory and archive retrieval.

| Check | Actual result |
|---|---|
| Installed release archive obtained | PASS |
| Extracted inventory | 31 files; 98,603 uncompressed file bytes |
| All extracted file paths and exact byte sizes match installed inventory | PASS |
| Per-file SHA-256 inventory calculated from original archive bytes | PASS |
| Manifest/source package validator | PASS — validated 31 files |
| Python 3.12.16, Pillow 13.0.0, PyYAML 6.0.3 baseline | Available |
| Python unit tests | PASS — 31 tests, 0 failures/errors |
| Existing benchmark plan | 45 planned, 45 NOT RUN, 0 recorded |
| Marketing Powerhouse app implementation and host integration | NOT IMPLEMENTED / NOT TESTED |
| Live generation/provider calls and paid operations | NOT RUN; no charges requested |
| Original installed plugin | Not changed |

The source folder was extracted from the release archive. Package validation and test execution were performed without changing source files; cache/writeback artifacts are not part of the handoff. This does not establish that the plugin satisfies the 45-run host acceptance benchmark or that its native ChatGPT capabilities are portable to a web application.
