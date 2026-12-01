# KnitOS repository guidance

- Treat KnitOS as a user-space concept operating system for human–AI collaboration. Its scope includes the graph workspace, agent processes, task context, tool permissions, and state recovery.
- Develop for a public open-source audience. Prefer maintained dependencies and open standards. Keep the code, documentation, and examples reproducible, and describe planned and implemented features accurately.
- Keep workspace data local by default. Scope tool access to each task. Require user authorization for remote destinations and the data they receive.
- Use synthetic data and placeholders in public examples. Keep credentials, personal information, private workspace content, and machine-specific paths out of commits and release artifacts. Review the content and Git author and committer metadata before pushing.
