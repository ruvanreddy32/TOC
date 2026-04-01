/* =====================================================
   CFG Ambiguity Detector — app.js
   Pure Vanilla JavaScript. No frameworks, no React.
   ===================================================== */

"use strict";

// ════════════════════════════════════════════════════════════
//  SECTION 1 — PRESET DATA
// ════════════════════════════════════════════════════════════

const PRESETS = {
  arithmetic: {
    g: "E -> E + E | E * E | id",
    i: "id + id * id"
  },

  unambiguous: {
    g: "E -> E + T | T\nT -> T * F | F\nF -> id",
    i: "id + id * id"
  },
  simple: {
    g: "S -> a S b S | a b",
    i: "a b a b"
  }
};


// ════════════════════════════════════════════════════════════
//  SECTION 2 — GRAMMAR UTILITIES
// ════════════════════════════════════════════════════════════

/**
 * parseGrammar(text)
 * Converts multiline grammar text into a production map.
 *
 * Input:  "E -> E + E | E * E | id"
 * Output: { E: [["E","+","E"], ["E","*","E"], ["id"]] }
 */
function parseGrammar(text) {
  const rules = {};
  const lines = text.trim().split("\n").map(l => l.trim()).filter(Boolean);
  if (!lines.length) throw new Error("Grammar is empty.");

  for (const line of lines) {
    const arrow = line.indexOf("->");
    if (arrow === -1) throw new Error('Missing "->" in: ' + line);

    const lhs = line.slice(0, arrow).trim();
    if (!lhs) throw new Error("Empty left-hand side in: " + line);

    const rhs = line.slice(arrow + 2).trim();
    // Split on "|" for alternatives, then split each on whitespace for symbols
    const prods = rhs.split("|").map(p => p.trim().split(/\s+/).filter(Boolean));
    rules[lhs] = (rules[lhs] || []).concat(prods);
  }
  return rules;
}

/**
 * getStart(text)
 * Returns the LHS of the first grammar rule (the start symbol).
 */
function getStart(text) {
  const line = text.trim().split("\n")[0];
  const a = line.indexOf("->");
  return a === -1 ? null : line.slice(0, a).trim();
}

/**
 * tokenize(str)
 * Splits an input string on whitespace into tokens.
 * "id + id * id" → ["id", "+", "id", "*", "id"]
 */
function tokenize(str) {
  return str.trim().split(/\s+/).filter(Boolean);
}


// ════════════════════════════════════════════════════════════
//  SECTION 3 — EARLEY PARSER
//
//  The Earley algorithm correctly handles ALL context-free
//  grammars, including left-recursive ones (e.g. E -> E + E).
//
//  Each item in the chart: { lhs, rhs, dot, origin, bp }
//    lhs    — non-terminal being derived
//    rhs    — production rule body (array of symbols)
//    dot    — how many symbols matched so far (0 = start)
//    origin — chart position where this item began
//    bp     — backpointers: list of matched children
//
//  Three operations:
//    PREDICT  — if next expected symbol is a NT, add its rules
//    SCAN     — if next expected symbol is a terminal, match input
//    COMPLETE — if dot is past end, advance all waiting items
//
//  Storing ALL completed items (not just one per rule/origin)
//  lets us collect multiple parse trees for ambiguous grammars.
// ════════════════════════════════════════════════════════════

