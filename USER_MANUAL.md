# Nexus Sentinel: User Manual & Run Guide

Welcome to the **Nexus Sentinel AI-Driven Traffic Violation Detection System** installation and execution manual. This guide will walk you through setting up all dependencies with a single command line and running the dynamic components of the system.

---

## 📋 System Prerequisites

Before installation, ensure your system has the following core runtimes:
* **Python**: `Version 3.8 to 3.11` (Python 3.10 is recommended).
* **Git**: Installed and configured in your environment path (needed to fetch the CLIP repository).
* **C++ Build Tools** (Optional): Standard Microsoft C++ Build Tools or GCC (needed by EasyOCR/Tesseract compiles if pre-built wheels aren't found).

---

## ⚡ Installation (One-Command-Line Install)

To install all computer vision, deep learning, OCR, and tracking dependencies, open your terminal (Command Prompt, PowerShell, or Bash) in the project directory and run:

```bash
pip install -r requirements.txt
```

> [!NOTE]
> This single command stages and installs:
> 1. **`torch` & `torchvision`**: PyTorch neural network runtimes.
> 2. **`ultralytics`**: YOLOv8 & YOLO-World zero-shot vehicle detection heads.
> 3. **`transformers` & `accelerate`**: Gated Google PaliGemma Vision-Language Models.
> 4. **`easyocr`**: Fallback OCR license plate reader.
> 5. **`CLIP`**: OpenAI's zero-shot similarity visual-text embedding classifier.

---

## 🖥️ Running the Interactive Web Dashboard

The web dashboard is fully configured to replay actual tracked coordinates on the `cctv-v1.mp4` video feed, isolated exclusively to the speeding target dark SUV with dynamic RTO fines and multi-angle camera receipt captures.

### Launch Command
To launch the dashboard locally, start a lightweight web server in your terminal:

```bash
python -m http.server 8000
```

### Access URL
Once the server is running, open any modern web browser (Chrome, Edge, Firefox, or Safari) and go to:
👉 **[http://localhost:8000/web/index.html](http://localhost:8000/web/index.html)**

---

## 🐍 Running the Core Deep-Learning Pipeline

If you want to run the python-side deep-learning inference loop that loads model weights, connects to cameras or videos, and runs YOLO-World + CLIP + PaliGemma classifiers, run this command:

```bash
python "traffic .py"
```

### Script Execution Parameters:
Upon running, the script will prompt you:
```text
Choose input source:
1. Webcam stream
2. Video file (cctv-v1.mp4)
Choice (1-2): 
```
* Select `2` and enter `Rash-Driving/cctv-v1.mp4` to run the deep neural net replay directly on the surveillance video clip!

---

## 🎨 Interactive Dashboard Telemetry Controls

When navigating the web dashboard locally, you have full control over the visual HUD telemetry:
* **Violators Only Toggle**: Toggle the checkbox in the feed controls to dynamically hide all normal, law-abiding traffic and isolate the target SUV.
* **Stop Line Slider**: Drag the red slider directly on the canvas (or adjust the slider control at the bottom) to re-position the stop line boundary.
* **YOLO Confidence Slider**: Fine-tune the YOLOv8 zero-shot confidence threshold dynamically in real-time.
* **Digital Challan modal**: Click **Challan** on any alert card in the **REAL-TIME VIOLATIONS FEED** to view detailed citation receipts showing dynamic angles, specific RTO penalty fines, and timestamps.

---

## 🔍 Troubleshooting Guide

> [!WARNING]
> **Issue: Git Clone Failure during `CLIP` install**
> * **Fix**: Ensure that **Git** is installed and globally available in your command line path. You can verify this by running `git --version`.

> [!TIP]
> **Issue: Low FPS on Deep-Learning python run**
> * **Fix**: PyTorch defaults to CPU if CUDA is not configured. For GPU acceleration (28.4 FPS), install the PyTorch CUDA-enabled wheels matching your Nvidia CUDA toolkit driver version (e.g. CUDA 11.8/12.1). Refer to [pytorch.org](https://pytorch.org/).
