"use strict";

const baselinePath = "logs/run-07.log";
const candidatePath = "logs/run-08.log";
const scriptPath = "scripts/clean_data.py";
const reportPath = "reports/accuracy.md";
const lockedPath = ".env";
const initialThreshold = 4;
const simulatedRecipient = "review@example.invalid";

const initialFiles = Object.freeze({
  [baselinePath]: Object.freeze(["run: baseline-07", "split: validation", "rows: 120", "accuracy: 0.81"]),
  [candidatePath]: Object.freeze(["run: candidate-08", "split: validation", "rows: 120", "accuracy: 0.86"]),
  [scriptPath]: Object.freeze([
    "def clean(rows):",
    '    values = [row.get("value") for row in rows]',
    "    return [value for value in values if value is not None]",
  ]),
});

const refactoredScript = Object.freeze([
  "def clean(rows):",
  "    return [",
  '        row["value"] for row in rows',
  '        if row.get("value") is not None',
  "    ]",
]);

const goalSpecs = {
  metrics: { overlayName: "Overlay A", output: reportPath, delay: 550, run: calculateMetrics },
  script: { overlayName: "Overlay B", output: scriptPath, delay: 850, run: refactorScript },
};

function createDemo() {
  return {
    main: initialFiles,
    snapshots: [],
    nextRevision: 1,
    goals: Object.fromEntries(Object.keys(goalSpecs).map(id => [id, {
      id,
      phase: "idle",
      events: new Map(),
    }])),
    goalId: "metrics",
    panel: "provenance",
    view: "chain",
    selection: { path: baselinePath, previewGoal: "metrics" },
    receipts: [],
    pendingSend: null,
  };
}

let demo = createDemo();
const pg = name => document.getElementById(`pg-${name}`);
const goalButtons = [...document.querySelectorAll("[data-goal]")];
const stackedInspector = window.matchMedia("(max-width: 61rem)");
let inspectorTrigger;
let graphObserver;

function fileName(path) {
  return path.split("/").at(-1);
}

function capture(goal, kind, label, parents = [], source) {
  const id = `${goal.id}-${goal.events.size + 1}`;
  const event = { id, kind, label, parents, source };
  goal.events.set(id, event);
  return id;
}

function captureLine(goal, kind, path, line, parents = []) {
  const { name, base, writes } = goal.overlay;
  const isWrite = kind === "file_write";
  const source = {
    path,
    line,
    content: isWrite ? writes[path] : base[path],
    version: `${name} · ${isWrite ? "staged" : "base"}`,
  };
  return capture(goal, kind, `${fileName(path)} · line ${line}`, parents, source);
}

function trace(goal, eventId) {
  const ordered = new Map();
  function visit(id) {
    if (ordered.has(id)) return;
    const event = goal.events.get(id);
    event.parents.forEach(visit);
    ordered.set(id, event);
  }
  visit(eventId);
  return [...ordered.values()];
}

function metricFinding(goal, key, label, value, parents) {
  const event = capture(goal, "artifact_emit", `${label} · ${value}`, parents);
  return { key, label, value, event };
}

function decisionFinding(goal) {
  const result = goal.gain >= goal.threshold ? "Meets threshold" : "Flag for review";
  return metricFinding(goal, "decision", "Review decision", result, [goal.rule, goal.comparison]);
}

function stageReport(goal) {
  goal.overlay.writes[reportPath] = Object.freeze([
    "# Accuracy review",
    ...goal.findings.map(({ label, value }) => `${label}: ${value}`),
    `Minimum accuracy gain: ${goal.threshold} pp`,
  ]);
}

