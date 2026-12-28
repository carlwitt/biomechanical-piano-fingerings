# Guide Fingering (hosted build)

Built output of the `release` branch, served by GitHub Pages from the root of this branch. `index.html` is the complete offline app: the MuJoCo WebAssembly, worker, fonts and third-party notices are inlined, so there are no other assets to host.

Do not edit these files. To rebuild, run `npm ci && npm run build` on `release` and copy `dist/index.html` here.

Apache-2.0, see [LICENSE](LICENSE) and [NOTICE](NOTICE).