function earleyForest(grammar, nonTerminals, start, tokens) {
  const n = tokens.length;

  // chart[i] = array of Earley items active at position i
  const chart = [];
  for (let i = 0; i <= n; i++) chart.push([]);

  // Track predicted items to avoid duplicate predictions
  const predicted = [];
  for (let i = 0; i <= n; i++) predicted.push(new Set());

  /** Add all rules for a non-terminal to chart[pos] once each. */
  function predict(pos, lhs) {
    const prods = grammar[lhs] || [];
    prods.forEach(function(rhs, ri) {
      const key = lhs + "|" + ri + "|" + pos;
      if (!predicted[pos].has(key)) {
        predicted[pos].add(key);
        chart[pos].push({ lhs: lhs, rhs: rhs, dot: 0, origin: pos, bp: [] });
      }
    });
  }

  /** Push any item — no dedup so all ambiguous paths are kept. */
  function addItem(pos, item) {
    chart[pos].push(item);
  }

  // Seed with start symbol
  predict(0, start);

  // Main Earley loop
  for (let i = 0; i <= n; i++) {
    let j = 0;
    while (j < chart[i].length) {
      const item = chart[i][j++];
      const lhs    = item.lhs;
      const rhs    = item.rhs;
      const dot    = item.dot;
      const origin = item.origin;
      const bp     = item.bp;

      if (dot < rhs.length) {
        const sym = rhs[dot];

        if (nonTerminals.has(sym)) {
          // PREDICT — expected symbol is a non-terminal
          predict(i, sym);
        } else {
          // SCAN — expected symbol is a terminal
          if (i < n && tokens[i] === sym) {
            addItem(i + 1, {
              lhs: lhs,
              rhs: rhs,
              dot: dot + 1,
              origin: origin,
              bp: bp.concat([{ type: "term", symbol: sym }])
            });
          }
        }

      } else {
        // COMPLETE — this item is fully matched
        // Advance every item in chart[origin] waiting for lhs
        const waiters = chart[origin].filter(function(w) {
          return w.dot < w.rhs.length && w.rhs[w.dot] === lhs;
        });

        waiters.forEach(function(w) {
          addItem(i, {
            lhs: w.lhs,
            rhs: w.rhs,
            dot: w.dot + 1,
            origin: w.origin,
            bp: w.bp.concat([{ type: "nt", item: item }])
          });
        });
      }
    }
  }

  // Collect all completed start-symbol items spanning [0..n]
  const finals = chart[n].filter(function(it) {
    return it.lhs === start && it.dot === it.rhs.length && it.origin === 0;
  });

  // Recursively build a parse tree from backpointers
  function buildTree(item) {
    const children = item.bp.map(function(b) {
      if (b.type === "term") {
        return { symbol: b.symbol, terminal: true, children: [] };
      } else {
        return buildTree(b.item);
      }
    });
    return { symbol: item.lhs, terminal: false, children: children };
  }

  // Deduplicate trees by structural fingerprint; collect up to 3
  const seen = new Set();
  const trees = [];

  for (let f = 0; f < finals.length; f++) {
    try {
      const t = buildTree(finals[f]);
      const key = treeKey(t);
      if (!seen.has(key)) {
        seen.add(key);
        trees.push(t);
        if (trees.length >= 3) break;
      }
    } catch (e) {
      // Skip malformed backpointer chains
    }
  }

  return trees;
}

/**
 * treeKey(node)
 * Canonical string fingerprint of a parse tree (for dedup).
 */
function treeKey(node) {
  if (!node.children || node.children.length === 0) return node.symbol;
  return "(" + node.symbol + ":" + node.children.map(treeKey).join(",") + ")";
}


// ════════════════════════════════════════════════════════════
//  SECTION 4 — LEFTMOST DERIVATION
// ════════════════════════════════════════════════════════════

/**
 * deriveSteps(tree, nonTerminals)
 * Reconstructs the leftmost derivation from a parse tree.
 * Returns an array of sentential-form strings.
 *
 * Example: ["E", "E + E", "id + E", "id + E * E", "id + id * E", "id + id * id"]
 */
function deriveSteps(tree, nonTerminals) {
  // Render a sentential form to a readable string
  function render(form) {
    return form.map(function(x) { return x.symbol; }).join(" ");
  }

  const steps = [];
  // Sentential form: array of { symbol, node }
  let form = [{ symbol: tree.symbol, node: tree }];
  steps.push(render(form));

  let guard = 0;
  while (guard++ < 200) {
    // Find leftmost non-terminal with children still to expand
    let idx = -1;
    for (let i = 0; i < form.length; i++) {
      const x = form[i];
      if (nonTerminals.has(x.symbol) && x.node && x.node.children && x.node.children.length > 0) {
        idx = i;
        break;
      }
    }
    if (idx === -1) break; // All terminals — derivation complete

    const item = form[idx];
    // Replace this NT entry with its children
    const expansion = item.node.children.map(function(c) {
      return { symbol: c.symbol, node: c };
    });
    form = form.slice(0, idx).concat(expansion).concat(form.slice(idx + 1));
    steps.push(render(form));
  }

  return steps;
}