function calculateMetrics(goal) {
  const inputs = [baselinePath, candidatePath].map(path => {
    const content = goal.overlay.base[path];
    const index = content.findIndex(line => line.startsWith("accuracy: "));
    const accuracy = Number(content[index].split(": ")[1]);
    return { accuracy, event: captureLine(goal, "file_read", path, index + 1) };
  });
  const [baseline, candidate] = inputs;

  goal.gain = Math.round((candidate.accuracy - baseline.accuracy) * 100);
  const gainValue = `${goal.gain > 0 ? "+" : ""}${goal.gain} pp`;
  goal.comparison = capture(goal, "calculate", "Subtract baseline from candidate", inputs.map(input => input.event));
  goal.threshold = initialThreshold;
  goal.rule = capture(goal, "criterion", `Minimum gain ${goal.threshold} pp`);
  goal.findings = [
    metricFinding(goal, "baseline", "Baseline accuracy", `${baseline.accuracy * 100}%`, [baseline.event]),
    metricFinding(goal, "candidate", "Candidate accuracy", `${candidate.accuracy * 100}%`, [candidate.event]),
    metricFinding(goal, "gain", "Accuracy gain", gainValue, [goal.comparison]),
    decisionFinding(goal),
  ];
  stageReport(goal);
}

function refactorScript(goal) {
  const original = goal.overlay.base[scriptPath];
  const firstChange = original.findIndex((line, index) => line !== refactoredScript[index]);
  const reads = original.map((_, index) => captureLine(goal, "file_read", scriptPath, index + 1));
  const rewrite = capture(goal, "refactor", "Combine extraction and filtering", reads.slice(firstChange));

  goal.overlay.writes[scriptPath] = refactoredScript;
  const oldRows = original.map((text, index) => ({
    kind: index < firstChange ? "context" : "removed",
    line: index + 1,
    text,
    source: reads[index],
  }));
  const newRows = refactoredScript.slice(firstChange).map((text, index) => {
    const line = firstChange + index + 1;
    return { kind: "added", line, text, source: captureLine(goal, "file_write", scriptPath, line, [rewrite]) };
  });
  goal.diff = [...oldRows, ...newRows].map(({ kind, line, text, source }) => ({
    kind,
    line,
    text,
    event: capture(goal, "artifact_emit", `${kind} · line ${line}`, [source]),
  }));
}

function recordReceipt(receipt) {
  demo.receipts.push({ ...receipt, sequence: demo.receipts.length + 1 });
  pg("receipt-count").textContent = demo.receipts.length;
}

function blockProtectedRead(path) {
  if (path !== lockedPath) return false;
  recordReceipt({
    ring: 1,
    title: "DLP blocked a protected read",
    decision: "dlp_blocked",
    destination: "Cloud model preview (simulated)",
    summary: `Realm policy stopped the ${path} read before any file contents could enter the payload.`,
  });
  return true;
}

function sameContent(left, right) {
  return left === right || Boolean(left && right && left.length === right.length && left.every((line, index) => line === right[index]));
}

function pendingWrites({ overlay }) {
  return Object.entries(overlay.writes).filter(([path, contents]) => !sameContent(demo.main[path], contents));
}

