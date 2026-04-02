# TOC

# CFG Ambiguity Detector

A tool that detects ambiguity in Context-Free Grammars and visualizes multiple parse trees for a given input string.

---

## What It Does

- Takes a user-defined CFG and an input string
- Runs an **Earley parsing algorithm** to find all valid parse trees
- Flags the grammar as **ambiguous** if more than one distinct parse tree exists
- Visualizes parse trees side-by-side.
- Shows **leftmost derivation steps** for each tree

---

## Project Structure

```
TOC/
├── index.html   — HTML structure and layout
├── style.css    — All styling and animations
└── app.js       — Core logic (parser, tree layout, DOM rendering)
```

---

## How to Run

No installation, no build step, no dependencies.

1. Download the three files into the same folder
2. Open `index.html` in any modern browser
3. That's it

---

## How to Use

1. **Enter a grammar** in the Grammar Rules box using this format:
   ```
   E -> E + E | E * E | id
   ```
2. **Enter an input string** in the Input String box:
   ```
   id + id * id
   ```
3. Click **Analyze Grammar** (or press `Ctrl+Enter`)
4. View the result — ambiguous or not — with parse trees and derivation steps

---

## Grammar Format

| Rule | Meaning |
|------|---------|
| `E -> E + E` | E can expand to E + E |
| `\|` | separates alternative productions |
| One rule per line | each line is one non-terminal |
| Symbols space-separated | `E + E` not `E+E` |

The **first rule's left-hand side** is automatically treated as the start symbol.

---



## Algorithm

The core uses the **Earley parsing algorithm** which:
- Handles **all** context-free grammars including left-recursive ones
- Runs in O(n³) time in the worst case
- Stores all parse paths via backpointers to detect ambiguity
- Returns multiple distinct parse trees when the grammar is ambiguous

---

## Test Case

| Field | Value |
|-------|-------|
| Grammar | `E -> E + E \| E * E \| id` |
| Input | `id + id * id` |
| Expected | Two parse trees → **Ambiguous** |

---

## Why Ambiguity Matters

An ambiguous grammar means the same string can be interpreted in multiple ways — leading to different evaluation results. For example, `id + id * id` could mean `(id + id) * id` or `id + (id * id)` depending on which parse tree is used. This is why programming languages use **operator precedence** and **associativity rules** to make their grammars unambiguous.
