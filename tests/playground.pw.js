/* Run via playwright-cli run-code --filename=tests/playground.pw.js. */
(async page => {
  const url = new URL(page.url());
  url.hash = "";
  const expectedAssets = new Set([
    url.href,
    ...["styles.css", "playground.js", "assets/favicon.png", "assets/space-grotesk-latin.woff2"].map(path => new URL(path, url).href),
  ]);
  const button = name => page.getByRole("button", { name, exact: true });
  const source = page.locator("#pg-source");
  const sourceLines = () => source.locator(".pg-code code").allTextContents();
  const highlighted = source.locator("[aria-current=true] code");
  const receipts = page.locator("#pg-receipts");
  const threshold = page.getByRole("spinbutton", { name: "Minimum accuracy gain (pp)" });
  const script = button("clean_data.py");
  const refactor = page.getByRole("button", { name: /Refactor the cleaning script/ });
  const metrics = page.getByRole("button", { name: /Investigate metric anomalies/ });
  const byText = (scope, text) => scope.getByText(text, { exact: true });

  let viewport;
  function check(condition, message) {
    if (!condition) throw new Error(`${viewport}px · ${message}`);
  }
  async function checkSource(text, message) {
    check(await highlighted.textContent() === text, message);
  }
  async function checkWidth() {
    const fits = await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth);
    check(fits, "The page overflows its viewport horizontally");
  }
  function waitForGraphEdges() {
    return page.waitForFunction(() => {
      const canvas = document.querySelector(".pg-graph canvas");
      const pixels = canvas.getContext("2d").getImageData(0, 0, canvas.width, canvas.height).data;
      return pixels.some((value, index) => index % 4 === 3 && value > 0);
    });
  }

  await page.addInitScript(() => {
    window.playgroundCspViolations = [];
    document.addEventListener("securitypolicyviolation", event => {
      window.playgroundCspViolations.push(`${event.violatedDirective} · ${event.blockedURI}`);
    });
  });

  const verdicts = [];
  for (const width of [1280, 375]) {
    viewport = width;
    const requests = [];
    const errors = [];
    const onRequest = request => requests.push(request.url());
    const onFailure = request => errors.push(`${request.failure()?.errorText} · ${request.url()}`);
    const onResponse = response => {
      if (response.status() >= 400) errors.push(`HTTP ${response.status()} · ${response.url()}`);
    };
    const onConsole = message => {
      if (message.type() === "error") errors.push(message.text());
    };
    const onPageError = error => errors.push(error.message);
    const listeners = [
      ["request", onRequest], ["requestfailed", onFailure], ["response", onResponse],
      ["console", onConsole], ["pageerror", onPageError],
    ];
    for (const [name, handler] of listeners) page.on(name, handler);

    try {
      await page.setViewportSize({ width, height: width === 375 ? 812 : 900 });
      await page.goto(url.href);
      await page.evaluate(() => document.fonts.ready.then(() => undefined));
      await checkWidth();
      const start = button("Run both goals");
      const startBox = await start.boundingBox();
      check(startBox && startBox.y >= 0 && startBox.y + startBox.height <= page.viewportSize().height, "Launch action should be visible on first load");
      check(await button(".env Locked").isVisible(), "The virtual Realm should show a locked .env");
      check(await button("Simulate external send").isDisabled(), "A send needs a staged report");

      await start.evaluate(control => {
        control.addEventListener("click", () => {
          window.runningGoalsAtLaunch = document.querySelectorAll('.pg-goal-status[data-state="running"]').length;
        }, { once: true });
      });
      await start.click();
      check(await page.evaluate(() => window.runningGoalsAtLaunch) === 2, "Both Goals must be running at launch");
      await byText(refactor, "Staged").waitFor();
      check(await byText(metrics, "Staged").isVisible(), "Both isolated Overlays should stage a change");
      check(await byText(metrics, "Overlay A").isVisible() && await byText(refactor, "Overlay B").isVisible(), "Goals need different Overlays");
      check(await page.getByRole("button", { name: "accuracy.md" }).count() === 0, "The report must stay out of the main directory until commit");
      await page.getByRole("button", { name: "Effect receipts 1", exact: true }).click();
      check(await byText(receipts, "DLP blocked a protected read").isVisible(), "A default protected read must be recorded");
      check(await page.getByRole("dialog").count() === 0, "Ring 0 must run without approval");

      for (const [name, line] of [
        ["Baseline accuracy, 81%", "accuracy: 0.81"],
        ["Candidate accuracy, 86%", "accuracy: 0.86"],
        ["Accuracy gain, +5 pp", "accuracy: 0.86"],
        ["Review decision, Meets threshold", "accuracy: 0.86"],
      ]) {
        await button(name).click();
        await checkSource(line, `${name} should open its original source`);
      }
      if (width === 375) {
        check(await page.locator("#pg-inspector-title").evaluate(node => node === document.activeElement), "The stacked inspector should receive focus");
        await button("Back to workspace").click();
        check(await button("Review decision, Meets threshold").evaluate(node => node === document.activeElement), "Back should restore the originating result");
      }

      await button("Accuracy gain, +5 pp").click();
      await button("Graph").click();
      const graph = page.getByRole("group", { name: "Projected causal graph" });
      await graph.waitFor();
      check(await graph.getByText(/^Subtract baseline from candidate/).count() === 1, "The graph should include the calculation");
      await waitForGraphEdges();
      await graph.getByRole("button", { name: /run-07.log/ }).click();
      await checkSource("accuracy: 0.81", "The graph should link the baseline input to the original line");
      await button("Review decision, Meets threshold").click();
      const roots = graph.locator(".pg-graph-level").first().locator(".pg-graph-node");
      const tops = await roots.evaluateAll(nodes => nodes.map(node => node.offsetTop));
      check(tops.length === 3 && new Set(tops).size === 1, "The three sources at the same causal depth must stay on one row");
      await checkWidth();

      const findings = page.locator("#pg-findings tr");
      await findings.evaluateAll(rows => { window.findingsBeforeRerun = rows; });
      await threshold.fill("101");
      await button("Surgical re-run").click();
      check(await threshold.evaluate(input => !input.validity.valid), "Out-of-range thresholds should be rejected");
      check(await button("Review decision, Meets threshold").isVisible(), "Invalid input must leave the report untouched");
      await threshold.fill("7");
      await button("Surgical re-run").click();
      check(await page.locator("#pg-rerun-status").textContent() === "1 row refreshed · 3 rows kept", "Only the dependent decision should be refreshed");
      const replacements = await findings.evaluateAll(rows => rows.map((row, index) => row !== window.findingsBeforeRerun[index]));
      check(replacements.join(",") === "false,false,false,true", "Independent output rows must keep their DOM identity");
      await button("Review decision, Flag for review").click();
      await button("Chain").click();
      check(await byText(page.locator("#pg-trace-content"), "human_delta").isVisible(), "The revised decision should trace the human edit");

      await threshold.fill("6");
      await button("Surgical re-run").click();
      await button("Graph").click();
      await waitForGraphEdges();
      const routedAroundCard = await graph.evaluate(root => {
        const canvas = root.querySelector("canvas");
        const { top, left, width, height } = canvas.getBoundingClientRect();
        const levels = root.querySelectorAll(".pg-graph-level");
        const card = levels[2].querySelector(".pg-graph-node").getBoundingClientRect();
        const centerY = Math.floor((card.top + card.height / 2 - top) * canvas.height / height);
        const cardRight = Math.ceil((card.right - left) * canvas.width / width);
        const row = canvas.getContext("2d").getImageData(0, centerY, canvas.width, 1).data;
        const hasInk = bytes => bytes.some((value, index) => index % 4 === 3 && value > 0);
        return !hasInk(row.subarray(0, cardRight * 4)) && hasInk(row.subarray(cardRight * 4));
      });
      check(routedAroundCard, "An edge that skips a causal level must stay visible beside the intervening card");
      await button("Chain").click();

      await button(".env Locked").click();
      check(await byText(receipts, "dlp_blocked").count() === 2, "A manual protected read must also add a receipt");
      await button("Provenance").click();
      check(await byText(source, "Locked by Realm policy.").isVisible() && (await sourceLines()).length === 0, "Protected contents should never appear");

      const send = button("Simulate external send");
      await send.click();
      const approval = page.getByRole("dialog", { name: "Approve a simulated send?" });
      check(await byText(approval, "review@example.invalid").isVisible(), "Approval must show the simulated destination");
      check((await approval.locator("pre").innerText()).includes("Review decision: Flag for review"), "Approval must show the exact current payload");
      await checkWidth();
      await button("Deny").click();
      check(await byText(receipts, "Simulated send denied").isVisible(), "Denial must be recorded");
      await send.click();
      await button("Approve simulation").click();
      check(await byText(receipts, "Simulated send approved").isVisible(), "Approval must be recorded");
      const approveCount = await byText(receipts, "Simulated send approved").count();
      await send.click();
      await page.keyboard.press("Escape");
      check(await byText(receipts, "Simulated send denied").count() === 2 && await byText(receipts, "Simulated send approved").count() === approveCount,
        "Escape must dismiss and deny the pending send");

      await script.click();
      const original = await sourceLines();
      await refactor.click();
      const diffRows = page.getByRole("list", { name: "Interactive cleaning script diff" }).getByRole("button");
      check(await diffRows.count() === 7, "The script Diff should include added, removed and context lines");
      for (const row of await diffRows.all()) {
        const kind = await row.getAttribute("data-kind");
        await row.click();
        await checkSource(await row.locator("code").textContent(), "Every diff row should highlight the matching snapshot line");
        const expected = kind === "added" ? "Overlay B · staged" : "Overlay B · base";
        check(await byText(source, expected).isVisible(), "A diff line must be attributed to the correct snapshot");
      }
      await script.click();
      check((await sourceLines()).join("\n") === original.join("\n"), "Staged script changes must stay out of the main directory");

      await button("Commit overlay").click();
      const rewritten = await sourceLines();
      check(rewritten.join("\n") !== original.join("\n") && rewritten.length === 5, "The new script must become visible atomically");
      check(await byText(source, "Main · r1").isVisible(), "The main directory should advance to r1");
      await metrics.click();
      await button("Commit overlay").click();
      check(await byText(source, "Main · r2").isVisible() && await button("accuracy.md").isVisible(), "The independent report must merge without affecting the script");
      check((await sourceLines()).includes("Minimum accuracy gain: 6 pp"), "The committed report must contain the revised threshold");
      await button("Rollback last commit").click();
      check(await button("accuracy.md").count() === 0, "Rollback should remove the newly added report");
      await script.click();
      check((await sourceLines()).join("\n") === rewritten.join("\n"), "The earlier script commit should survive the first rollback");
      await button("Rollback last commit").click();
      check(await byText(source, "Main · r0").isVisible() && (await sourceLines()).join("\n") === original.join("\n"),
        "The second rollback must restore the exact original script");
      check(await button("Rollback last commit").isDisabled(), "The original workspace has no earlier commit to roll back");
      await page.getByRole("button", { name: /Effect receipts/ }).click();
      check(await byText(receipts, "Overlay committed").count() === 2 && await byText(receipts, "Snapshot restored").count() === 2,
        "Commits and rollbacks must both leave audit receipts");

      await button("Reset").click();
      await start.click();
      await button("Reset").click();
      await page.waitForTimeout(900);
      check(await start.isEnabled() && await byText(refactor, "Ready to run").isVisible(), "Reset must discard staged results and pending runs");
      check(await button("Effect receipts 0").isVisible() && await button("Rollback last commit").isDisabled(), "Reset must clear receipts and snapshots");
      await checkWidth();

      const violations = await page.evaluate(() => window.playgroundCspViolations);
      check(violations.length === 0, `CSP violations: ${violations.join(" | ")}`);
      check(errors.length === 0, `Browser errors: ${errors.join(" | ")}`);
      const unexpected = requests.filter(request => !expectedAssets.has(request));
      check(!unexpected.length, `Unexpected requests: ${unexpected.join(" | ")}`);
      check(requests.includes(new URL("playground.js", url).href), "The Playground should load from a same-origin script");
      verdicts.push(`${width}px · complete flow, 0 browser errors, 0 CSP violations, 0 external requests`);
    } finally {
      for (const [name, handler] of listeners) page.off(name, handler);
    }
  }
  return verdicts;
})
