# WebGPU XPBD Cloth

A browser cloth simulation: a triangulated square sheet solved with
**XPBD** (Extended Position Based Dynamics) in **WGSL compute shaders**
and drawn with **WebGPU directly** -- no 3D / render engine. Plain
JavaScript + HTML + CSS, native ES modules, **zero runtime
dependencies**, no build step.

The cloth starts flat and hangs in 3D with its four corners **pinned**.
One near-center vertex is **position-driven** along a vertical sine path
(`y = A*sin(w*t)`) -- it is *moved*, not pushed -- so the sheet ripples
continuously. A checkbox toggles **gravity** (off by default).

## What you need

- A **WebGPU-capable browser** (recent Chrome / Edge, or Firefox /
  Safari with WebGPU enabled).
- A **secure context**. WebGPU is only exposed over `https://` or
  `http://localhost` (loopback). Opening the page from `file://`, or via
  a LAN IP over plain `http://`, leaves `navigator.gpu` undefined and the
  simulation never starts.
- For the dev tooling only: a POSIX shell and `make`. Nothing else needs
  to be preinstalled -- the Makefile reuses a Node >= 18 already on
  `PATH`, or downloads a pinned, checksum-verified Node into `./.local/`.

## Quick start

```sh
make dev-serv      # serve public/ at http://127.0.0.1:8000 (local only)
```

Open <http://127.0.0.1:8000/> in a WebGPU browser. Append `?debug` to the
URL to enable the `window.__debug` read-back hooks (used by the
screenshot harness).

To show the running sim to a remote viewer over HTTPS:

```sh
make serv          # local server + public cloudflared tunnel; prints URL
```

> **Heads up:** `make serv` opens a public, unauthenticated
> `*.trycloudflare.com` tunnel that serves everything under `public/`. It
> prints a warning for that reason. Run `make stop` when you are done.

## Make targets

Run `make` (or `make help`) to list them:

| Command | What it does |
| --- | --- |
| `make` / `make help` | List available targets |
| `make dev-serv` | Serve `public/` on `http://127.0.0.1:8000` (local only) |
| `make serv` | Local server + cloudflared tunnel; prints the public URL |
| `make logs` | Show recent server + tunnel logs |
| `make stop` | Stop the background server and tunnel |
| `make lint` | Check line width (<= 79 cols) and ASCII-only |
| `make type` | Strict type-check (`tsc --noEmit`; no build step) |
| `make test` | Run the unit test suite (`node --test`) |
| `make check` | `lint` + `test` + `type` -- the full gate |
| `make hooks` | Install the git pre-commit + commit-msg hooks |

`npm test` and `npm run dev-serv` are thin shims to the matching make
targets.

## How it works

High-level data flow:

> CPU builds the mesh **once** -> uploads it to GPU buffers -> each frame
> the compute solver mutates the **position buffer** in place -> the
> renderer draws *that same buffer* (no copy, no GPU->CPU round-trip).

Per frame the solver runs several small XPBD substeps; each substep
predicts positions, satisfies the distance constraints (structural +
shear edges), and updates velocities -- all on the GPU.

The one trick worth knowing: a GPU constraint solve would race if two
constraints sharing a vertex ran at once. So the constraints are **graph
colored** -- grouped into colors where no two members touch the same
vertex -- and the solver issues **one dispatch per color**. Race-free,
no atomics. `test/mesh.test.js` guards that safety property.

## Project layout

```
public/          served docroot -- everything the browser loads
  index.html     canvas + gravity checkbox; strict CSP, no inline code
  css/style.css  full-bleed canvas styling
  src/           ES modules: gpu, mesh, buffers, simulate, render, main
  shaders/       WGSL: integrate, solve, finalize, render, sim_common
test/            node --test suite (mesh safety, hardening, server, ...)
scripts/         dev toolchain (static server, lint, type deps, hooks)
docs/            task spec and reference material
Makefile         entry point for every dev task
```

The single tuning point for the simulation -- grid size, substeps,
amplitude / omega, compliance, gravity, camera -- is the `CONFIG` object
at the top of `public/src/main.js`.
