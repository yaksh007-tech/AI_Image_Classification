(function () {
  "use strict";

  var HISTORY_KEY = "ai-image-classification-history-v1";
  var MAX_HISTORY = 20;
  var reducedMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var dropzone = document.getElementById("dropzone");
  var dropzoneEmpty = document.getElementById("dropzoneEmpty");
  var fileInput = document.getElementById("fileInput");
  var previewImg = document.getElementById("previewImg");
  var fileMeta = document.getElementById("fileMeta");
  var classifyBtn = document.getElementById("classifyBtn");
  var classifyLabel = document.getElementById("classifyLabel");
  var classifySpinner = document.getElementById("classifySpinner");
  var clearBtn = document.getElementById("clearBtn");
  var statusEl = document.getElementById("status");
  var resultsEmpty = document.getElementById("resultsEmpty");
  var predictionList = document.getElementById("predictionList");
  var resultsFoot = document.getElementById("resultsFoot");
  var inferenceNote = document.getElementById("inferenceNote");
  var copyBtn = document.getElementById("copyBtn");
  var historyList = document.getElementById("historyList");
  var historyEmpty = document.getElementById("historyEmpty");
  var clearHistoryBtn = document.getElementById("clearHistoryBtn");
  var modelDot = document.getElementById("modelDot");
  var modelPillText = document.getElementById("modelPillText");

  var model = null;
  var modelPromise = null;
  var currentSourceName = "";
  var currentThumbSrc = ""; // session-only thumbnail (data URL or sample URL)
  var currentObjectUrl = null;
  var imageReady = false;
  var busy = false;
  var lastPredictions = null;
  var sessionThumbs = {}; // history id -> thumbnail src, never persisted

  /* ---------- helpers ---------- */

  function setStatus(message, kind) {
    statusEl.textContent = message;
    statusEl.className = "status" + (kind ? " " + kind : "");
  }

  function setModelPill(state, text) {
    modelDot.className = "dot" + (state ? " dot-" + state : "");
    modelPillText.textContent = text;
  }

  function formatBytes(bytes) {
    if (!bytes && bytes !== 0) return "";
    if (bytes < 1024) return bytes + " B";
    if (bytes < 1024 * 1024) return (bytes / 1024).toFixed(1) + " KB";
    return (bytes / (1024 * 1024)).toFixed(2) + " MB";
  }

  function primaryLabel(className) {
    return String(className || "unknown").split(",")[0].trim();
  }

  function altLabels(className) {
    var parts = String(className || "").split(",").slice(1).map(function (s) { return s.trim(); }).filter(Boolean);
    return parts.length ? "also called: " + parts.join(", ") : "";
  }

  function pct(probability) {
    var value = probability * 100;
    return (value >= 10 ? value.toFixed(1) : value.toFixed(2)) + "%";
  }

  function escapeHtml(text) {
    return String(text).replace(/[&<>"']/g, function (ch) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch];
    });
  }

  /* ---------- image selection ---------- */

  function setBusy(isBusy, label) {
    busy = isBusy;
    classifyBtn.disabled = isBusy || !imageReady;
    clearBtn.disabled = isBusy || !imageReady;
    classifySpinner.hidden = !isBusy;
    classifyLabel.textContent = label || "Classify image";
  }

  function showPreview(src, sourceName, metaText, thumbSrc) {
    imageReady = false;
    currentSourceName = sourceName;
    currentThumbSrc = thumbSrc || "";
    lastPredictions = null;
    predictionList.hidden = true;
    predictionList.innerHTML = "";
    resultsFoot.hidden = true;
    resultsEmpty.hidden = false;

    previewImg.crossOrigin = "anonymous";
    previewImg.onload = function () {
      imageReady = true;
      dropzone.classList.add("has-image");
      dropzoneEmpty.hidden = true;
      previewImg.hidden = false;
      fileMeta.hidden = false;
      fileMeta.textContent = metaText +
        (previewImg.naturalWidth ? " · " + previewImg.naturalWidth + "×" + previewImg.naturalHeight + " px" : "");
      classifyBtn.disabled = busy;
      clearBtn.disabled = busy;
      setStatus("Image ready. Press Classify image to run MobileNet on it.");
    };
    previewImg.onerror = function () {
      imageReady = false;
      classifyBtn.disabled = true;
      setStatus(
        "That image could not be loaded. If it was a sample photo, the image host may be unreachable or blocked the request (CORS). Try uploading your own image instead.",
        "error"
      );
    };
    previewImg.src = src;
  }

  function makeThumbnail(img) {
    try {
      var max = 160;
      var scale = Math.min(1, max / Math.max(img.naturalWidth || max, img.naturalHeight || max));
      var canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round((img.naturalWidth || max) * scale));
      canvas.height = Math.max(1, Math.round((img.naturalHeight || max) * scale));
      canvas.getContext("2d").drawImage(img, 0, 0, canvas.width, canvas.height);
      return canvas.toDataURL("image/jpeg", 0.7);
    } catch (err) {
      return ""; // tainted canvas (CORS) — history just shows a placeholder
    }
  }

  function handleFile(file) {
    if (!file) return;
    if (!/^image\//.test(file.type)) {
      setStatus("“" + file.name + "” is not an image file. Please choose a JPG, PNG, WebP or GIF.", "error");
      return;
    }
    if (file.size > 25 * 1024 * 1024) {
      setStatus("That image is larger than 25 MB. Please choose a smaller file.", "error");
      return;
    }
    deselectSamples();
    if (currentObjectUrl) URL.revokeObjectURL(currentObjectUrl);
    currentObjectUrl = URL.createObjectURL(file);
    showPreview(currentObjectUrl, file.name, file.name + " · " + formatBytes(file.size), "");
  }

  dropzone.addEventListener("click", function () { fileInput.click(); });
  dropzone.addEventListener("keydown", function (event) {
    if (event.key === "Enter" || event.key === " ") {
      event.preventDefault();
      fileInput.click();
    }
  });
  fileInput.addEventListener("change", function () {
    handleFile(fileInput.files && fileInput.files[0]);
    fileInput.value = "";
  });
  ["dragenter", "dragover"].forEach(function (name) {
    dropzone.addEventListener(name, function (event) {
      event.preventDefault();
      dropzone.classList.add("dragging");
    });
  });
  ["dragleave", "drop"].forEach(function (name) {
    dropzone.addEventListener(name, function (event) {
      event.preventDefault();
      dropzone.classList.remove("dragging");
    });
  });
  dropzone.addEventListener("drop", function (event) {
    var files = event.dataTransfer && event.dataTransfer.files;
    handleFile(files && files[0]);
  });
  // Stop the browser navigating away if a file is dropped outside the zone.
  ["dragover", "drop"].forEach(function (name) {
    document.addEventListener(name, function (event) { event.preventDefault(); });
  });

  function deselectSamples() {
    document.querySelectorAll(".sample.selected").forEach(function (el) {
      el.classList.remove("selected");
    });
  }

  document.querySelectorAll(".sample").forEach(function (button) {
    button.addEventListener("click", function () {
      var id = button.getAttribute("data-sample-id");
      var name = button.getAttribute("data-sample-name");
      var url = "https://picsum.photos/id/" + id + "/600/400";
      deselectSamples();
      button.classList.add("selected");
      if (currentObjectUrl) { URL.revokeObjectURL(currentObjectUrl); currentObjectUrl = null; }
      setStatus("Loading sample photo…");
      showPreview(url, name, name + " · picsum.photos", url);
      document.getElementById("classifier").scrollIntoView({ behavior: reducedMotion ? "auto" : "smooth", block: "start" });
    });
  });

  clearBtn.addEventListener("click", function () {
    imageReady = false;
    currentSourceName = "";
    currentThumbSrc = "";
    lastPredictions = null;
    if (currentObjectUrl) { URL.revokeObjectURL(currentObjectUrl); currentObjectUrl = null; }
    previewImg.removeAttribute("src");
    previewImg.hidden = true;
    dropzoneEmpty.hidden = false;
    dropzone.classList.remove("has-image");
    fileMeta.hidden = true;
    predictionList.hidden = true;
    predictionList.innerHTML = "";
    resultsFoot.hidden = true;
    resultsEmpty.hidden = false;
    classifyBtn.disabled = true;
    clearBtn.disabled = true;
    deselectSamples();
    setStatus("Choose an image to get started. The model (~16 MB) downloads once, on first classification.");
  });

  /* ---------- model ---------- */

  function loadModel() {
    if (model) return Promise.resolve(model);
    if (modelPromise) return modelPromise;
    if (typeof window.tf === "undefined" || typeof window.mobilenet === "undefined") {
      return Promise.reject(new Error("cdn"));
    }
    setModelPill("loading", "Loading model…");
    modelPromise = window.mobilenet.load({ version: 2, alpha: 1.0 }).then(function (loaded) {
      model = loaded;
      setModelPill("ready", "MobileNet ready");
      return model;
    }).catch(function (err) {
      modelPromise = null;
      setModelPill("error", "Model failed to load");
      throw err;
    });
    return modelPromise;
  }

  function renderPredictions(predictions, elapsedMs) {
    lastPredictions = predictions;
    resultsEmpty.hidden = true;
    predictionList.hidden = false;
    predictionList.innerHTML = predictions.map(function (prediction, index) {
      var alt = altLabels(prediction.className);
      return "<li class=\"prediction\">" +
        "<div class=\"prediction-top\">" +
          "<span class=\"prediction-label\"><span class=\"prediction-rank\">#" + (index + 1) + "</span>" +
            escapeHtml(primaryLabel(prediction.className)) + "</span>" +
          "<span class=\"prediction-pct\">" + pct(prediction.probability) + "</span>" +
        "</div>" +
        (alt ? "<span class=\"prediction-alt\">" + escapeHtml(alt) + "</span>" : "") +
        "<div class=\"bar-track\"><div class=\"bar-fill\" data-width=\"" +
          Math.max(0.6, prediction.probability * 100) + "\"></div></div>" +
      "</li>";
    }).join("");
    resultsFoot.hidden = false;
    inferenceNote.textContent = "MobileNet v2 · inferred locally in " + Math.round(elapsedMs) + " ms";

    // Animate bars + rows (GSAP if present, CSS transition otherwise).
    requestAnimationFrame(function () {
      predictionList.querySelectorAll(".bar-fill").forEach(function (bar) {
        bar.style.width = bar.getAttribute("data-width") + "%";
      });
    });
    if (window.gsap && !reducedMotion) {
      window.gsap.from(predictionList.children, {
        opacity: 0, y: 14, duration: 0.45, stagger: 0.08, ease: "power2.out", clearProps: "transform,opacity"
      });
    }
  }

  classifyBtn.addEventListener("click", function () {
    if (busy || !imageReady) return;
    var startedAt = performance.now();
    setBusy(true, model ? "Classifying…" : "Loading model…");
    setStatus(model
      ? "Running MobileNet on your image…"
      : "Downloading MobileNet weights from the CDN (one-time, ~16 MB)…");

    loadModel().then(function (loadedModel) {
      classifyLabel.textContent = "Classifying…";
      setStatus("Model ready. Running inference on your device…");
      return loadedModel.classify(previewImg, 5);
    }).then(function (predictions) {
      var elapsed = performance.now() - startedAt;
      if (!predictions || !predictions.length) {
        setStatus("The model returned no predictions for this image. Try a clearer photo.", "error");
        return;
      }
      renderPredictions(predictions, elapsed);
      var top = predictions[0];
      setStatus(
        "Top prediction: " + primaryLabel(top.className) + " (" + pct(top.probability) + " confidence).",
        "success"
      );
      saveToHistory(predictions);
    }).catch(function (err) {
      if (err && err.message === "cdn") {
        setModelPill("error", "Libraries failed to load");
        setStatus(
          "TensorFlow.js / MobileNet could not be loaded from the CDN. Check your internet connection (or any ad/script blocker), then reload the page and try again.",
          "error"
        );
      } else {
        setStatus(
          "Classification failed. The model may not have finished downloading, or this image could not be read by the browser (for sample photos this can be a CORS block). Please try again, or upload your own image.",
          "error"
        );
      }
    }).then(function () {
      setBusy(false);
    });
  });

  copyBtn.addEventListener("click", function () {
    if (!lastPredictions) return;
    var text = "AI Image Classification — " + (currentSourceName || "image") + "\n" +
      lastPredictions.map(function (p, i) {
        return (i + 1) + ". " + p.className + " — " + pct(p.probability);
      }).join("\n");
    function done() {
      copyBtn.textContent = "Copied!";
      setTimeout(function () { copyBtn.textContent = "Copy results"; }, 1800);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(done).catch(function () {
        setStatus("Copying was blocked by the browser. You can select the results manually.", "error");
      });
    } else {
      setStatus("Clipboard access is not available in this browser.", "error");
    }
  });

  /* ---------- history (results text only in localStorage) ---------- */

  function loadHistory() {
    try {
      var raw = localStorage.getItem(HISTORY_KEY);
      var parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch (err) {
      return [];
    }
  }

  function persistHistory(entries) {
    try {
      localStorage.setItem(HISTORY_KEY, JSON.stringify(entries));
    } catch (err) {
      /* storage full/unavailable — history still shows for this session */
    }
  }

  function saveToHistory(predictions) {
    var entry = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 7),
      timestamp: new Date().toISOString(),
      sourceName: currentSourceName || "Uploaded image",
      predictions: predictions.map(function (p) {
        return { className: p.className, probability: p.probability };
      })
    };
    var thumb = currentThumbSrc || makeThumbnail(previewImg);
    if (thumb) sessionThumbs[entry.id] = thumb;
    var entries = [entry].concat(loadHistory()).slice(0, MAX_HISTORY);
    persistHistory(entries);
    renderHistory(entries);
  }

  function renderHistory(entries) {
    entries = entries || loadHistory();
    clearHistoryBtn.disabled = entries.length === 0;
    historyEmpty.hidden = entries.length > 0;
    historyList.hidden = entries.length === 0;
    historyList.innerHTML = entries.map(function (entry) {
      var top = entry.predictions && entry.predictions[0];
      if (!top) return "";
      var runners = entry.predictions.slice(1, 3).map(function (p) {
        return primaryLabel(p.className) + " " + pct(p.probability);
      }).join(" · ");
      var thumb = sessionThumbs[entry.id];
      var thumbHtml = thumb
        ? "<img class=\"history-thumb\" src=\"" + escapeHtml(thumb) + "\" alt=\"\">"
        : "<span class=\"history-thumb history-thumb-placeholder\" aria-hidden=\"true\">" +
            "<svg viewBox=\"0 0 24 24\" width=\"22\" height=\"22\"><rect x=\"3\" y=\"5\" width=\"18\" height=\"14\" rx=\"2\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\"/><circle cx=\"9\" cy=\"10\" r=\"1.8\" fill=\"currentColor\"/><path d=\"M3 17l5-4 4 3 3-2 6 4\" fill=\"none\" stroke=\"currentColor\" stroke-width=\"1.6\" stroke-linejoin=\"round\"/></svg></span>";
      var when = new Date(entry.timestamp);
      var whenText = isNaN(when.getTime()) ? "" :
        when.toLocaleDateString(undefined, { day: "numeric", month: "short" }) + "<br>" +
        when.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
      return "<li class=\"history-item\">" + thumbHtml +
        "<div class=\"history-main\">" +
          "<p class=\"history-label\">" + escapeHtml(primaryLabel(top.className)) +
            " <span class=\"history-pct\">" + pct(top.probability) + "</span></p>" +
          "<p class=\"history-detail\">" + escapeHtml(entry.sourceName || "Image") +
            (runners ? " · then " + escapeHtml(runners) : "") + "</p>" +
        "</div>" +
        "<span class=\"history-time\">" + whenText + "</span>" +
      "</li>";
    }).join("");
  }

  clearHistoryBtn.addEventListener("click", function () {
    sessionThumbs = {};
    persistHistory([]);
    try { localStorage.removeItem(HISTORY_KEY); } catch (err) { /* ignore */ }
    renderHistory([]);
    setStatus("Classification history cleared.");
  });

  renderHistory();

  if (typeof window.tf === "undefined" || typeof window.mobilenet === "undefined") {
    setModelPill("error", "Libraries failed to load");
  }

  /* ---------- GSAP entrance / scroll animations (content visible without it) ---------- */

  if (window.gsap && !reducedMotion) {
    try {
      if (window.ScrollTrigger) window.gsap.registerPlugin(window.ScrollTrigger);
      window.gsap.from(".hero > *", {
        opacity: 0, y: 22, duration: 0.7, stagger: 0.1, ease: "power2.out", clearProps: "transform,opacity"
      });
      document.querySelectorAll(".card.reveal").forEach(function (card) {
        window.gsap.from(card, {
          opacity: 0, y: 28, duration: 0.7, ease: "power2.out", clearProps: "transform,opacity",
          scrollTrigger: window.ScrollTrigger ? { trigger: card, start: "top 88%", once: true } : undefined
        });
      });
      // Safety: never leave anything hidden if an animation is interrupted.
      setTimeout(function () {
        document.querySelectorAll(".hero > *, .card.reveal").forEach(function (el) {
          el.style.opacity = "";
          el.style.transform = "";
        });
      }, 4000);
    } catch (err) {
      /* animations are decorative; the page works without them */
    }
  }
})();
