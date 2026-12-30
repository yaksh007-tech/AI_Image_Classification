# AI Image Classification

Classify images with a real convolutional neural network — **MobileNet via TensorFlow.js** — running entirely in the browser. Upload a photo or pick a sample, and the model returns its top-5 ImageNet predictions with confidence scores. Images are never uploaded to a server; inference happens on the visitor's own device.

## Features

- **Real in-browser CNN inference** — TensorFlow.js + MobileNet v2 (alpha 1.0), pre-trained on ImageNet's 1,000 classes, loaded from CDN on first use
- **Drag-and-drop or click-to-upload**, with image preview, file name/size/dimensions, and validation (image types only, 25 MB limit)
- **Top-5 predictions** with animated confidence bars, alternate class names, and local inference time
- **Sample images** — four known picsum.photos photos (dog, pug, coffee, strawberries) loaded with `crossorigin="anonymous"`, with a graceful error if the host/CORS blocks them
- **Classification history** — past results with timestamps, persisted as text only in `localStorage` (thumbnails are session-only; uploaded images are never stored), capped at 20 entries, with a clear-history button
- **Copy results** to the clipboard
- **Model info panel** — MobileNet architecture, ImageNet training data, how inference works, and the privacy model
- **Graceful error handling** — clear messages if the CDN libraries or model weights fail to load, or an image cannot be read
- Clean, light, responsive UI with tasteful GSAP entrance/scroll/result animations (content stays visible if the CDN fails; `prefers-reduced-motion` respected)

## Tech stack

- HTML, CSS, vanilla JavaScript (no build step, no framework)
- [TensorFlow.js](https://www.tensorflow.org/js) + [@tensorflow-models/mobilenet](https://github.com/tensorflow/tfjs-models/tree/master/mobilenet) via jsDelivr CDN
- [GSAP + ScrollTrigger](https://gsap.com) via cdnjs CDN
- Inter + JetBrains Mono via Google Fonts
- Zero-dependency Node.js static server (`server.js`, Node >= 18)

## Run locally

```bash
node server.js
```

Then open http://localhost:3000 (set `PORT` to use a different port, e.g. `PORT=3103 node server.js`). A health check is available at `/health`, returning `{"ok":true}`.

No `npm install` is needed — there are no dependencies. Note that classification itself needs an internet connection the first time, to download the TensorFlow.js libraries and MobileNet weights from the CDN.

## Deploy on Render

This repo includes a `render.yaml` blueprint for a free Node web service named `ai-image-classification`:

1. Push the project to GitHub.
2. In Render, choose **New → Blueprint** and select the repository (or create a Web Service manually with build command `echo "No build step required"` and start command `node server.js`).
3. Render sets `PORT` automatically; the server binds `0.0.0.0` and serves the static files. Future pushes auto-deploy.

## Author

**Barot Yaksh** — Ahmedabad
GitHub: https://github.com/yaksh007-tech