// ════════════════════════════════════════════════════════════
//  SECTION 5 — SVG TREE LAYOUT & RENDERING
// ════════════════════════════════════════════════════════════

/**
 * layoutTree(root)
 * Computes pixel (x, y) coordinates for every node.
 *
 * Phase 1 — measure(): bottom-up, compute _w for each node
 *   _w = sum of children widths (min HGAP per leaf)
 *
 * Phase 2 — place(): top-down, assign _x and _y
 *   children are spread evenly across the parent's _w
 *
 * Returns { nodes, edges, W, H, R }
 */
function layoutTree(root) {
  const HGAP = 56;  // Minimum horizontal space per node
  const VGAP = 72;  // Vertical gap between levels
  const R    = 22;  // Circle radius

  function measure(node) {
    if (!node.children || !node.children.length) {
      node._w = HGAP;
      return;
    }
    node.children.forEach(measure);
    node._w = Math.max(HGAP, node.children.reduce(function(s, c) { return s + c._w; }, 0));
  }

  function place(node, x, y) {
    node._x = x;
    node._y = y;
    if (!node.children || !node.children.length) return;
    let cx = x - node._w / 2;
    node.children.forEach(function(c) {
      place(c, cx + c._w / 2, y + VGAP);
      cx += c._w;
    });
  }

  // Deep clone to avoid mutating the original tree
  const clone = JSON.parse(JSON.stringify(root));
  measure(clone);
  const W = Math.max(clone._w, 200);
  place(clone, W / 2, R + 12);

  const nodes = [];
  const edges = [];

  (function collect(node, parent) {
    nodes.push(node);
    if (parent) edges.push([parent._x, parent._y, node._x, node._y]);
    (node.children || []).forEach(function(c) { collect(c, node); });
  })(clone, null);

  const maxX = Math.max.apply(null, nodes.map(function(n) { return n._x; })) + R + 10;
  const maxY = Math.max.apply(null, nodes.map(function(n) { return n._y; })) + R + 10;

  return { nodes: nodes, edges: edges, W: maxX, H: maxY, R: R };
}

// Color palettes for each tree index
const PALETTES = [
  { fill: "#7c6aff", line: "#7c6aff", txt: "#fff",  term: "#7c6aff" },
  { fill: "#ff6a9e", line: "#ff6a9e", txt: "#fff",  term: "#ff6a9e" },
  { fill: "#6affd4", line: "#6affd4", txt: "#000",  term: "#6affd4" }
];

/**
 * buildTreeSVG(tree, idx)
 * Returns an SVG element string for the given parse tree.
 */
function buildTreeSVG(tree, idx) {
  const c = PALETTES[idx % PALETTES.length];
  const layout = layoutTree(tree);
  const nodes  = layout.nodes;
  const edges  = layout.edges;
  const W      = layout.W;
  const H      = layout.H;
  const R      = layout.R;

  let svgParts = [];
  svgParts.push(
    '<svg viewBox="0 0 ' + W + ' ' + H + '" width="' + W + '" height="' + H + '" ' +
    'style="max-width:100%;display:block;">'
  );

  // Draw edges first (so circles appear on top)
  edges.forEach(function(e) {
    svgParts.push(
      '<line x1="' + e[0] + '" y1="' + e[1] + '" x2="' + e[2] + '" y2="' + e[3] + '" ' +
      'stroke="' + c.line + '" stroke-width="1.5" opacity="0.5"/>'
    );
  });

  // Draw nodes
  nodes.forEach(function(node) {
    const isTerm = node.terminal || !node.children || !node.children.length;
    const fillColor = isTerm ? "#0e0e18" : c.fill;
    const textColor = isTerm ? c.term    : c.txt;
    const fs  = node.symbol.length > 3 ? 9 : 12;
    const lbl = node.symbol.length > 6 ? node.symbol.slice(0, 6) : node.symbol;

    svgParts.push(
      '<circle cx="' + node._x + '" cy="' + node._y + '" r="' + R + '" ' +
      'fill="' + fillColor + '" stroke="' + c.line + '" stroke-width="2" ' +
      'style="filter:drop-shadow(0 2px 6px rgba(0,0,0,.5))"/>'
    );
    svgParts.push(
      '<text x="' + node._x + '" y="' + (node._y + 1) + '" ' +
      'text-anchor="middle" dominant-baseline="middle" ' +
      'fill="' + textColor + '" font-size="' + fs + '" ' +
      'font-family="JetBrains Mono,monospace" font-weight="600">' +
      escapeHtml(lbl) + '</text>'
    );
  });

  svgParts.push("</svg>");
  return svgParts.join("\n");
}

