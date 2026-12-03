const REFRESH_MS = 60_000;
let lastFaviconState = "pending";
let isRefreshing = false;
const QUIP_POOLS = {};
let currentQuipKey = null;
let currentQuip = "";
const QUIPS = {
  no: [
    "You can go back to describing bugs as ‘doing something weird’.",
    "Go ahead, paste the entire stack trace without reading it.",
    "Your next regex can be someone else's problem.",
    "You can turn ‘make it pop’ into an actual pull request.",
    "Feel free to request a full rewrite instead of naming that variable.",
    "Your vague idea can become a very specific dependency problem.",
    "You can ask for five bullet points, then ask for three.",
    "That email can sound professional without reflecting your current mood.",
    "You can have the docs explained without making eye contact with them.",
    "Go build the app you opened this tab to avoid building.",
    "The blank page is ready for your three-word creative brief.",
    "You can ask why it works before deciding to change it anyway.",
    "Your next commit message can be more descriptive than ‘finally’.",
    "You can spend longer refining the prompt than doing the task.",
    "That screenshot can become CSS without a lengthy negotiation with flexbox.",
  ],
  yesActive: [
    "You'll have to convert ‘something's broken’ into an actual search query.",
    "Time to read the stack trace from the top, apparently.",
    "The docs are available in their original format: several thousand words.",
    "You now have to decide whether that email sounds passive-aggressive yourself.",
    "Your rubber duck is listening, but its code suggestions are limited.",
    "You've been temporarily reassigned from prompt engineering to engineering.",
    "That regex is now a closed-book exam.",
    "You can still type ‘fix this’, but your terminal will take it personally.",
    "Your next SQL query will require knowing what the tables are called.",
    "Please describe the bug to a colleague, who may ask follow-up questions.",
    "Your ‘quick prototype’ has entered its pencil-and-paper era.",
    "The blank page would like to hear one of your own ideas.",
    "You're one missing semicolon away from developing an interest in gardening.",
    "Time to discover whether ‘just center it’ is a transferable skill.",
    "Your fallback model is currently staring back at you in the monitor.",
  ],
  yesResolved: [
    "You can stop reading the docs at whatever paragraph you made it to.",
    "Go ahead and paste the error you've been developing a personal relationship with.",
    "You can ask Claude to fix whatever you fixed while it was away.",
    "Your rubber duck can return to its role as a bathroom accessory.",
    "You can close those twelve search results without admitting none of them helped.",
    "That unsent email can finally lose the phrase ‘as I already explained’.",
    "You may resume turning one small request into an entirely new architecture.",
    "Your half-written function is ready to become a prompt.",
    "You can stop pretending the coffee break was scheduled.",
    "The spreadsheet can go back to having formulas neither of you will explain to management.",
    "You can finish that side project before thinking of a better one.",
    "Your carefully typed question can finally leave the Notes app.",
    "Go turn that napkin sketch into something with a package.json.",
    "You can get a second opinion on the variable you named during the outage.",
    "You can return to saying ‘we’ when describing how you built it.",
  ],
};

const $ = (id) => document.getElementById(id);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) {
    node.className = className;
  }
  if (text) {
    node.textContent = text;
  }
  return node;
}

function clearChildren(node) {
  while (node.firstChild) {
    node.removeChild(node.firstChild);
  }
}

function browserTimeZone() {
  return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
}

function formatTimestamp(dateString, timeZone = browserTimeZone()) {
  const date = new Date(dateString);
  const day = date.toLocaleDateString("en-US", {
    timeZone,
    weekday: "long",
  });
  const calendarDate = date.toLocaleDateString("en-US", {
    timeZone,
    month: "short",
    day: "numeric",
  });
  const time = date.toLocaleTimeString("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    timeZoneName: "short",
  });

  return `${day}, ${calendarDate} · ${time}`;
}

function getStatusDotClass(level) {
  if (level === "down") {
    return "status-dot-down";
  }

  if (level === "maintenance") {
    return "status-dot-down";
  }

  if (level === "degraded") {
    return "status-dot-degraded";
  }

  return "status-dot-ok";
}

function incidentStatusText(status) {
  const normalized = status.replace(/_/g, " ");
  return normalized.charAt(0).toUpperCase() + normalized.slice(1);
}

