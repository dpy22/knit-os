# `@knit-os/daemon`

Local Node service for the KnitOS graph workspace. It listens on `127.0.0.1:4317`. The Vite development server proxies `/api` on port `5173`. A production start serves the built desktop and API on the daemon port.

The API exposes a graph snapshot, node and edge and hyperedge CRUD, a multipart import, local file previews and downloads, search, and atomic batch position updates. Browser API requests are same-origin. Mutations use the `X-KnitOS-Client: workspace` request header. The service checks the loopback Host and request origin before reading API data.

An import supports up to 24 files, 12 MiB per file, and 24 MiB per batch. The daemon keeps selected files in the workspace SQLite database and returns recognized UTF-8 text for preview. File downloads use attachments.

The task API exposes task creation, review, fork, continuation, and execution controls under `/api/tasks`. `/api/tasks/events` streams task IDs for refresh. The saved task and the file graph share the configured SQLite workspace. The daemon’s `KNITOS_OPENAI_API_KEY` enables the fixed OpenAI Responses endpoint and `KNITOS_OPENAI_MODEL` sets the default model. The API reveals the configured model and destination in its settings response.