/** Escape HTML special characters for safe SVG text insertion. */
function escapeHtml(str) {
  return str
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}


// ════════════════════════════════════════════════════════════
//  SECTION 6 — DOM RENDERING
//  All UI is built by injecting HTML strings into #output.
// ════════════════════════════════════════════════════════════

/**
 * renderOutput(data)
 * Takes the analysis result object and builds the entire
 * output section as an HTML string, then injects it into #output.
 *
 * data = { trees, ambiguous, derivs, gtbl, start, inputStr, error }
 */
function renderOutput(data) {
  const container = document.getElementById("output");

  if (data.error) {
    container.innerHTML =
      '<div class="banner err">' +
        '<div class="bicon">🚫</div>' +
        '<div>' +
          '<div class="btitle">Parse Error</div>' +
          '<div class="bdesc">' + escapeHtml(data.error) + '</div>' +
        '</div>' +
      '</div>';
    return;
  }

  let html = "";

  // ── 1. Grammar Table ──────────────────────────────────────
  html += '<div class="panel">';
  html += '<div class="stitle">Parsed Grammar</div>';
  html += '<table class="gtbl"><tbody>';

  data.gtbl.forEach(function(row) {
    html += "<tr><td>" + escapeHtml(row.nt);
    if (row.nt === data.start) html += '<span class="start-tag">(start)</span>';
    html += "</td><td>";
    row.prods.forEach(function(p) {
      html += '<span class="prod">' + escapeHtml(p) + "</span>";
    });
    html += "</td></tr>";
  });

  html += "</tbody></table></div>";

  // ── 2. Result Banner ──────────────────────────────────────
  const noTrees   = data.trees.length === 0;
  const ambiguous = data.ambiguous;

  const bannerClass = noTrees ? "err" : ambiguous ? "amb" : "ok";
  const bannerIcon  = noTrees ? "⚠️"  : ambiguous ? "⚠️"  : "✅";
  const bannerTitle = noTrees
    ? "No Valid Parse Found"
    : ambiguous
      ? "Grammar is AMBIGUOUS &mdash; " + data.trees.length + " distinct parse trees"
      : "No Ambiguity Detected";

  let bannerDesc = "";
  if (noTrees) {
    bannerDesc =
      "&ldquo;" + escapeHtml(data.inputStr) + "&rdquo; cannot be derived from " +
      escapeHtml(data.start) + ". Check your grammar rules or input tokens.";
  } else if (ambiguous) {
    bannerDesc =
      "Found <strong>" + data.trees.length + " structurally distinct parse trees</strong> for &ldquo;" +
      escapeHtml(data.inputStr) + "&rdquo;. Ambiguity arises because multiple leftmost derivations " +
      "exist for the same string &mdash; typically caused by missing " +
      "<strong>operator precedence</strong> or <strong>associativity</strong> rules. " +
      "Fix: use stratified non-terminals: <code>E&rarr;E+T|T, T&rarr;T*F|F, F&rarr;id</code>.";
  } else {
    bannerDesc =
      "Only one valid parse tree exists for &ldquo;" + escapeHtml(data.inputStr) + "&rdquo;. " +
      "The grammar is <strong style='color:var(--accent3)'>unambiguous</strong> for this input.";
  }

  html +=
    '<div class="banner ' + bannerClass + '">' +
      '<div class="bicon">' + bannerIcon + '</div>' +
      '<div>' +
        '<div class="btitle">' + bannerTitle + '</div>' +
        '<div class="bdesc">' + bannerDesc + '</div>' +
      '</div>' +
    '</div>';

  // ── 3. Parse Trees ────────────────────────────────────────
  if (data.trees.length > 0) {

    html += '<div class="stitle">Parse Trees';
    if (ambiguous) html += '<span class="atag">Ambiguous</span>';
    html += '</div>';

    const gridClass = data.trees.length >= 2 ? "tgrid" : "";
    html += '<div class="' + gridClass + '">';

    data.trees.forEach(function(tree, i) {
      const numClass = "n" + ((i % 2) + 1);
      html +=
        '<div class="tcard">' +
          '<div class="tcardhead">' +
            '<div class="tnum ' + numClass + '">' + (i + 1) + '</div>' +
            '<div class="tcardtitle">Parse Tree ' + (i + 1) + '</div>' +
            (i > 0 && ambiguous
              ? '<div class="dbadge"><span>&#8800;</span> Distinct structure</div>'
              : '') +
          '</div>' +
          '<div class="tsvgw">' + buildTreeSVG(tree, i) + '</div>' +
        '</div>';
    });

    html += '</div>'; // .tgrid

    // ── 4. Derivations Panel ──────────────────────────────
    html +=
      '<div class="panel">' +
        '<div class="deriv-header">' +
          '<div class="stitle" style="margin:0;flex:1">Leftmost Derivations</div>' +
          '<button class="tbtn" id="deriv-toggle">&#9660; Show Steps</button>' +
        '</div>' +
        '<div class="deriv-body" id="deriv-body" style="display:none">';

    data.derivs.forEach(function(steps, ti) {
      const labelColor = ti === 0 ? "var(--accent)" : "var(--accent2)";
      html +=
        '<div class="deriv-tree-label" style="color:' + labelColor + ';margin-top:' + (ti === 0 ? '16' : '24') + 'px">' +
          'Tree ' + (ti + 1) + ' &mdash; ' + (steps.length - 1) +
          ' expansion step' + (steps.length !== 2 ? 's' : '') +
        '</div>' +
        '<div class="dbox">';

      steps.forEach(function(s, si) {
        html +=
          '<div class="drow">' +
            '<span class="didx">' + (si === 0 ? '&rarr;' : si) + '</span>' +
            '<span class="dstr">' + escapeHtml(s) + '</span>' +
          '</div>';
      });

      html += '</div>';
    });

    html += '</div></div>'; // .deriv-body, .panel

    // ── 5. Explanation (only when ambiguous) ──────────────
    if (ambiguous) {
      html +=
        '<div class="panel expl">' +
          '<div class="stitle">Why is this Ambiguous?</div>' +
          '<p>' +
            '<span style="color:var(--accent2)">&#9632;</span> ' +
            'The grammar lets the parser choose <strong>different non-terminals to expand at the same position</strong>, ' +
            'creating structurally different trees that yield the same terminal string.' +
          '</p>' +
          '<p>' +
            '<span style="color:var(--accent2)">&#9632;</span> ' +
            'For <code style="color:var(--text);background:rgba(255,255,255,.05);padding:1px 8px;border-radius:4px">' +
            escapeHtml(data.inputStr) + '</code>, ' +
            'operators can associate left or right, producing different evaluation orders and tree shapes.' +
          '</p>' +
          '<p>' +
            '<span style="color:var(--accent3)">&#9632;</span> ' +
            '<strong style="color:var(--accent3)">Resolution:</strong> ' +
            'Use stratified non-terminals to encode explicit precedence:' +
            '<code class="fix-code">' +
              'E &rarr; E + T | T<br>' +
              'T &rarr; T * F | F<br>' +
              'F &rarr; ( E ) | id' +
            '</code>' +
          '</p>' +
        '</div>';
    }
  }

  // Inject all HTML at once
  container.innerHTML = html;

  // Wire up the derivation toggle button
  const toggleBtn  = document.getElementById("deriv-toggle");
  const derivBody  = document.getElementById("deriv-body");

  if (toggleBtn && derivBody) {
    toggleBtn.addEventListener("click", function() {
      const isHidden = derivBody.style.display === "none";
      derivBody.style.display = isHidden ? "block" : "none";
      toggleBtn.textContent   = isHidden ? "▲ Hide Steps" : "▼ Show Steps";
    });
  }
}


