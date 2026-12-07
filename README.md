# The Geometry of Identity — project page

Static project page for *The Geometry of Identity: Geometry-Anchored Instance Segmentation for Every Gaussian* (AAAI 2027).
Plain HTML/CSS/JS, no build step. The 3D viewer loads three.js 0.160.0 from jsDelivr.

## Preview locally

```bash
python3 -m http.server 8000      # then open http://localhost:8000
```

Open the page through a server, not as a `file://` path: the viewer fetches its point data with `fetch()`.

## Deploy on GitHub Pages

1. Push this folder as the root of a repository.
2. Settings → Pages → Build and deployment → Source: *Deploy from a branch*, Branch: `main`, folder `/ (root)`.
3. The page appears at `https://<user>.github.io/<repo>/`.

GitHub Pages does not serve Git LFS files, so keep every file as a normal commit. The largest file is `static/video/demo.mp4` (84 MB): GitHub prints a warning for files over 50 MB but accepts them up to 100 MB.

## Before release

- [ ] **Paper / arXiv / Code buttons** (`index.html`, hero): set `href`, then remove the `soon` class, `aria-disabled` and the `<span class="tag">soon</span>`.
- [x] **Social preview**: `og:image` points to https://adios42.github.io/The_Geometry_of_Identity_AAAI27-/static/img/og.jpg (update it if the page moves).
- [ ] **BibTeX**: add pages / DOI once the proceedings are out.
- [ ] Optional: host the demo video on YouTube and swap the `<video>` in `#video` for the embed.

## Contents

| Path | What |
|---|---|
| `static/video/teaser.mp4` | hero teaser (36 s, 1080p, 6 Mbps) |
| `static/video/demo.mp4` | full demo video (3:14, 1080p, 3.5 Mbps) |
| `static/video/completion.mp4` | identity completion on the counter scene |
| `static/img/motivation/` | counter scene with / without completion: rendered 2D masks, per-Gaussian labels, close-up |
| `static/img/compare/<scene>/` | input, ours and baseline crops for the comparison slider |
| `static/pcd/` | viewer data, one file per scene plus `scenes.json` |

### Viewer data format

Each `static/pcd/<scene>.bin` holds *N* Gaussians (little endian, structure of arrays):
`uint16 position[3N]` quantized to the `lo`/`hi` box in `scenes.json` · `uint16 idFull[N]` (identity with completion) ·
`uint16 idSeed[N]` (identity without completion, 0 = unlabeled) · `uint8 rgb[3N]` · `uint8 size[N]` (log-quantized disk diameter, range `size_log`).
Coordinates are centered on the point the training cameras look at, with +Y up. Each scene is cropped around its center; counter, kitchen and room are randomly subsampled to 500k Gaussians.