function pickQuip(key) {
  const pool = QUIP_POOLS[key] ||= { remaining: [], last: null };
  if (pool.remaining.length === 0) {
    pool.remaining = [...QUIPS[key]];
    for (let i = pool.remaining.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [pool.remaining[i], pool.remaining[j]] = [pool.remaining[j], pool.remaining[i]];
    }
    // The next draw is at the end; keep shuffle boundaries free of repeats.
    const end = pool.remaining.length - 1;
    if (end > 0 && pool.remaining[end] === pool.last) {
      [pool.remaining[0], pool.remaining[end]] = [pool.remaining[end], pool.remaining[0]];
    }
  }
  pool.last = pool.remaining.pop();
  return pool.last;
}

function quipForPayload(payload, rotate = false) {
  const key = payload.answer !== "YES"
    ? "no"
    : payload.currently_down ? "yesActive" : "yesResolved";

  if (rotate || key !== currentQuipKey) {
    currentQuipKey = key;
    currentQuip = pickQuip(key);
  }
  return currentQuip;
}

function cssVar(name) {
  return getComputedStyle(document.documentElement)
    .getPropertyValue(name)
    .trim();
}

function faviconColor(state) {
  if (state === "yes") {
    return cssVar("--accent");
  }

  if (state === "no") {
    return cssVar("--green");
  }

  return cssVar("--muted");
}

function updateFavicon(state) {
  lastFaviconState = state;

  const canvas = document.createElement("canvas");
  canvas.width = 32;
  canvas.height = 32;

  const context = canvas.getContext("2d");
  if (!context) {
    return;
  }

  context.beginPath();
  context.arc(16, 16, 14, 0, Math.PI * 2);
  context.fillStyle = faviconColor(state);
  context.fill();

  let link = document.querySelector("link[rel='icon']");
  if (!link) {
    link = document.createElement("link");
    link.rel = "icon";
    document.head.appendChild(link);
  }

  link.href = canvas.toDataURL("image/png");
}