// ════════════════════════════════════════════════════════════
//  SECTION 7 — TOKEN PREVIEW
// ════════════════════════════════════════════════════════════

/**
 * updateTokenPreview()
 * Reads the string input and renders token chips live.
 */
function updateTokenPreview() {
  const val    = document.getElementById("string-input").value;
  const toks   = tokenize(val);
  const preview = document.getElementById("token-preview");

  if (!toks.length) {
    preview.innerHTML = '<span style="color:var(--muted);font-size:12px">No tokens yet</span>';
    return;
  }

  preview.innerHTML = toks
    .map(function(t) { return '<span class="token-chip">' + escapeHtml(t) + '</span>'; })
    .join("");
}


// ════════════════════════════════════════════════════════════
//  SECTION 8 — ANALYZE (main entry point)
// ════════════════════════════════════════════════════════════

function analyze() {
  const grammarText = document.getElementById("grammar-input").value;
  const inputText   = document.getElementById("string-input").value;
  const btn         = document.getElementById("analyze-btn");
  const output      = document.getElementById("output");

  // Show loading state
  btn.disabled = true;
  btn.innerHTML = '<span class="spin"></span>Analyzing&hellip;';
  output.innerHTML =
    '<div class="empty"><span class="es-icon">⏳</span>Running Earley parser&hellip;</div>';

  // Defer computation to allow the browser to repaint the spinner
  setTimeout(function() {
    try {
      // Step 1 — Parse grammar text into production map
      const grammar = parseGrammar(grammarText);
      const start   = getStart(grammarText);
      if (!start) throw new Error("Cannot detect start symbol. Check grammar format.");

      const NTs  = new Set(Object.keys(grammar)); // Non-terminal set
      const toks = tokenize(inputText);
      if (!toks.length) throw new Error("Input string is empty.");

      // Step 2 — Run Earley parser → get up to 3 distinct parse trees
      const trees     = earleyForest(grammar, NTs, start, toks);
      const ambiguous = trees.length >= 2;

      // Step 3 — Generate leftmost derivation steps for each tree
      const derivs = trees.map(function(t) {
        try { return deriveSteps(t, NTs); }
        catch (e) { return [t.symbol]; }
      });

      // Step 4 — Build grammar table for display
      const gtbl = Object.entries(grammar).map(function(entry) {
        return {
          nt:    entry[0],
          prods: entry[1].map(function(p) { return p.join(" "); })
        };
      });

      // Step 5 — Render everything
      renderOutput({
        trees:    trees,
        ambiguous: ambiguous,
        derivs:   derivs,
        gtbl:     gtbl,
        start:    start,
        inputStr: inputText.trim()
      });

    } catch (e) {
      renderOutput({ error: e.message });
    }

    // Restore button
    btn.disabled = false;
    btn.innerHTML = "&#9889; Analyze Grammar";
  }, 50);
}


// ════════════════════════════════════════════════════════════
//  SECTION 9 — EVENT LISTENERS & INIT
// ════════════════════════════════════════════════════════════

document.addEventListener("DOMContentLoaded", function() {

  // Analyze button
  document.getElementById("analyze-btn").addEventListener("click", analyze);

  // Live token preview on input
  document.getElementById("string-input").addEventListener("input", updateTokenPreview);

  // Preset buttons
  document.querySelectorAll(".pb").forEach(function(btn) {
    btn.addEventListener("click", function() {
      const key = btn.getAttribute("data-preset");
      const p   = PRESETS[key];
      if (!p) return;
      document.getElementById("grammar-input").value = p.g;
      document.getElementById("string-input").value  = p.i;
      updateTokenPreview();
      document.getElementById("output").innerHTML = "";
    });
  });

  // Allow Ctrl+Enter / Cmd+Enter inside textareas to trigger analysis
  [document.getElementById("grammar-input"), document.getElementById("string-input")]
    .forEach(function(el) {
      el.addEventListener("keydown", function(e) {
        if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
          e.preventDefault();
          analyze();
        }
      });
    });

  // Initial token preview render
  updateTokenPreview();
});