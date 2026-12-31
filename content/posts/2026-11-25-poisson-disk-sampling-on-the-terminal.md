+++
date = '2026-11-25T20:00:24+01:00'
title = 'Poisson Disk Sampling on the Terminal'
tags = ["Graphics"]
categories = ["Programming"]
+++

My Instagram feed is full of short animated reels explaining different game
concepts.
Lots of it is AI slop, but every now and then there is something worth watching.
Like this one about
[about the 1982 game of Pitfall](https://www.youtube.com/watch?v=jIda6Qa46xs),
here is
[a write-up about the technical details](https://evoniuk.github.io/posts/pitfall.html).

My latest discovery is
[Poisson disk sampling](https://en.wikipedia.org/wiki/Supersampling#Poisson_disk)
which I learned about from
[this reel by kordgamedev](https://www.instagram.com/kordgamedev/reel/DgGgwgDDg7W/).

If you try to place objects by picking uniform random coordinates, you get
clumps and empty gaps. One way to avoiding this is using Poisson disk sampling.
This algorithm guarantees a minimum distance between any two points.
The result is a naturally even but still random distribution.

This also has some nice properties that are useful for roguelikes like NetHack.
For example, a minimum distance of at least 2 grid units between any two points guarantees
that there are no path-blocking clumps of obstacles.

The original description is in section 3 of
[Cook's 1986 paper "Stochastic Sampling in Computer Graphics"](https://cseweb.ucsd.edu/~viscomp/classes/cse168/sp24/readings/p51-cook.pdf).
In 2007,
[Bridson's paper "Fast Poisson Disk Sampling in Arbitrary Dimensions"](https://www.cs.ubc.ca/~rbridson/docs/bridson-siggraph07-poissondisk.pdf)
provided a faster algorithm, opening it up for real-time applications.
[This page on Poisson Disk Sampling](https://moonjump.com/game-dev-mechanics-poisson-disk-sampling-how-it-works/)
takes you on a step-by-step walk through the algorithm.

### Interactive demo

This demo implementation follows Bridson's algorithm. I added controls for the
radius, the tree size, and the number of candidate points per active point,
along with an overlay and animation to show how the algorithm grows.

<style>
  #poisson-trees {
    display: block;
    width: 100%;
    max-width: 100%;
    height: auto;
    background: #1b2a1b;
  }

  #poisson-terminal {
    display: block;
    margin: 0.75rem 0;
    padding: 0.75rem;
    color: rgb(120, 230, 120);
    font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
    font-size: 12px;
    line-height: 16px;
    white-space: pre;
    background: rgb(16, 24, 16);
    border-radius: 4px;
    overflow-x: auto;
    scrollbar-width: thin;
    width: fit-content;
  }

  #poisson-terminal .tree {
    color: rgb(0, 255, 0);
  }

  #poisson-controls,
  #poisson-terminal-controls {
    display: flex;
    flex-direction: column;
    gap: 0.25rem;
    margin: 0.75rem 0;
  }

  .poisson-control {
    display: flex;
    gap: 0.75rem;
    align-items: center;
  }

  .poisson-control label {
    flex: 0 0 9rem;
  }

  #poisson-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  #poisson-mode {
    display: flex;
    gap: 0;
  }

  #poisson-controls input[type="range"],
  #poisson-terminal-controls input[type="range"] {
    flex: 1;
    width: 100%;
    padding: 0;
    accent-color: var(--highlight-color);
    cursor: pointer;
  }

  #poisson-controls input[type="checkbox"] {
    flex: 0 0 auto;
    width: 1.1rem;
    height: 1.1rem;
    margin: 0;
    accent-color: var(--highlight-color);
    cursor: pointer;
  }

  #poisson-controls output,
  #poisson-terminal-controls output {
    min-width: 3rem;
    color: var(--color-text-muted);
    font-family: var(--font-family-secondary, monospace);
    text-align: right;
  }

  #poisson-controls input[type="checkbox"] + output {
    text-align: left;
  }

  #poisson-mode button,
  #poisson-terminal-mode button {
    width: auto;
    flex: 1;
  }

  #poisson-terminal-mode {
    display: flex;
    gap: 0;
  }

  #poisson-terminal-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 0.5rem;
    margin-top: 0.75rem;
  }

  #poisson-controls input[type="range"]:focus-visible,
  #poisson-terminal-controls input[type="range"]:focus-visible {
    outline: 2px solid var(--highlight-color);
    outline-offset: 2px;
  }

  #poisson-controls input[type="checkbox"]:focus-visible {
    outline: 2px solid var(--highlight-color);
    outline-offset: 2px;
  }

  #poisson-controls .poisson-control.is-disabled,
  #poisson-terminal-controls .poisson-control.is-disabled {
    opacity: 0.5;
  }
