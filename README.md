# Nexus Sentinel: AI-Driven Traffic Violation Detection System

An advanced, high-fidelity Intelligent Transportation Systems (ITS) interactive surveillance dashboard integrating real-time deep learning pipelines to monitor street-level CCTV camera feeds, isolate traffic rule violators, and issue digital challans automatically.

## 🚀 Key Features

* **Multi-Object Tracking (DeepSORT)**: Dynamic tracking of urban traffic classes (cars, buses, motorcycles, auto-rickshaws, and trucks) with custom appearance re-identification to ensure identity persistence.
* **Dynamic Infraction Classification**: Dynamic detection of multiple street violations:
  * **Red Light Jump (`RED_LIGHT_VIOLATION`)** — Fined at **₹3,000 INR**
  * **Rash Driving (`RASH_DRIVING`)** — Fined at **₹5,000 INR**
  * **Speeding (`OVER_SPEED_VIOLATION`)** — Fined at **₹2,000 INR**
* **Digital RTO Challan Portal**: Autogenerates official citation receipts with government stamp seals, alphanumeric barcodes, citation audit codes, and multi-angle surviellance camera photography filters.
* **Premium Cybersecurity Aesthetics**: Cyberpunk glassmorphic dark-mode web controller, responsive radar sweeps, micro-animations, and audio alert feedbacks.

---

## 🛠️ Modular Pipeline Architecture

The system processes surveillance video feeds through a highly decoupled seven-module pipeline:

```mermaid
graph TD
    A[1. CCTV/IP Camera feed] --> B[2. Preprocessing & Normalization]
    B --> C[3. Vehicle Detection YOLOv8m]
    C --> D[4. Multi-Object Tracking DeepSORT]
    D --> E{5. Infraction Classifier}
    E -- Red Light Jump --> F[6. ANPR: WPOD-Net + Tesseract 5.0]
    E -- Rash Driving --> F
    E -- Speeding --> F
    F --> G[7. Database Logging & Digital Challan Dispatch]
    style F fill:#9d4edd,stroke:#fff,stroke-width:2px;
    style G fill:#00d2ff,stroke:#fff,stroke-width:2px;
```

---

## 📊 Experimental Performance Benchmarks (Table III)

The proposed system significantly outperforms typical YOLOv5 baselines, especially in occlusion handling, identity tracking, and ANPR alphanumeric lexicon mapping:

| Module | Performance Metric | Proposed (YOLOv8m) | Baseline (YOLOv5) | Improvement |
| :--- | :--- | :---: | :---: | :---: |
| **Vehicle Detection** | mAP@0.5 | **94.7%** | 91.2% | **+3.5%** |
| **Red-Light Infraction** | Precision Rate | **93.4%** | 88.1% | **+5.3%** |
| **Over-Speed Infraction** | F1-Score | **91.6%** | 86.4% | **+5.2%** |
| **Vehicle Identity Tracking**| MOTA Score | **79.8%** | 74.3% | **+5.5%** |
| **ANPR (Plate OCR)** | Character Accuracy | **94.2%** | 89.7% | **+4.5%** |
| **System Throughput** | Inference Speed (FPS)| **28.4 FPS** | 22.1 FPS | **+6.3 FPS** |

---

## 📁 Clean Repository Structure

Following a thorough workspace optimization, the files have been streamlined to fit perfectly on GitHub without exceeding file size limits:

```
├── web/
│   ├── index.html        # Interactive Glassmorphic Survelliance Dashboard
│   ├── app.js            # Real-time Web Simulator Engine & Telemetry UI Controller
│   ├── styles.css        # Cyberpunk visual styles and micro-animations
│   └── cctv-v1-tracks.json # Decoded tracking trajectories from DeepSORT
├── Rash-Driving/
│   ├── cctv-v1.mp4       # Surveillance video clip feed
│   └── target.png        # Evidential vehicle close-up crop
├── sample_frame_100.jpg  # ANPR lab research sample frame 1
├── sample_frame_140.jpg  # ANPR lab research sample frame 2
├── sample_frame_180.jpg  # ANPR lab research sample frame 3
├── red_sample_frame_100.jpg  # ANPR lab infraction sample frame 1
├── red_sample_frame_140.jpg  # ANPR lab infraction sample frame 2
├── red_sample_frame_180.jpg  # ANPR lab infraction sample frame 3
├── traffic .py           # Main Python deep learning inference script
├── AI_Traffic_Violation_IEEE_Final.docx.pdf # Official Research Paper
├── AI-Driven-Traffic-Violation-Detection-System.pptx # Project Presentation Slides
├── .gitignore            # Excludes OS garbage & caches
└── README.md             # This premium documentation portal
```

---

## ⚡ Quick Start

### 1. Launch the Surveillance Web Dashboard
To load the interactive surveillance workspace in your browser locally, start a lightweight web server:

```bash
# Using Python
python -m http.server 8000
```
Then navigate to: **[http://localhost:8000/web/index.html](http://localhost:8000/web/index.html)**.

### 2. Run the Deep-Learning Pipeline Script
If you want to run the python detector (loads weights, runs YOLO-World and PaliGemma fallbacks on video streams):

```bash
python "traffic .py"
```

---

## 📄 License and Academic Citation
Developed as a regional Smart City surveillance implementation. All author and academic credits belong to the research paper team.