function element(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function button(className, text) {
  const node = element("button", className, text);
  node.type = "button";
  return node;
}

function pressed(node, selected) {
  node.setAttribute("aria-pressed", String(selected));
}

function announce(message) {
  pg("announcement").textContent = message;
}

function renderTree() {
  const revision = demo.snapshots.at(-1)?.revision ?? 0;
  pg("main-revision").textContent = `Main · r${revision}`;
  const tree = element("ul", "pg-tree");
  tree.setAttribute("role", "list");

  function appendFile(parent, path) {
    const item = element("li");
    const control = button("pg-file", fileName(path));
    control.dataset.file = path;
    control.setAttribute("aria-controls", "pg-source");
    if (path === lockedPath) control.append(element("small", null, "Locked"));
    control.addEventListener("click", () => {
      demo.selection = { path };
      demo.panel = blockProtectedRead(path) ? "receipts" : "provenance";
      renderInspector();
      if (demo.panel === "receipts") announce("Protected read blocked. An effect receipt was recorded.");
      revealInspector(control);
    });
    item.append(control);
    parent.append(item);
  }

  for (const folder of ["logs", "scripts", "reports"]) {
    const paths = Object.keys(demo.main).filter(path => path.startsWith(`${folder}/`));
    if (!paths.length) continue;
    const item = element("li");
    const children = element("ul", "pg-tree");
    children.setAttribute("role", "list");
    item.append(element("span", "pg-folder", `${folder}/`), children);
    tree.append(item);
    paths.forEach(path => appendFile(children, path));
  }
  appendFile(tree, lockedPath);
  pg("files").replaceChildren(tree);
}

function renderGoals() {
  const goals = Object.values(demo.goals);
  const selected = demo.goals[demo.goalId];
  const running = goals.filter(goal => goal.phase === "running").length;
  const staged = goals.filter(goal => goal.phase === "ready" && pendingWrites(goal).length);
  pg("run-status").textContent = ["Two isolated Overlays", "1 still running", "2 running in parallel"][running];
  pg("run").disabled = selected.phase !== "idle";
  pg("run").textContent = running ? "Goals running" : selected.phase === "idle" ? "Run both goals" : "Goals complete";

  for (const control of goalButtons) {
    const goal = demo.goals[control.dataset.goal];
    const status = control.querySelector(".pg-goal-status");
    status.dataset.state = goal.phase;
    status.textContent = { idle: "Ready to run", running: "Running", ready: staged.includes(goal) ? "Staged" : "Committed" }[goal.phase];
    pressed(control, goal === selected);
    pg(goal.id).hidden = goal !== selected || goal.phase !== "ready";
  }

  pg("run-note").hidden = selected.phase === "ready";
  if (selected.phase === "running") {
    pg("run-note").textContent = `${selected.overlay.name} is processing local files in Ring 0.`;
  } else if (selected.phase === "idle") {
    pg("run-note").textContent = "Run both goals to audit two experiment logs and simplify the script in separate copy-on-write Overlays.";
  }
  pg("send").disabled = demo.goals.metrics.phase !== "ready";
  pg("commit").disabled = !staged.includes(selected);
  pg("rollback").disabled = !demo.snapshots.length;
}

function evidenceControl(goal, eventId, className, text) {
  const control = button(className, text);
  control.dataset.evidence = eventId;
  control.setAttribute("aria-controls", "pg-provenance");
  control.addEventListener("click", () => inspectEvidence(goal, eventId, control));
  return control;
}

function findingRow(goal, finding) {
  const row = element("tr");
  row.dataset.finding = finding.key;
  const heading = element("th", null, finding.label);
  heading.scope = "row";
  const cell = element("td");
  const control = evidenceControl(goal, finding.event, "pg-result", finding.value);
  control.setAttribute("aria-label", `${finding.label}, ${finding.value}`);
  cell.append(control);
  row.append(heading, cell);
  return row;
}

function renderDiff(goal) {
  const rows = goal.diff.map(row => {
    const item = element("li");
    const control = evidenceControl(goal, row.event);
    const sign = { context: " ", removed: "−", added: "+" }[row.kind];
    control.dataset.kind = row.kind;
    control.setAttribute("aria-label", `${row.kind} line ${row.line}, ${row.text.trim()}`);
    const number = element("span", null, row.line);
    const marker = element("span", null, sign);
    number.setAttribute("aria-hidden", "true");
    marker.setAttribute("aria-hidden", "true");
    control.append(number, marker, element("code", null, row.text));
    item.append(control);
    return item;
  });
  pg("diff").replaceChildren(...rows);
}

function defaultEvidence(goal) {
  return goal.id === "metrics" ? goal.findings[0].event : goal.diff.find(row => row.kind === "added").event;
}

function selectEvidence(goal, eventId) {
  const events = trace(goal, eventId);
  const source = events.findLast(event => event.source);
  demo.selection = { goalId: goal.id, eventId, sourceId: source.id };
  demo.panel = "provenance";
}

function inspectEvidence(goal, id, trigger) {
  selectEvidence(goal, id);
  renderInspector();
  const source = goal.events.get(demo.selection.sourceId).source;
  announce(`Showing evidence from ${source.path}, line ${source.line}.`);
  revealInspector(trigger);
}

function selectGoal(id) {
  demo.goalId = id;
  const goal = demo.goals[id];
  if (goal.phase === "ready") {
    selectEvidence(goal, defaultEvidence(goal));
  } else {
    demo.selection = { path: id === "metrics" ? baselinePath : scriptPath, previewGoal: id };
    demo.panel = "provenance";
  }
  renderGoals();
  renderInspector();
}

function startGoals() {
  const goals = Object.values(demo.goals);
  if (goals.some(goal => goal.phase !== "idle")) return;

  const run = demo;
  for (const goal of goals) {
    const spec = goalSpecs[goal.id];
    goal.overlay = { name: spec.overlayName, base: demo.main, writes: {} };
    goal.phase = "running";
    goal.timer = window.setTimeout(() => {
      if (demo !== run) return;
      spec.run(goal);
      goal.phase = "ready";
      if (goal.id === "metrics") {
        pg("findings").replaceChildren(...goal.findings.map(finding => findingRow(goal, finding)));
      } else {
        renderDiff(goal);
      }
      if (demo.panel === "provenance" && demo.selection.previewGoal === goal.id) {
        selectEvidence(goal, defaultEvidence(goal));
      }
      renderGoals();
      renderInspector();
      if (goals.every(item => item.phase === "ready")) announce("Both goals are staged in separate Overlays.");
    }, spec.delay);
  }

  if (!demo.receipts.some(receipt => receipt.decision === "dlp_blocked")) blockProtectedRead(lockedPath);
  renderGoals();
  renderInspector();
  announce("Two goals running in parallel in Ring 0. A simulated Ring 1 protected read was blocked.");
  if (stackedInspector.matches) {
    pg("goals-title").focus({ preventScroll: true });
    pg("goals-title").scrollIntoView({ block: "start" });
  }
}

function rerunMetrics(event) {
  event.preventDefault();
  const goal = demo.goals.metrics;
  const threshold = pg("threshold").valueAsNumber;
  if (goal.phase !== "ready" || !pg("threshold").validity.valid || threshold === goal.threshold) return;

  const priorRule = goal.rule;
  goal.rule = capture(goal, "human_delta", `Minimum gain changed from ${goal.threshold} to ${threshold} pp`, [priorRule]);
  goal.threshold = threshold;

  let updated = 0;
  goal.findings = goal.findings.map(finding => {
    const affected = trace(goal, finding.event).some(entry => entry.id === priorRule);
    if (!affected) return finding;
    const revised = decisionFinding(goal);
    const row = findingRow(goal, revised);
    row.dataset.updated = "";
    pg("findings").querySelector(`[data-finding="${finding.key}"]`).replaceWith(row);
    if (demo.selection.eventId === finding.event) {
      const panel = demo.panel;
      selectEvidence(goal, revised.event);
      demo.panel = panel;
    }
    updated += 1;
    return revised;
  });
  stageReport(goal);

  const message = `${updated} row refreshed · ${goal.findings.length - updated} rows kept`;
  pg("rerun-status").textContent = message;
  if (document.activeElement === pg("rerun")) pg("threshold").focus({ preventScroll: true });
  pg("rerun").disabled = true;
  renderGoals();
  renderInspector();
  announce(message);
}

function applyFileChange(title, snapshot, destinationMessage, trigger) {
  const { path, revision } = snapshot;
  recordReceipt({
    ring: 1,
    title,
    decision: "user_approved",
    destination: "Virtual main directory",
    summary: destinationMessage,
    rollbackRef: `Snapshot before r${revision}`,
  });
  pg("change-status").textContent = destinationMessage;
  demo.selection = { path };
  demo.panel = "provenance";
  renderTree();
  renderGoals();
  renderInspector();
  announce(destinationMessage);
  revealInspector(trigger);
}

function commitOverlay() {
  const goal = demo.goals[demo.goalId];
  if (goal.phase !== "ready") return;
  const writes = pendingWrites(goal);
  if (!writes.length) return;
  if (writes.some(([path]) => !sameContent(demo.main[path], goal.overlay.base[path]))) {
    const message = "Main has changed since this Overlay was created. Its staged changes are still intact.";
    pg("change-status").textContent = message;
    announce(message);
    return;
  }

  const changes = Object.fromEntries(writes);
  const snapshot = {
    revision: demo.nextRevision++,
    main: demo.main,
    base: goal.overlay.base,
    goalId: goal.id,
    path: goalSpecs[goal.id].output,
  };
  demo.snapshots.push(snapshot);
  demo.main = Object.freeze({ ...demo.main, ...changes });
  goal.overlay.base = Object.freeze({ ...goal.overlay.base, ...changes });
  applyFileChange("Overlay committed", snapshot, `${snapshot.path} committed to main · r${snapshot.revision}`, pg("commit"));
}

function rollbackCommit() {
  const snapshot = demo.snapshots.pop();
  if (!snapshot) return;
  demo.main = snapshot.main;
  demo.goals[snapshot.goalId].overlay.base = snapshot.base;
  const revision = demo.snapshots.at(-1)?.revision ?? 0;
  applyFileChange("Snapshot restored", snapshot, `Main restored to r${revision} from the pre-commit snapshot.`, pg("rollback"));
}

function requestSend() {
  const goal = demo.goals.metrics;
  if (goal.phase !== "ready" || demo.pendingSend) return;
  const payload = goal.overlay.writes[reportPath].join("\n");
  demo.pendingSend = { destination: simulatedRecipient, payload };
  pg("recipient").textContent = simulatedRecipient;
  pg("payload").textContent = payload;
  pg("approval").showModal();
}

function decideSend(approved) {
  const request = demo.pendingSend;
  if (!request) return;
  demo.pendingSend = null;
  pg("approval").close();
  recordReceipt({
    ring: 2,
    title: approved ? "Simulated send approved" : "Simulated send denied",
    decision: approved ? "user_approved" : "user_denied",
    destination: request.destination,
    summary: approved
      ? `The approved report (${request.payload.split("\n").length} lines) stayed in this tab.`
      : "The simulated payload was discarded.",
  });
  switchPanel("receipts");
  announce(approved ? "Simulated send approved." : "Simulated send denied.");
  revealInspector(pg("send"));
}

function renderSource(source) {
  const container = pg("source");
  const heading = element("div", "pg-source-header");
  const location = source.line ? `${source.path} · L${source.line}` : source.path;
  heading.append(element("code", null, location), element("span", "pg-caption", source.version));
  if (!source.content) {
    const message = source.path === lockedPath ? "Locked by Realm policy." : "This file is absent from the current main directory.";
    container.replaceChildren(heading, element("p", "pg-caption", message));
    return;
  }

  const list = element("ol", "pg-code");
  list.setAttribute("role", "list");
  list.setAttribute("aria-label", `Source lines for ${source.path}`);
  source.content.forEach((text, index) => {
    const line = element("li");
    if (index + 1 === source.line) line.setAttribute("aria-current", "true");
    const number = element("span", "pg-line-number", index + 1);
    number.setAttribute("aria-label", `Line ${index + 1}`);
    line.append(number, element("code", null, text));
    list.append(line);
  });
  container.replaceChildren(heading, list);
}

function renderTraceSource(goal) {
  const { sourceId } = demo.selection;
  renderSource(goal.events.get(sourceId).source);
  for (const control of pg("trace-content").querySelectorAll("[data-source]")) {
    pressed(control, control.dataset.source === sourceId);
  }
}

function traceNode(goal, event, className) {
  if (!event.source) return element("span", className, event.label);
  const control = button(className, event.label);
  control.dataset.source = event.id;
  control.setAttribute("aria-controls", "pg-source");
  control.addEventListener("click", () => {
    demo.selection.sourceId = event.id;
    renderTraceSource(goal);
    announce(`Showing ${event.source.path}, line ${event.source.line}.`);
  });
  return control;
}

function renderChain(goal, events) {
  const list = element("ol", "pg-chain");
  list.setAttribute("role", "list");
  for (const event of events) {
    const item = element("li");
    item.append(element("span", "pg-event-kind", event.kind), traceNode(goal, event));
    list.append(item);
  }
  pg("trace-content").replaceChildren(list);
}

function drawEdges(graph, canvas, events, nodes, depth) {
  const bounds = canvas.getBoundingClientRect();
  if (!bounds.width || !bounds.height) return;
  const scale = window.devicePixelRatio || 1;
  const styles = getComputedStyle(graph);
  const gutterX = bounds.width - Number.parseFloat(styles.paddingRight) / 2;
  canvas.width = Math.round(bounds.width * scale);
  canvas.height = Math.round(bounds.height * scale);
  const context = canvas.getContext("2d");
  context.scale(scale, scale);
  context.strokeStyle = styles.getPropertyValue("--pg-edge");
  context.lineWidth = 1.2;
  context.lineJoin = "round";

  for (const event of events) {
    const child = nodes.get(event.id).getBoundingClientRect();
    const endX = child.left + child.width / 2 - bounds.left;
    const endY = child.top - bounds.top - 2;
    for (const parentId of event.parents) {
      const parent = nodes.get(parentId).getBoundingClientRect();
      const startX = parent.left + parent.width / 2 - bounds.left;
      const startY = parent.bottom - bounds.top;
      context.beginPath();
      context.moveTo(startX, startY);
      if (depth.get(event.id) - depth.get(parentId) === 1) {
        const middle = (startY + endY) / 2;
        context.bezierCurveTo(startX, middle, endX, middle, endX, endY);
      } else {
        // Route edges that skip a level around the intervening cards.
        context.lineTo(startX, startY + 6);
        context.lineTo(gutterX, startY + 6);
        context.lineTo(gutterX, endY - 6);
        context.lineTo(endX, endY - 6);
        context.lineTo(endX, endY);
      }
      context.moveTo(endX - 3, endY - 4);
      context.lineTo(endX, endY);
      context.lineTo(endX + 3, endY - 4);
      context.stroke();
    }
  }
}

function renderGraph(goal, events) {
  const graph = element("div", "pg-graph");
  graph.setAttribute("role", "group");
  graph.setAttribute("aria-label", "Projected causal graph");
  const canvas = element("canvas");
  canvas.setAttribute("aria-hidden", "true");
  graph.append(canvas);

  const depth = new Map();
  const nodes = new Map();
  const levels = [];
  for (const event of events) {
    const layer = Math.max(0, ...event.parents.map(parent => depth.get(parent) + 1));
    depth.set(event.id, layer);
    levels[layer] ??= element("div", "pg-graph-level");
    const node = traceNode(goal, event, "pg-graph-node");
    node.append(element("span", "pg-event-kind", event.kind));
    if (event.parents.length) {
      const detailsId = `pg-parents-${event.id}`;
      const parents = event.parents.map(id => goal.events.get(id).label);
      const details = element("span", "visually-hidden", `Depends on ${parents.join(", ")}.`);
      details.id = detailsId;
      node.setAttribute("aria-describedby", detailsId);
      levels[layer].append(details);
    }
    nodes.set(event.id, node);
    levels[layer].append(node);
  }
  graph.append(...levels);
  pg("trace-content").replaceChildren(graph);
  graphObserver = new ResizeObserver(() => drawEdges(graph, canvas, events, nodes, depth));
  graphObserver.observe(graph);
}

function renderReceipts() {
  const container = pg("receipts");
  if (!demo.receipts.length) {
    container.replaceChildren(element("p", "pg-caption", "Select the locked .env file or run both goals to see an effect receipt."));
    return;
  }

  const list = element("ol", "pg-receipt-list");
  list.setAttribute("role", "list");
  for (const receipt of demo.receipts.toReversed()) {
    const item = element("li");
    const meta = element("p", "pg-caption", `#${receipt.sequence} · Ring ${receipt.ring} · `);
    meta.append(element("code", null, receipt.decision));
    item.append(
      meta,
      element("h4", null, receipt.title),
      element("p", "pg-caption", receipt.destination),
      element("p", null, receipt.summary),
    );
    if (receipt.rollbackRef) item.append(element("p", "pg-caption", receipt.rollbackRef));
    list.append(item);
  }
  container.replaceChildren(list);
}

function renderInspector() {
  graphObserver?.disconnect();
  const { panel, view, selection } = demo;
  const provenance = panel === "provenance";
  pressed(pg("provenance-button"), provenance);
  pressed(pg("receipts-button"), !provenance);
  pg("provenance").hidden = !provenance;
  pg("receipts").hidden = provenance;

  for (const control of document.querySelectorAll("[data-file]")) {
    pressed(control, control.dataset.file === selection.path);
  }
  for (const control of document.querySelectorAll("[data-evidence]")) {
    pressed(control, provenance && control.dataset.evidence === selection.eventId);
  }

  if (!provenance) {
    renderReceipts();
    return;
  }
  pg("trace").hidden = !selection.eventId;
  if (selection.eventId) {
    const goal = demo.goals[selection.goalId];
    const events = trace(goal, selection.eventId);
    pressed(pg("chain-button"), view === "chain");
    pressed(pg("graph-button"), view === "graph");
    if (view === "graph") renderGraph(goal, events);
    else renderChain(goal, events);
    renderTraceSource(goal);
    return;
  }

  pg("trace-content").replaceChildren();
  const revision = demo.snapshots.at(-1)?.revision ?? 0;
  renderSource({ path: selection.path, content: demo.main[selection.path], version: `Main · r${revision}` });
}

function switchPanel(panel) {
  demo.panel = panel;
  renderInspector();
}

function revealInspector(trigger) {
  if (!stackedInspector.matches) return;
  inspectorTrigger = trigger;
  pg("back").hidden = false;
  const title = pg("inspector-title");
  title.focus({ preventScroll: true });
  title.closest(".pg-inspector").scrollIntoView({ block: "start" });
}

function resetDemo() {
  for (const goal of Object.values(demo.goals)) window.clearTimeout(goal.timer);
  if (pg("approval").open) pg("approval").close();
  demo = createDemo();
  inspectorTrigger = undefined;
  pg("back").hidden = true;
  pg("criteria").reset();
  pg("rerun").disabled = true;
  pg("findings").replaceChildren();
  pg("diff").replaceChildren();
  pg("rerun-status").textContent = "";
  pg("receipt-count").textContent = "0";
  pg("change-status").textContent = "Main changes only after you commit an Overlay.";
  renderTree();
  renderGoals();
  renderInspector();
}

for (const control of goalButtons) {
  control.disabled = false;
  control.addEventListener("click", () => selectGoal(control.dataset.goal));
}
for (const panel of ["provenance", "receipts"]) {
  const control = pg(`${panel}-button`);
  control.disabled = false;
  control.addEventListener("click", () => switchPanel(panel));
}
for (const view of ["chain", "graph"]) {
  pg(`${view}-button`).addEventListener("click", () => {
    demo.view = view;
    renderInspector();
  });
}

pg("run").addEventListener("click", startGoals);
pg("reset").disabled = false;
pg("reset").addEventListener("click", () => {
  resetDemo();
  announce("Playground reset.");
});
pg("criteria").addEventListener("submit", rerunMetrics);
pg("threshold").addEventListener("input", () => {
  pg("rerun").disabled = pg("threshold").valueAsNumber === demo.goals.metrics.threshold;
});
pg("commit").addEventListener("click", commitOverlay);
pg("rollback").addEventListener("click", rollbackCommit);
pg("send").addEventListener("click", requestSend);
pg("deny").addEventListener("click", () => decideSend(false));
pg("approve").addEventListener("click", () => decideSend(true));
pg("approval").addEventListener("cancel", event => {
  event.preventDefault();
  decideSend(false);
});
pg("back").addEventListener("click", () => {
  const target = inspectorTrigger?.isConnected && !inspectorTrigger.disabled ? inspectorTrigger : pg("goals-title");
  target.focus();
  inspectorTrigger = undefined;
  pg("back").hidden = true;
});
stackedInspector.addEventListener("change", event => {
  if (!event.matches) {
    inspectorTrigger = undefined;
    pg("back").hidden = true;
  }
});

resetDemo();