</style>

<canvas id="poisson-trees" width="900" height="420"></canvas>
<div id="poisson-controls">
  <div class="poisson-control">
    <label for="poisson-radius">Min radius</label>
    <output id="poisson-radius-value">30 px</output>
    <input id="poisson-radius" type="range" min="6" max="60" step="1" value="30">
  </div>

  <div class="poisson-control">
    <label for="poisson-tree-size">Tree size</label>
    <output id="poisson-tree-size-value">1.00</output>
    <input id="poisson-tree-size" type="range" min="0.4" max="1.6" step="0.05" value="1">
  </div>

  <div class="poisson-control">
    <label for="poisson-tries">Candidates</label>
    <output id="poisson-tries-value">10</output>
    <input id="poisson-tries" type="range" min="1" max="60" step="1" value="10">
  </div>

  <div class="poisson-control">
    <label for="poisson-framerate">Steps / s</label>
    <output id="poisson-framerate-value">2 / s</output>
    <input id="poisson-framerate" type="range" min="1" max="60" step="1" value="2">
  </div>

  <div class="poisson-control">
    <label for="poisson-overlay">Show overlay</label>
    <input id="poisson-overlay" type="checkbox" checked>
    <output id="poisson-overlay-value">on</output>
  </div>
</div>
<div id="poisson-actions" class="demo-buttons">
  <button id="poisson-resample" type="button">Resample</button>
  <button id="poisson-animate" type="button" aria-pressed="false">Animate</button>
  <div id="poisson-mode" role="group" aria-label="Sampling mode">
    <button id="poisson-mode-poisson" type="button" aria-pressed="true">Poisson</button>
    <button id="poisson-mode-random" type="button" aria-pressed="false">Random</button>
  </div>
</div>

<br>

The <kbd>Poisson / Random</kbd> toggle is highlights the difference
between a truly random distribution and poisson disk sampling.
Pressing <kbd>Random</kbd> will fill the canvas with uniformly random trees.
The difference between the two algorithms is obvious.
Random shows lots of clumps and bald patches whereas poisson disk sampling
avoids them alltogether.

The <kbd>Animate</kbd> button visualizes the algorithm one round at a time.
Each new point is placed relative to an accepted one, so the forest spreads out
from the first seed.

The yellow dot is the active point. The dashed circles show the radius `r` and
the `2r` limit for new candidates. Red rings are rejected candidates and green
dots are accepted ones.

Each point becomes a small tree. The radius controls the spacing of the trees.
A large radius gives a sparse orchard and small values produce a dense forest.
The <kbd>Tree size</kbd> slider changes the tree size without touching the spacing.

Each tree gets a green shade derived from its vertical position, darker towards
the top of the canvas, giving a slight sense of depth.

### Interactive terminal version

For a traditional roguelike game like [NetHack](https://nethackwiki.com), we
need to implement this on a lower-resolution grid. The demo on this page works
with characters as we would in a Terminal.

It is using a `<pre>` block of 80 by 24 characters with a `T` per tree. It
is plain text, so you can select and copy it like the output of a terminal
script.

<pre id="poisson-terminal" aria-label="Poisson disk sampling rendered as a terminal screen"></pre>
<div id="poisson-terminal-controls">
  <div class="poisson-control">
    <label for="poisson-terminal-radius">Radius</label>
    <output id="poisson-terminal-radius-value">4.0</output>
    <input id="poisson-terminal-radius" type="range" min="1" max="10" step="0.1" value="4">
  </div>
  <div class="poisson-control">
    <label for="poisson-terminal-tries">Candidates</label>
    <output id="poisson-terminal-tries-value">10</output>
    <input id="poisson-terminal-tries" type="range" min="1" max="60" step="1" value="10">
  </div>
</div>
<div id="poisson-terminal-actions" class="demo-buttons">
  <button id="poisson-terminal-resample" type="button">Resample</button>
  <div id="poisson-terminal-mode" role="group" aria-label="Sampling mode">
    <button id="poisson-terminal-mode-poisson" type="button" aria-pressed="true">Poisson</button>
    <button id="poisson-terminal-mode-random" type="button" aria-pressed="false">Random</button>
  </div>
</div>

{{< js "js/poisson-disk.js" >}}

<br>

Drag the <kbd>Radius</kbd> slider to change the density.
A large radius gives an open glade, a small one turns the screen into a jungle.

This makes Poisson disk sampling a nice little tool in the belt of procedurally
generated content.
It is simple, it always terminates, and it produces the kind of distribution
that looks designed rather than random.