async function fetchStatus() {
  const params = new URLSearchParams({
    format: "json",
    tz: browserTimeZone(),
  });
  const response = await fetch(`/api/status?${params.toString()}`, {
    headers: {
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    throw new Error(`HTTP ${response.status}`);
  }

  return response.json();
}

function answerClassForPayload(payload) {
  const isResolvedIncident = payload.down && !payload.currently_down;
  if (payload.answer !== "YES") {
    return "answer-no";
  }

  return isResolvedIncident ? "answer-yes-resolved" : "answer-yes";
}

function renderStatus(answerEl, payload) {
  clearChildren(answerEl);
  answerEl.appendChild(
    el("span", `answer-word ${answerClassForPayload(payload)}`, payload.answer === "YES" ? "Yes." : "No."),
  );
}

function renderCurrentStatus(statusEl, payload) {
  clearChildren(statusEl);
  statusEl.appendChild(
    el("span", `status-dot ${getStatusDotClass(payload.current_status.level)}`),
  );
  statusEl.appendChild(document.createTextNode(payload.current_status.label));
}

function renderIncidents(incidentsEl, payload) {
  clearChildren(incidentsEl);

  if (payload.incidents.length === 0) {
    return;
  }

  incidentsEl.appendChild(el("h2", "incidents-heading", "Today's incidents"));

  payload.incidents.forEach((incident) => {
    const isResolved =
      incident.status === "resolved" || incident.status === "postmortem";
    const incidentEl = el(
      "div",
      isResolved ? "incident incident-resolved" : "incident",
    );

    incidentEl.appendChild(el("p", "incident-name", incident.name));
    incidentEl.appendChild(
      el("p", "incident-status", incidentStatusText(incident.status)),
    );
    incidentsEl.appendChild(incidentEl);
  });
}

function render(payload, { rotateQuip = false } = {}) {
  $("date").textContent = `Last checked ${formatTimestamp(payload.checked_at, payload.timezone)}`;
  $("reason").textContent = payload.reason;
  $("quip").textContent = quipForPayload(payload, rotateQuip);
  updateFavicon(payload.answer === "YES" ? "yes" : "no");

  renderStatus($("answer"), payload);
  renderCurrentStatus($("current-status"), payload);
  renderIncidents($("incidents"), payload);
  const announcement = `${payload.answer === "YES" ? "Yes" : "No"}. ${payload.reason} ${payload.current_status.label}.`;
  if ($("status-announcement").textContent !== announcement) {
    $("status-announcement").textContent = announcement;
  }
}

function renderError() {
  const answerEl = $("answer");
  const reasonEl = $("reason");
  const quipEl = $("quip");
  const statusEl = $("current-status");
  const incidentsEl = $("incidents");

  $("date").textContent = "Status check unsuccessful";
  $("status-announcement").textContent = "Live status unavailable. Try Refresh or check the official status page.";

  clearChildren(answerEl);
  answerEl.appendChild(el("span", "answer-word answer-yes-resolved", "?"));

  clearChildren(reasonEl);
  const message = el("span", "error-msg", "Live status is unavailable. ");
  const link = document.createElement("a");
  link.href = "https://status.claude.com";
  link.rel = "noopener";
  link.target = "_blank";
  link.textContent = "Check status.claude.com directly.";
  message.appendChild(link);
  reasonEl.appendChild(message);
  quipEl.textContent = "";

  clearChildren(statusEl);
  statusEl.appendChild(el("span", "status-dot status-dot-pending"));
  statusEl.appendChild(document.createTextNode("Live status temporarily unavailable"));

  clearChildren(incidentsEl);
  updateFavicon("pending");
}

async function refresh({ manual = false } = {}) {
  if (isRefreshing) {
    return;
  }

  isRefreshing = true;
  const button = $("refresh-btn");

  if (button) {
    button.disabled = true;
    button.ariaLabel = "Checking Claude status";
    button.ariaBusy = "true";
  }

  try {
    const payload = await fetchStatus();
    render(payload, { rotateQuip: manual });
  } catch {
    renderError();
  } finally {
    if (button) {
      button.disabled = false;
      button.ariaLabel = "Refresh Claude status";
      button.ariaBusy = "false";
    }

    isRefreshing = false;
  }
}

async function loadGitHubStarCount() {
  const link = $("github-star");
  const count = $("github-star-count");
  const url = `https://api.github.com/repos${link.pathname}`;

  try {
    const response = await fetch(url);
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }

    const { stargazers_count: stars } = await response.json();
    if (!Number.isSafeInteger(stars) || stars < 0) {
      throw new Error("Missing or invalid stargazers_count");
    }

    count.textContent = stars.toLocaleString();
    link.ariaLabel = `Star on GitHub (${count.textContent} ${stars === 1 ? "star" : "stars"})`;
    count.hidden = false;
  } catch (error) {
    // The repository link also works when GitHub rate-limits the count request.
    console.warn(`Could not load the GitHub star count from ${url}`, error);
  }
}

function init() {
  const button = $("refresh-btn");
  const scheme = window.matchMedia("(prefers-color-scheme: dark)");

  if (button) {
    button.addEventListener("click", () => refresh({ manual: true }));
  }

  scheme.addEventListener("change", () => updateFavicon(lastFaviconState));
  updateFavicon(lastFaviconState);
  refresh();
  setInterval(refresh, REFRESH_MS);
  loadGitHubStarCount();
}

init();

function registerWebMcp() {
  if (!navigator?.modelContext?.provideContext) {
    return;
  }

  try {
    navigator.modelContext.provideContext({
      tools: [
        {
          name: "get-claude-status",
          description:
            "Check whether Claude (claude.ai, Claude API, Claude Code) is currently down and list today's incidents. Aggregated from status.claude.com.",
          inputSchema: {
            type: "object",
            properties: {
              timezone: {
                type: "string",
                description:
                  "Optional IANA timezone name (e.g. 'America/New_York') used to decide what 'today' means. Defaults to the browser timezone.",
              },
            },
          },
          async execute(input) {
            const tz =
              (input && typeof input.timezone === "string" && input.timezone) ||
              browserTimeZone();
            const params = new URLSearchParams({ format: "json", tz });
            const response = await fetch(`/api/status?${params.toString()}`, {
              headers: { Accept: "application/json" },
            });

            if (!response.ok) {
              throw new Error(`Status API returned HTTP ${response.status}`);
            }

            return response.json();
          },
        },
      ],
    });
  } catch {
    // WebMCP registration is best-effort; never break the page.
  }
}

registerWebMcp();
