"""
Zero-Shot Traffic Violation Detection System
- No training required
- No fine-tuning required
- Just download pre-trained models
"""

import cv2
import numpy as np
import torch
from PIL import Image
import requests
from io import BytesIO
import os

# ============================================================================
# PART 1: INSTALLATION (Run once)
# ============================================================================

def normalize_path(path):
    if not isinstance(path, str):
        return path
    path = path.strip().strip('"').strip("'")
    return os.path.expanduser(path)


"""
pip install transformers accelerate torch opencv-python pillow
pip install git+https://github.com/ultralytics/ultralytics.git  # For YOLO-World
"""


# ============================================================================
# PART 2: ZERO-SHOT VEHICLE DETECTION with YOLO-World
# ============================================================================

class ZeroShotVehicleDetector:
    """
    YOLO-World: Detect vehicles using text prompts - NO TRAINING NEEDED
    Just describe what you want to detect
    """
    
    def __init__(self, model_size="l"):  # l = large, s = small
        from ultralytics import YOLO
        
        # Download model automatically (no training!)
        # Model file: yolov8l-world.pt (~250MB)
        self.model = YOLO(f"yolov8{model_size}-world.pt")
        self.fallback_model = YOLO("yolov8n.pt")
        
        # Define vehicle classes using plain English - just change the text!
        self.vehicle_prompt = "car . motorcycle . auto rickshaw . bus . truck . bicycle . tempo . van"
        self.prompt_labels = self.vehicle_prompt.split(" . ")
        self.coco_vehicle_map = {
            1: "bicycle",
            2: "car",
            3: "motorcycle",
            5: "bus",
            7: "truck"
        }
        
        print(f"✅ YOLO-World loaded. Detecting: {self.vehicle_prompt}")
        print("✅ Fallback YOLO model loaded for far-distance vehicle detection")
        
    def _process_results(self, results, prompt_labels=None):
        detections = []
        if len(results) > 0 and results[0].boxes is not None:
            boxes = results[0].boxes
            for box in boxes:
                x1, y1, x2, y2 = box.xyxy[0].cpu().numpy()
                confidence = float(box.conf[0].cpu().numpy())
                class_id = int(box.cls[0].cpu().numpy())
                
                if prompt_labels is not None:
                    class_name = prompt_labels[class_id] if class_id < len(prompt_labels) else "vehicle"
                else:
                    class_name = self.coco_vehicle_map.get(class_id, "vehicle")
                
                detections.append({
                    'bbox': [int(x1), int(y1), int(x2), int(y2)],
                    'confidence': confidence,
                    'class_name': class_name
                })
        return detections

    def detect(self, image_path_or_frame):
        """
        Detect vehicles in image/frame
        """
        self.model.set_classes([self.vehicle_prompt])
        results = self.model(image_path_or_frame, conf=0.25, iou=0.45)
        detections = self._process_results(results, self.prompt_labels)

        # Fallback to standard YOLO if no or too few detections
        if len(detections) < 2:
            fallback_results = self.fallback_model(
                image_path_or_frame,
                conf=0.18,
                iou=0.35,
                classes=list(self.coco_vehicle_map.keys())
            )
            fallback_detections = self._process_results(fallback_results, None)
            if len(fallback_detections) > len(detections):
                detections = fallback_detections

        return detections


