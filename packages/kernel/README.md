# `@knit-os/kernel`

SQLite-backed tasks, a single-slot agent scheduler, and source comparison providers. A task records the goal, bounded local source excerpts, checkpoints, the draft, and reviewer edits. Agent attempts carry independent lifecycle and usage records.

The `TaskKernel` exposes creation, pause, resume, stop, fork, review, and continuation. On service startup, interrupted attempts wait for the user to resume. An already verified remote result resumes by preparing the local review table. Each new remote request requires approval of its task revision.

The demo provider compares labeled text fields from local excerpts. The OpenAI provider accepts the selected excerpts and returns typed comparison cells. The kernel verifies every cell against its saved source line before adding it to the draft.