class SimpleCentroidTracker:
    """Simple tracker to maintain object ids across frames."""
    def __init__(self, max_disappeared=30):
        self.next_object_id = 0
        self.objects = {}
        self.disappeared = {}
        self.max_disappeared = max_disappeared

    def register(self, detection):
        bbox = detection['bbox']
        centroid = ((bbox[0] + bbox[2]) // 2, (bbox[1] + bbox[3]) // 2)
        self.objects[self.next_object_id] = {
            'bbox': bbox,
            'centroid': centroid,
            'info': detection
        }
        self.disappeared[self.next_object_id] = 0
        self.next_object_id += 1

    def deregister(self, object_id):
        del self.objects[object_id]
        del self.disappeared[object_id]

    def update(self, detections):
        if len(detections) == 0:
            for object_id in list(self.disappeared.keys()):
                self.disappeared[object_id] += 1
                if self.disappeared[object_id] > self.max_disappeared:
                    self.deregister(object_id)
            return self.objects

        input_centroids = []
        for detection in detections:
            x1, y1, x2, y2 = detection['bbox']
            input_centroids.append(((x1 + x2) // 2, (y1 + y2) // 2))

        if len(self.objects) == 0:
            for detection in detections:
                self.register(detection)
            return self.objects

        object_ids = list(self.objects.keys())
        object_centroids = [obj['centroid'] for obj in self.objects.values()]

        distances = []
        for obj_centroid in object_centroids:
            row = [np.linalg.norm(np.array(obj_centroid) - np.array(input_centroid)) for input_centroid in input_centroids]
            distances.append(row)

        distances = np.array(distances)
        rows = distances.min(axis=1).argsort()
        cols = distances.argmin(axis=1)[rows]

        used_rows = set()
        used_cols = set()

        for row, col in zip(rows, cols):
            if row in used_rows or col in used_cols:
                continue
            object_id = object_ids[row]
            self.objects[object_id] = {
                'bbox': detections[col]['bbox'],
                'centroid': input_centroids[col],
                'info': detections[col]
            }
            self.disappeared[object_id] = 0
            used_rows.add(row)
            used_cols.add(col)

        unused_rows = set(range(len(object_centroids))) - used_rows
        unused_cols = set(range(len(input_centroids))) - used_cols

        for row in unused_rows:
            object_id = object_ids[row]
            self.disappeared[object_id] += 1
            if self.disappeared[object_id] > self.max_disappeared:
                self.deregister(object_id)

        for col in unused_cols:
            self.register(detections[col])

        return self.objects


# ============================================================================
# PART 3: ZERO-SHOT LICENSE PLATE RECOGNITION with PaliGemma
# ============================================================================

class ZeroShotLicensePlateRecognizer:
    """
    License plate recognition fallback.
    Tries gated PaliGemma first, then falls back to EasyOCR if access is unavailable.
    """
    
    def __init__(self, model_name="google/paligemma-3b-mix-448"):
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.use_paligemma = False
        self.use_easyocr = False
        self.model = None
        self.processor = None
        self.easyocr_reader = None
        
        try:
            from transformers import AutoProcessor, PaliGemmaForConditionalGeneration
            print(f"Loading PaliGemma (this will download ~3GB once)...")
            self.model = PaliGemmaForConditionalGeneration.from_pretrained(
                model_name,
                torch_dtype=torch.bfloat16,
                device_map="auto",
                low_cpu_mem_usage=True
            )
            self.processor = AutoProcessor.from_pretrained(model_name)
            self.use_paligemma = True
            print(f"✅ PaliGemma loaded on {self.device}")
        except Exception as e:
            print("⚠️ Could not load gated PaliGemma model:", e)
            print("Using EasyOCR fallback for license plate recognition.")
            self._init_easyocr()
        
    def _init_easyocr(self):
        try:
            import easyocr
            self.easyocr_reader = easyocr.Reader(['en'], gpu=torch.cuda.is_available())
            self.use_easyocr = True
            print("✅ EasyOCR loaded for license plate recognition.")
        except Exception as e:
            print("❌ EasyOCR could not be initialized:", e)
            self.use_easyocr = False
    
    def recognize_plate(self, image):
        if isinstance(image, np.ndarray):
            image = cv2.cvtColor(image, cv2.COLOR_BGR2RGB)
            image = Image.fromarray(image)

        if self.use_paligemma:
            prompt = "detect license plate"
            inputs = self.processor(prompt, image, return_tensors="pt").to(self.device)
            with torch.no_grad():
                outputs = self.model.generate(
                    **inputs,
                    max_new_tokens=20,
                    do_sample=False
                )
            plate_text = self.processor.decode(outputs[0], skip_special_tokens=True)
            plate_number = plate_text.replace(prompt, "").strip()
            return plate_number if len(plate_number) >= 4 else None
        
        if self.use_easyocr:
            if isinstance(image, Image.Image):
                image = np.array(image)
            gray = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY) if image.ndim == 3 else image
            results = self.easyocr_reader.readtext(gray)
            if not results:
                return None
            # Return the highest-confidence text
            text = max(results, key=lambda r: r[2])[1]
            return text.strip() if text else None

        return None
    
    def detect_multiple_attributes(self, image):
        if self.use_paligemma:
            attributes = {}
            questions = {
                'plate': "detect license plate",
                'color': "what color is the vehicle?",
                'type': "what type of vehicle is this?"
            }
            for key, prompt in questions.items():
                inputs = self.processor(prompt, image, return_tensors="pt").to(self.device)
                with torch.no_grad():
                    outputs = self.model.generate(**inputs, max_new_tokens=20, do_sample=False)
                answer = self.processor.decode(outputs[0], skip_special_tokens=True)
                attributes[key] = answer.replace(prompt, "").strip()
            return attributes
        
        return {
            'plate': self.recognize_plate(image),
            'color': None,
            'type': None
        }


# ============================================================================
# PART 4: ZERO-SHOT RED LIGHT & SPEED VIOLATION DETECTION
# ============================================================================

class ZeroShotViolationDetector:
    """
    Uses simple computer vision + CLIP for zero-shot violation detection
    No training needed - uses frame differencing and text embeddings
    """
    
    def __init__(self, traffic_light_roi=None):
        import clip
        self.device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
        # Load CLIP for zero-shot classification
        self.clip_model, self.preprocess = clip.load("ViT-B/32", device=self.device)
        
        # Define violation types as text prompts
        self.violation_prompts = [
            "red traffic light",      # For red light detection
            "green traffic light",
            "yellow traffic light",
            "vehicle crossing stop line"  # For violation detection
        ]
        
        # Encode text prompts (once)
        self.text_features = self.clip_model.encode_text(
            clip.tokenize(self.violation_prompts).to(self.device)
        )
        
        self.prev_frame = None
        self.stop_line_y = None
        self.violated_ids = set()
        self.traffic_light_roi = traffic_light_roi
        
    def set_stop_line(self, y_coordinate):
        """Set virtual stop line position"""
        self.stop_line_y = y_coordinate
        
    def set_traffic_light_roi(self, roi):
        """Set traffic light region of interest as (x1, y1, x2, y2)."""
        self.traffic_light_roi = roi
        
    def compute_traffic_light_rois(self, frame):
        """Compute candidate regions for traffic light detection."""
        h, w = frame.shape[:2]
        roi_height = max(1, int(h * 0.18))
        roi_width = max(1, int(w * 0.18))
        candidates = []

        if self.traffic_light_roi is not None:
            candidates.append(self.traffic_light_roi)

        candidates.extend([
            (int(w * 0.40), 0, int(w * 0.60), roi_height),
            (0, 0, roi_width, roi_height),
            (w - roi_width, 0, w, roi_height)
        ])

        valid_rois = []
        for x1, y1, x2, y2 in candidates:
            x1, y1 = max(0, x1), max(0, y1)
            x2, y2 = min(w, x2), min(h, y2)
            if x1 < x2 and y1 < y2:
                valid_rois.append((x1, y1, x2, y2))

        if not valid_rois:
            valid_rois.append((0, 0, w, roi_height))

        return valid_rois

    def classify_traffic_light_roi(self, roi_frame):
        """Classify a single ROI using CLIP and HSV fallbacks."""
        if roi_frame.size == 0:
            return 'UNKNOWN', 0.0

        image = cv2.cvtColor(roi_frame, cv2.COLOR_BGR2RGB)
        image = Image.fromarray(image)
        image_input = self.preprocess(image).unsqueeze(0).to(self.device)

        with torch.no_grad():
            image_features = self.clip_model.encode_image(image_input)
            image_features = image_features / image_features.norm(dim=-1, keepdim=True)
        text_features = self.text_features / self.text_features.norm(dim=-1, keepdim=True)
        similarity = (image_features @ text_features.T).softmax(dim=-1)

        colors = ['RED', 'GREEN', 'YELLOW']
        predicted_idx = similarity[0, :3].argmax().item()
        predicted_confidence = float(similarity[0, predicted_idx])
        predicted_color = colors[predicted_idx]

        if predicted_confidence > 0.30:
            return predicted_color, predicted_confidence

        hsv_color = self.detect_traffic_light_color_hsv(roi_frame)
        if hsv_color != 'UNKNOWN':
            return hsv_color, 0.24

        return 'UNKNOWN', 0.0

    def detect_traffic_light_color(self, frame):
        """
        Zero-shot traffic light color detection using CLIP on top-scene ROIs.
        Falls back to HSV color heuristics if CLIP confidence is low.
        """
        best_color = 'UNKNOWN'
        best_confidence = 0.0
        best_roi = None

        for roi_box in self.compute_traffic_light_rois(frame):
            x1, y1, x2, y2 = roi_box
            roi = frame[y1:y2, x1:x2]
            color, confidence = self.classify_traffic_light_roi(roi)
            if confidence > best_confidence and color != 'UNKNOWN':
                best_color = color
                best_confidence = confidence
                best_roi = roi_box

        if best_color == 'UNKNOWN':
            default_roi = self.compute_traffic_light_rois(frame)[0]
            self.traffic_light_roi = default_roi
        elif best_roi is not None:
            self.traffic_light_roi = best_roi

        return best_color
        
    def detect_traffic_light_color_hsv(self, roi):
        """Fallback color detection using HSV thresholds in the ROI."""
        if roi is None or roi.size == 0:
            return 'UNKNOWN'
        hsv = cv2.cvtColor(roi, cv2.COLOR_BGR2HSV)
        area = max(1, roi.shape[0] * roi.shape[1])
        
        red_mask1 = cv2.inRange(hsv, np.array([0, 120, 80]), np.array([10, 255, 255]))
        red_mask2 = cv2.inRange(hsv, np.array([160, 120, 80]), np.array([179, 255, 255]))
        red_count = int(cv2.countNonZero(red_mask1) + cv2.countNonZero(red_mask2))
        green_mask = cv2.inRange(hsv, np.array([35, 80, 80]), np.array([90, 255, 255]))
        green_count = int(cv2.countNonZero(green_mask))
        yellow_mask = cv2.inRange(hsv, np.array([15, 100, 100]), np.array([35, 255, 255]))
        yellow_count = int(cv2.countNonZero(yellow_mask))
        
        if red_count / area > 0.006:
            return 'RED'
        if green_count / area > 0.006:
            return 'GREEN'
        if yellow_count / area > 0.006:
            return 'YELLOW'
        return 'UNKNOWN'
    
    def detect_motion(self, frame):
        """
        Detect moving vehicles using frame differencing
        Simple, no training needed
        """
        gray = cv2.cvtColor(frame, cv2.COLOR_BGR2GRAY)
        gray = cv2.GaussianBlur(gray, (21, 21), 0)
        
        if self.prev_frame is None:
            self.prev_frame = gray
            return None
        
        # Frame difference
        diff = cv2.absdiff(self.prev_frame, gray)
        thresh = cv2.threshold(diff, 25, 255, cv2.THRESH_BINARY)[1]
        
        # Dilate to fill holes
        thresh = cv2.dilate(thresh, None, iterations=2)
        
        # Find contours (moving objects)
        contours, _ = cv2.findContours(thresh, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
        
        moving_objects = []
        for contour in contours:
            if cv2.contourArea(contour) > 500:  # Minimum size filter
                x, y, w, h = cv2.boundingRect(contour)
                moving_objects.append((x, y, w, h))
        
        self.prev_frame = gray
        return moving_objects
    
    def check_red_light_violation(self, tracked_vehicles):
        """
        Check if any tracked vehicle crossed the stop line during red light.
        """
        if self.stop_line_y is None:
            return []

        violation_ids = []
        for vehicle in tracked_vehicles:
            x1, y1, x2, y2 = vehicle['bbox']
            obj_bottom = y2
            object_id = vehicle.get('id')

            if object_id is None:
                continue

            if obj_bottom > self.stop_line_y and object_id not in self.violated_ids:
                self.violated_ids.add(object_id)
                violation_ids.append(object_id)

        return violation_ids


# ============================================================================
# PART 5: MAIN ZERO-SHOT SYSTEM
# ============================================================================

class ZeroShotTrafficViolationSystem:
    """
    Complete zero-shot traffic violation detection system
    NO TRAINING REQUIRED - just download models and run
    """
    
    def __init__(self):
        print("="*60)
        print("ZERO-SHOT TRAFFIC VIOLATION DETECTION SYSTEM")
        print("No training required - using pre-trained models only")
        print("="*60)
        
        print("\n[1/3] Loading YOLO-World for vehicle detection...")
        self.vehicle_detector = ZeroShotVehicleDetector(model_size="l")  # Use 'l' for better accuracy
        
        print("[2/3] Loading PaliGemma for license plate recognition...")
        self.plate_recognizer = ZeroShotLicensePlateRecognizer()
        
        print("[3/3] Initializing violation detection...")
        self.violation_detector = ZeroShotViolationDetector()
        self.tracker = SimpleCentroidTracker(max_disappeared=20)
        
        print("\n✅ System ready! (All models loaded, no training performed)\n")
    
    def process_frame(self, frame, frame_count=0, fps=30):
        """
        Process a single frame through zero-shot pipeline
        """
        violations = []
        
        # Step 1: Detect vehicles (zero-shot with text prompts)
        vehicles = self.vehicle_detector.detect(frame)
        tracked_objects = self.tracker.update(vehicles)
        tracked_vehicles = []
        for object_id, obj in tracked_objects.items():
            info = obj['info']
            tracked_vehicles.append({
                'id': object_id,
                'bbox': obj['bbox'],
                'confidence': info.get('confidence', 0.0),
                'class_name': info.get('class_name', 'vehicle')
            })
        
        # Step 2: Detect traffic light state using top ROIs
        traffic_light = self.violation_detector.detect_traffic_light_color(frame)
        roi_box = self.violation_detector.traffic_light_roi or self.violation_detector.compute_traffic_light_rois(frame)[0]
        
        # Step 3: Detect moving objects (frame differencing)
        self.violation_detector.detect_motion(frame)
        
        # Step 4: Check for red light violation using tracked vehicles
        if traffic_light == 'RED':
            violation_ids = self.violation_detector.check_red_light_violation(tracked_vehicles)
            for object_id in violation_ids:
                vehicle = next((v for v in tracked_vehicles if v['id'] == object_id), None)
                if vehicle is None:
                    continue
                x1, y1, x2, y2 = vehicle['bbox']
                vehicle_crop = frame[y1:y2, x1:x2]
                plate_number = self.plate_recognizer.recognize_plate(vehicle_crop)
                violations.append({
                    'frame': frame_count,
                    'type': 'RED_LIGHT_VIOLATION',
                    'plate': plate_number,
                    'confidence': vehicle['confidence'],
                    'object_id': object_id,
                    'timestamp': frame_count / fps
                })

        # Step 5: Annotate frame
        annotated = self.annotate_frame(frame, tracked_vehicles, traffic_light, violations, roi_box)
        
        return annotated, violations    
    def annotate_frame(self, frame, vehicles, traffic_light, violations, roi_box=None):
        """Draw annotations on frame"""
        # Draw vehicle bounding boxes
        for vehicle in vehicles:
            x1, y1, x2, y2 = vehicle['bbox']
            cv2.rectangle(frame, (x1, y1), (x2, y2), (0, 255, 0), 2)
            label = f"ID:{vehicle.get('id', '?')} {vehicle['class_name']} {vehicle['confidence']:.2f}"
            cv2.putText(frame, label,
                       (x1, y1-5), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 255, 0), 1)
        
        # Draw traffic light ROI
        if roi_box is not None:
            x1, y1, x2, y2 = roi_box
            cv2.rectangle(frame, (x1, y1), (x2, y2), (255, 255, 0), 2)
            cv2.putText(frame, "TRAFFIC LIGHT ROI", (x1, max(15, y1-10)),
                       cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 0), 1)
        
        # Draw stop line if set
        if self.violation_detector.stop_line_y:
            cv2.line(frame, (0, self.violation_detector.stop_line_y),
                    (frame.shape[1], self.violation_detector.stop_line_y),
                    (0, 0, 255), 3)
            cv2.putText(frame, "STOP LINE", (10, self.violation_detector.stop_line_y - 5),
                       cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0, 0, 255), 2)
        
        # Draw traffic light status
        color_map = {'RED': (0, 0, 255), 'GREEN': (0, 255, 0), 
                     'YELLOW': (0, 255, 255), 'UNKNOWN': (255, 255, 255)}
        cv2.putText(frame, f"TRAFFIC LIGHT: {traffic_light}",
                   (10, 30), cv2.FONT_HERSHEY_SIMPLEX, 0.7, color_map.get(traffic_light, (255,255,255)), 2)
        
        # Draw violations
        for v in violations:
            cv2.putText(frame, f"VIOLATION: {v['type']}",
                       (10, 60), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0, 0, 255), 2)
            if v.get('plate'):
                cv2.putText(frame, f"PLATE: {v['plate']}",
                           (10, 85), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (255, 255, 0), 2)
        
        return frame
    
    def run_video(self, video_source=0, stop_line_y=None, resize_scale=1.0, frame_skip=1):
        """
        Run detection on video stream
        
        Args:
            video_source: 0 for webcam, or path to video file
            stop_line_y: Y-coordinate of virtual stop line
            resize_scale: float scale to resize frames before processing
            frame_skip: process every Nth frame for speed
        """
        # Set stop line if provided
        if stop_line_y:
            self.violation_detector.set_stop_line(stop_line_y)
        
        cap = cv2.VideoCapture(video_source)
        if not cap.isOpened():
            print(f"Error: Cannot open video source {video_source}")
            return
        
        frame_count = 0
        last_annotated = None
        print(f"Processing video... Press 'q' to quit, 's' to set stop line")
        if frame_skip > 1:
            print(f"Skipping frames: processing 1 every {frame_skip} frames")
        if resize_scale != 1.0:
            print(f"Resizing frames by scale {resize_scale}")
        
        while True:
            ret, frame = cap.read()
            if not ret:
                break
            
            if resize_scale != 1.0:
                frame = cv2.resize(frame, (0, 0), fx=resize_scale, fy=resize_scale, interpolation=cv2.INTER_LINEAR)
            
            if frame_count % frame_skip == 0:
                annotated_frame, violations = self.process_frame(frame, frame_count)
                last_annotated = annotated_frame
            else:
                annotated_frame = last_annotated if last_annotated is not None else frame
                violations = []
            
            # Display results
            cv2.imshow("Zero-Shot Traffic Violation Detection", annotated_frame)
            
            # Print violations
            for v in violations:
                print(f"🚨 Frame {frame_count}: {v['type']} - Plate: {v.get('plate', 'NOT DETECTED')}")
            
            # Handle key presses
            key = cv2.waitKey(1) & 0xFF
            if key == ord('q'):
                break
            elif key == ord('s'):
                # Set stop line at mouse click
                def set_line(event, x, y, flags, param):
                    if event == cv2.EVENT_LBUTTONDOWN:
                        self.violation_detector.set_stop_line(y)
                        print(f"Stop line set at Y={y}")
                        cv2.destroyWindow("Set Stop Line")
                
                cv2.namedWindow("Set Stop Line")
                cv2.setMouseCallback("Set Stop Line", set_line)
                cv2.imshow("Set Stop Line", frame)
                cv2.waitKey(0)
            
            frame_count += 1
        
        cap.release()
        cv2.destroyAllWindows()
        print(f"\n✅ Processing complete. Processed {frame_count} frames.")


# ============================================================================
# PART 6: SIMPLE IMAGE TEST
# ============================================================================

def test_on_image(image_path):
    """
    Quick test on a single image
    """
    print(f"\nTesting on image: {image_path}")
    
    # Read image
    frame = cv2.imread(image_path)
    if frame is None:
        print(f"Error: Cannot read image {image_path}")
        return
    
    # Initialize system
    system = ZeroShotTrafficViolationSystem()
    
    # Process
    annotated, violations = system.process_frame(frame)
    
    # Show result
    cv2.imshow("Result", annotated)
    cv2.waitKey(0)
    cv2.destroyAllWindows()
    
    return violations


# ============================================================================
# MAIN ENTRY POINT
# ============================================================================

if __name__ == "__main__":
    print("""
    ╔══════════════════════════════════════════════════════════════════╗
    ║     ZERO-SHOT TRAFFIC VIOLATION DETECTION SYSTEM                ║
    ║                  NO TRAINING REQUIRED!                          ║
    ╚══════════════════════════════════════════════════════════════════╝
    
    This system uses:
    • YOLO-World → Zero-shot vehicle detection with text prompts
    • PaliGemma → Zero-shot license plate recognition
    • CLIP → Zero-shot traffic light classification
    
    No fine-tuning, no training data, no labels needed!
    """)
    
    print("\nChoose an option:")
    print("1. Run on webcam (set stop line with 's' key)")
    print("2. Run on video file")
    print("3. Test on single image")
    
    choice = input("\nEnter choice (1-3): ").strip()
    
    system = ZeroShotTrafficViolationSystem()
    
    if choice == '1':
        stop_line = input("Enter stop line Y-coordinate (optional, press Enter to set later): ").strip()
        stop_line_y = int(stop_line) if stop_line else None
        frame_skip = input("Enter frame skip (1=every frame, 2=every 2nd frame, default 1): ").strip()
        resize_scale = input("Enter resize scale (1.0=full size, 0.5=half size, default 1.0): ").strip()
        frame_skip = int(frame_skip) if frame_skip else 1
        resize_scale = float(resize_scale) if resize_scale else 1.0
        system.run_video(0, stop_line_y, resize_scale=resize_scale, frame_skip=frame_skip)
        
    elif choice == '2':
        video_path = normalize_path(input("Enter video file path: "))
        stop_line = input("Enter stop line Y-coordinate (optional): ").strip()
        stop_line_y = int(stop_line) if stop_line else None
        frame_skip = input("Enter frame skip (1=every frame, 2=every 2nd frame, default 1): ").strip()
        resize_scale = input("Enter resize scale (1.0=full size, 0.5=half size, default 1.0): ").strip()
        frame_skip = int(frame_skip) if frame_skip else 1
        resize_scale = float(resize_scale) if resize_scale else 1.0
        system.run_video(video_path, stop_line_y, resize_scale=resize_scale, frame_skip=frame_skip)
        
    elif choice == '3':
        image_path = normalize_path(input("Enter image file path: "))
        test_on_image(image_path)
    
    else:
        print("Invalid choice")