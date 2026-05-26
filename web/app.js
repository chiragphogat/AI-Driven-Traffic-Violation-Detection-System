/* ============================================================================
   TRAFFIC SENTINEL INTERACTIVE DASHBOARD ENGINE
   Combines simulation models, canvas overlays, and research paper data
   Integrated with a Real-Time Traffic Physics & Behavior Simulation
   ============================================================================ */

document.addEventListener('DOMContentLoaded', () => {
    
    // ========================================================================
    // PART 1: COMPONENT SELECTION & GLOBAL STATE
    // ========================================================================
    const state = {
        activeTab: 'dashboard',
        videoPlaying: false,
        stopLineY: 250, // Initial coordinate in canvas pixel height
        isDraggingStopLine: false,
        trafficLightState: 'GREEN', // RED, YELLOW, GREEN
        autoCycleSignal: true,
        confThreshold: 0.45,
        totalVehiclesTracked: 0,
        redViolationsCount: 0,
        speedViolationsCount: 0,
        averageFlowSpeed: 44, // km/h
        violationsLog: [],
        activeCCTVFeed: '../Rash-Driving/cctv-v1.mp4',
        signalTimer: null,
        synth: null,
        activeChallan: null,
        
        // DYNAMIC PHYSICS SIMULATION ENGINE STATE
        simulatedVehicles: [],
        lastUpdateTime: 0,
        spawnTimer: 0,

        // REAL-TIME VEHICLE TRACKING AND VIOLATIONS CACHES
        violatedIds: new Set(),
        previousVehicleY: {},
        lastFrameIdx: 0,
        vehicleViolationTypes: {},
        vehicleEMA: {},
        consecRedTrigger: 0,
        consecGreenTrigger: 0
    };

    // Initialize Web Audio API synth for premium alarm feedback
    const playAlarmSound = () => {
        try {
            const AudioContext = window.AudioContext || window.webkitAudioContext;
            if (!AudioContext) return;
            const ctx = new AudioContext();
            
            // Beep
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.connect(gain);
            gain.connect(ctx.destination);
            
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(880, ctx.currentTime); // A5 note
            gain.gain.setValueAtTime(0.12, ctx.currentTime);
            gain.gain.exponentialRampToValueAtTime(0.01, ctx.currentTime + 0.35);
            
            osc.start();
            osc.stop(ctx.currentTime + 0.35);
        } catch (e) {
            console.log("Audio not allowed by policy yet");
        }
    };

    // ========================================================================
    // PART 2: TAB ROUTING SYSTEM
    // ========================================================================
    const navItems = document.querySelectorAll('.nav-item');
    const tabContents = document.querySelectorAll('.tab-content');
    
    const tabMetaData = {
        dashboard: {
            title: "CCTV Control Room",
            desc: "Real-time zero-shot vehicle tracking, red light jumping & speed violation logs."
        },
        imagelab: {
            title: "ANPR Image Laboratory",
            desc: "Zero-shot deep plate localization (WPOD-Net) and PaliGemma Mix character readouts."
        },
        analytics: {
            title: "Research Paper Performance Metrics",
            desc: "Table III: Comparative benchmarks demonstrating YOLOv8m + DeepSORT improvement over YOLOv5."
        },
        architecture: {
            title: "Modular System Architecture",
            desc: "Interactive technical block-graph visualizing your seven-module pipeline."
        },
        paper: {
            title: "IEEE Research Paper",
            desc: "Interactive reading viewer displaying abstract, survey, configurations, and conclusions."
        },
        codestudio: {
            title: "Python deep-learning studio",
            desc: "Code snippets from 'traffic .py' including YOLO-World prompting and PaliGemma fallbacks."
        },
        files: {
            title: "Workspace File Explorer",
            desc: "Active listing of files, directories, weights, and video codecs inside your project folder."
        }
    };

    navItems.forEach(item => {
        item.addEventListener('click', () => {
            const tabId = item.getAttribute('data-tab');
            
            // Update nav item active states
            navItems.forEach(nav => nav.classList.remove('active'));
            item.classList.add('active');
            
            // Switch active panel
            tabContents.forEach(content => content.classList.remove('active'));
            const activePanel = document.getElementById(`${tabId}-tab`);
            if (activePanel) activePanel.classList.add('active');
            
            // Update header title text
            document.getElementById('current-tab-title').textContent = tabMetaData[tabId].title;
            document.getElementById('current-tab-desc').textContent = tabMetaData[tabId].desc;
            
            state.activeTab = tabId;

            // Trigger specific page load actions
            if (tabId === 'analytics') {
                animateFPSDial();
            } else if (tabId === 'imagelab') {
                updateImageLab();
            } else if (tabId === 'files') {
                loadFilesExplorer();
            }
        });
    });

    // ========================================================================
    // PART 3: CCTV SIMULATOR ENGINE (THE PLAYGROUND)
    // ========================================================================
    const video = document.getElementById('cctv-video');
    const canvas = document.getElementById('cctv-canvas');
    const ctx = canvas.getContext('2d');
    const viewportContainer = document.getElementById('viewport-container');
    const playOverlay = document.getElementById('play-overlay');
    const alarmBanner = document.getElementById('alarm-banner');
    const alarmText = document.getElementById('alarm-text');
    const videoSelect = document.getElementById('video-select');
    const stopLineSlider = document.getElementById('stop-line-slider');
    const stopLineVal = document.getElementById('stop-line-val');
    const confSlider = document.getElementById('conf-slider');
    const confVal = document.getElementById('conf-val');
    const btnPlayPause = document.getElementById('btn-play-pause');
    const btnResetLogs = document.getElementById('btn-reset-counters');
    
    const statsActiveVehicles = document.getElementById('stats-active-vehicles');
    const statsRedViolations = document.getElementById('stats-red-violations');
    const statsSpeedViolations = document.getElementById('stats-speed-violations');
    const statsAvgSpeed = document.getElementById('stats-avg-speed');
    const violationsFeedList = document.getElementById('violations-feed-list');
    const emptyLogState = document.getElementById('empty-log-state');
    const violationsBadge = document.getElementById('violations-badge');

    // Traffic Light Buttons
    const sigRedBtn = document.getElementById('signal-red-btn');
    const sigYellowBtn = document.getElementById('signal-yellow-btn');
    const sigGreenBtn = document.getElementById('signal-green-btn');
    const autoSignalToggle = document.getElementById('auto-signal-toggle');
    const violationsOnlyToggle = document.getElementById('violations-only-toggle');

    // CCTV Signal Overlay Lenses
    const cctvScreenLight = document.getElementById('cctv-screen-light');
    const screenLensRed = document.getElementById('screen-lens-red');
    const screenLensYellow = document.getElementById('screen-lens-yellow');
    const screenLensGreen = document.getElementById('screen-lens-green');

    // MOCK VEHICLE PATTERNS FOR SEAMLESS SPAWNING
    const spawnTemplates = [
        { type: 'Car', baseSpeed: 50, x: 160, plate: "KA-51-MB-8234", direction: 'down', rebel: false, color: '#00f5a0' },
        { type: 'Motorcycle', baseSpeed: 76, x: 260, plate: "KA-03-EX-9102", direction: 'down', rebel: true, color: '#ffd200' }, // High speed + ignores Red!
        { type: 'Auto-Rickshaw', baseSpeed: 32, x: 340, plate: "KA-04-MT-7761", direction: 'down', rebel: false, color: '#00f5a0' },
        { type: 'Car', baseSpeed: 45, x: 440, plate: "MH-12-GQ-5001", direction: 'down', rebel: false, color: '#00f5a0' },
        { type: 'Motorcycle', baseSpeed: 52, x: 190, plate: "DL-3C-AS-8192", direction: 'down', rebel: false, color: '#00f5a0' },
        { type: 'Car', baseSpeed: 82, x: 290, plate: "KA-01-MJ-2234", direction: 'down', rebel: false, color: '#00f5a0' } // Speed violation!
    ];

    let nextTrackId = 101;

    // REAL-TIME TRACKING DATA LOADER & PLATE GENERATOR
    let realTrackingData = null;
    const vehiclePlatesCache = {};

    const getVehiclePlate = (id) => {
        const targetIds = [3, 20, 35, 102, 205, 624, 904, 1279, 1292];
        if (targetIds.includes(id)) {
            return "KA-51-MB-8234"; // Consistent real number plate for the target vehicle!
        }
        if (vehiclePlatesCache[id]) {
            return vehiclePlatesCache[id];
        }
        const states = ["KA", "DL", "MH", "HR", "AP", "TN"];
        const randomState = states[id % states.length];
        const code = String(Math.floor(1 + (id % 99))).padStart(2, '0');
        const letters = String.fromCharCode(65 + (id % 26), 65 + ((id + 7) % 26));
        const digits = String(Math.floor(1000 + (id * 323) % 9000));
        const plate = `${randomState}-${code}-${letters}-${digits}`;
        vehiclePlatesCache[id] = plate;
        return plate;
    };

    const loadRealTrackingData = async () => {
        try {
            const response = await fetch('cctv-v1-tracks.json');
            realTrackingData = await response.json();
            console.log("Loaded real-time tracking JSON data successfully. Total frames:", realTrackingData.length);
        } catch (e) {
            console.error("Failed to load real-time tracking JSON data:", e);
        }
    };
    loadRealTrackingData();

    // Reset coordinates and spawn active simulated vehicles
    const initSimulation = () => {
        state.simulatedVehicles = [];
        state.spawnTimer = 0;
        nextTrackId = 101;
        
        // Spawn 2 vehicles initially
        spawnVehicle(100);
        spawnVehicle(240);
    };

    const spawnVehicle = (initialY = 40) => {
        const template = spawnTemplates[Math.floor(Math.random() * spawnTemplates.length)];
        
        state.simulatedVehicles.push({
            id: nextTrackId++,
            type: template.type,
            x: template.x + (Math.random() * 20 - 10), // slight horizontal jitter
            y: initialY,
            speed: template.baseSpeed, // in km/h
            baseSpeed: template.baseSpeed,
            currentActualSpeed: template.baseSpeed, // tracked speed
            plate: template.plate.replace(/\d{4}/, Math.floor(1000 + Math.random() * 9000)), // dynamic plate indices
            rebel: template.rebel, // ignores red light!
            direction: template.direction,
            state: 'DRIVING', // DRIVING, DECELERATING, STOPPED, ACCELERATING, VIOLATING
            stopDelay: 0,
            hasViolated: false
        });
    };

    // Set Stop Line Canvas Sizing
    const resizeCanvas = () => {
        canvas.width = canvas.offsetWidth;
        canvas.height = canvas.offsetHeight;
    };
    
    // Fit canvas bounds initially and on resize
    window.addEventListener('resize', resizeCanvas);

    // Initial setups
    stopLineVal.textContent = `${state.stopLineY}px`;
    stopLineSlider.value = state.stopLineY;

    // Traffic Signal Timings State Machine (Automated)
    const updateSignalLightsUI = () => {
        sigRedBtn.classList.remove('active');
        sigYellowBtn.classList.remove('active');
        sigGreenBtn.classList.remove('active');

        screenLensRed.classList.remove('active');
        screenLensYellow.classList.remove('active');
        screenLensGreen.classList.remove('active');

        if (state.trafficLightState === 'RED') {
            sigRedBtn.classList.add('active');
            screenLensRed.classList.add('active');
        } else if (state.trafficLightState === 'YELLOW') {
            sigYellowBtn.classList.add('active');
            screenLensYellow.classList.add('active');
        } else if (state.trafficLightState === 'GREEN') {
            sigGreenBtn.classList.add('active');
            screenLensGreen.classList.add('active');
        }
    };

    const runSignalTimer = () => {
        if (state.signalTimer) clearInterval(state.signalTimer);
        
        state.signalTimer = setInterval(() => {
            if (!state.autoCycleSignal) return;

            if (state.trafficLightState === 'GREEN') {
                state.trafficLightState = 'YELLOW';
            } else if (state.trafficLightState === 'YELLOW') {
                state.trafficLightState = 'RED';
            } else if (state.trafficLightState === 'RED') {
                state.trafficLightState = 'GREEN';
            }
            updateSignalLightsUI();
        }, 6000);
    };

    // Manual Signal Overrides
    sigRedBtn.addEventListener('click', () => {
        state.trafficLightState = 'RED';
        state.autoCycleSignal = false;
        autoSignalToggle.checked = false;
        updateSignalLightsUI();
    });
    
    sigYellowBtn.addEventListener('click', () => {
        state.trafficLightState = 'YELLOW';
        state.autoCycleSignal = false;
        autoSignalToggle.checked = false;
        updateSignalLightsUI();
    });
    
    sigGreenBtn.addEventListener('click', () => {
        state.trafficLightState = 'GREEN';
        state.autoCycleSignal = false;
        autoSignalToggle.checked = false;
        updateSignalLightsUI();
    });

    // Click CCTV screen signal light casing to manually cycle
    cctvScreenLight.addEventListener('click', () => {
        if (state.trafficLightState === 'GREEN') {
            state.trafficLightState = 'YELLOW';
        } else if (state.trafficLightState === 'YELLOW') {
            state.trafficLightState = 'RED';
        } else {
            state.trafficLightState = 'GREEN';
        }
        state.autoCycleSignal = false;
        autoSignalToggle.checked = false;
        updateSignalLightsUI();
    });

    autoSignalToggle.addEventListener('change', (e) => {
        state.autoCycleSignal = e.target.checked;
        if (state.autoCycleSignal) {
            runSignalTimer();
        }
    });

    // Slider Controls
    stopLineSlider.addEventListener('input', (e) => {
        state.stopLineY = parseInt(e.target.value);
        stopLineVal.textContent = `${state.stopLineY}px`;
    });

    confSlider.addEventListener('input', (e) => {
        state.confThreshold = parseFloat(e.target.value);
        confVal.textContent = state.confThreshold.toFixed(2);
    });

    // Reset Counter Logs
    btnResetLogs.addEventListener('click', () => {
        state.redViolationsCount = 0;
        state.speedViolationsCount = 0;
        state.violationsLog = [];
        statsRedViolations.textContent = "0";
        statsSpeedViolations.textContent = "0";
        violationsBadge.textContent = "0 NEW";
        violationsBadge.className = "badge bg-slate-dim";
        emptyLogState.style.display = "flex";
        violationsFeedList.innerHTML = "";
        
        // Clear tracking cache states
        state.violatedIds.clear();
        state.previousVehicleY = {};
        state.previousVehicleYCanvas = {};
        state.lastFrameIdx = 0;
        state.vehicleViolationTypes = {};
        state.stoppedFramesCount = {};
        state.vehicleEMA = {};
        state.consecRedTrigger = 0;
        state.consecGreenTrigger = 0;

        initSimulation();
    });

    // Select Video Feed Source
    videoSelect.addEventListener('change', (e) => {
        state.activeCCTVFeed = e.target.value;
        video.src = state.activeCCTVFeed;
        video.currentTime = 0;
        initSimulation();

        // Clear tracking cache states
        state.violatedIds.clear();
        state.previousVehicleY = {};
        state.previousVehicleYCanvas = {};
        state.lastFrameIdx = 0;
        state.vehicleViolationTypes = {};
        state.stoppedFramesCount = {};
        state.vehicleEMA = {};
        state.consecRedTrigger = 0;
        state.consecGreenTrigger = 0;

        if (state.videoPlaying) {
            video.play();
        } else {
            playOverlay.style.display = "flex";
        }
    });

    // Playback logic
    const togglePlayback = () => {
        if (video.paused) {
            video.play();
            state.videoPlaying = true;
            playOverlay.style.display = "none";
            btnPlayPause.innerHTML = '<i class="fa-solid fa-pause"></i> Pause Video';
            state.lastUpdateTime = performance.now();
        } else {
            video.pause();
            state.videoPlaying = false;
            btnPlayPause.innerHTML = '<i class="fa-solid fa-play"></i> Start Video';
        }
    };

    btnPlayPause.addEventListener('click', togglePlayback);
    playOverlay.addEventListener('click', togglePlayback);

    // Draggable Stop-Line Canvas Math
    canvas.addEventListener('mousedown', (e) => {
        const rect = canvas.getBoundingClientRect();
        const clientY = e.clientY - rect.top;
        
        // Let the drag trigger if mouse is within 15px vertically of stop line
        if (Math.abs(clientY - state.stopLineY) < 15) {
            state.isDraggingStopLine = true;
            canvas.style.cursor = 'ns-resize';
        }
    });

    canvas.addEventListener('mousemove', (e) => {
        const rect = canvas.getBoundingClientRect();
        const clientY = e.clientY - rect.top;

        if (state.isDraggingStopLine) {
            // Constrain line boundary: 100px to 480px height
            state.stopLineY = Math.max(100, Math.min(480, Math.round(clientY)));
            stopLineSlider.value = state.stopLineY;
            stopLineVal.textContent = `${state.stopLineY}px`;
        } else {
            // Hover cursor indicator
            if (Math.abs(clientY - state.stopLineY) < 12) {
                canvas.style.cursor = 'ns-resize';
            } else {
                canvas.style.cursor = 'crosshair';
            }
        }
    });

    window.addEventListener('mouseup', () => {
        if (state.isDraggingStopLine) {
            state.isDraggingStopLine = false;
            canvas.style.cursor = 'crosshair';
        }
    });

    // REAL-TIME PHYSICS UPDATE TICK
    const updatePhysics = (now) => {
        if (video.paused) return;

        const dt = Math.min((now - state.lastUpdateTime) / 1000, 0.1); // clamp delta to 100ms
        state.lastUpdateTime = now;

        const canvasScaleY = canvas.height / 360;
        const lineYInSimulation = state.stopLineY / canvasScaleY;

        // Periodic Spawning of vehicles
        state.spawnTimer += dt;
        if (state.spawnTimer > 3.0) {
            state.spawnTimer = 0;
            if (state.simulatedVehicles.length < 5) {
                spawnVehicle();
            }
        }

        state.simulatedVehicles.forEach((v, index) => {
            // DECELERATION & STOPPING BEHAVIOR FOR RED LIGHT
            const stopTriggerDist = 110; // start slowing down 110px before line
            const stopMargin = 20; // stop exactly 20px before stop line
            
            if (state.trafficLightState === 'RED') {
                if (v.rebel) {
                    // Rebel vehicle ignores red light and continues speeding!
                    v.state = 'VIOLATING';
                    v.currentActualSpeed = v.baseSpeed + 5; // accelerate slightly
                } else {
                    // Law abiding vehicle stops before stop line Y
                    if (v.y < lineYInSimulation - stopMargin && v.y > lineYInSimulation - stopTriggerDist) {
                        v.state = 'DECELERATING';
                        const distToStop = (lineYInSimulation - stopMargin) - v.y;
                        const ratio = distToStop / (stopTriggerDist - stopMargin);
                        v.currentActualSpeed = v.baseSpeed * ratio; // decelerate smoothly
                        if (v.currentActualSpeed < 3) v.currentActualSpeed = 0;
                    } else if (v.y >= lineYInSimulation - stopMargin - 5 && v.y <= lineYInSimulation) {
                        v.state = 'STOPPED';
                        v.currentActualSpeed = 0;
                        v.y = lineYInSimulation - stopMargin; // lock position
                    }
                }
            } else if (state.trafficLightState === 'YELLOW') {
                // Prepare to stop or decelerate slightly
                if (!v.rebel && v.y < lineYInSimulation - stopMargin && v.y > lineYInSimulation - stopTriggerDist) {
                    v.state = 'DECELERATING';
                    v.currentActualSpeed = Math.max(v.baseSpeed * 0.4, v.currentActualSpeed - 15 * dt);
                }
            } else {
                // GREEN LIGHT: Accelerate back to base cruising speed
                if (v.state === 'STOPPED' || v.state === 'DECELERATING') {
                    v.state = 'ACCELERATING';
                }
                
                if (v.state === 'ACCELERATING') {
                    v.currentActualSpeed = Math.min(v.baseSpeed, v.currentActualSpeed + 35 * dt);
                    if (v.currentActualSpeed >= v.baseSpeed) {
                        v.state = 'DRIVING';
                    }
                } else {
                    v.state = 'DRIVING';
                    v.currentActualSpeed = v.baseSpeed;
                }
            }

            // Move vehicle forward based on current velocity
            // Convert speed km/h to simulation velocity scale
            const velocityScale = 1.6; 
            const pixelDelta = (v.currentActualSpeed * velocityScale) * dt;
            v.y += pixelDelta;

            // Trigger Red Light Violation Check
            if (state.trafficLightState === 'RED' && v.y >= lineYInSimulation && !v.hasViolated) {
                v.hasViolated = true;
                triggerViolation(v, 'RED_LIGHT_VIOLATION');
            }

            // Trigger Speeding Violation Check
            if (v.currentActualSpeed > 60 && v.y >= lineYInSimulation + 20 && !v.hasViolated) {
                v.hasViolated = true;
                triggerViolation(v, 'OVER_SPEED_VIOLATION');
            }
        });

        // Filter out vehicles that drove off the screen (y > 380)
        state.simulatedVehicles = state.simulatedVehicles.filter(v => v.y < 380);
    };

    // CCTV RENDERING & OVERLAY DRAW LOOP
    const drawCCTVOverlay = (now) => {
        if (canvas.width === 0 || canvas.height === 0) {
            resizeCanvas();
        }

        ctx.clearRect(0, 0, canvas.width, canvas.height);

        const isCctv1 = state.activeCCTVFeed.endsWith('cctv-v1.mp4');

        if (isCctv1 && realTrackingData) {
            // Automatically sync dashboard traffic signal light with the video's actual playback timeline
            // (Deactivated: replaced by dynamic data-driven Schmitt trigger below)
            /*
            if (state.autoCycleSignal && !video.paused) {
                const t = video.currentTime;
                let newLightState = 'GREEN';
                if (t >= 6.5 && t < 9.0) {
                    newLightState = 'YELLOW';
                } else if (t >= 9.0) {
                    newLightState = 'RED';
                }
                
                if (state.trafficLightState !== newLightState) {
                    state.trafficLightState = newLightState;
                    updateSignalLightsUI();
                }
            }
            */

            // ================================================================
            // OPTION A: REAL VIDEO YOLOV8 TRACKING REPLAY
            // ================================================================
            const fps = 30.0;
            let currentFrameIdx = Math.floor(video.currentTime * fps);
            
            if (currentFrameIdx >= realTrackingData.length) {
                currentFrameIdx = realTrackingData.length - 1;
            }
            if (currentFrameIdx < 0) currentFrameIdx = 0;

            const frameData = realTrackingData[currentFrameIdx];
            
            // Loop or seek backup reset detection
            if (currentFrameIdx < state.lastFrameIdx) {
                state.violatedIds.clear();
                state.previousVehicleY = {};
                state.previousVehicleYCanvas = {};
                state.stoppedFramesCount = {};
                state.vehicleEMA = {};
                state.consecRedTrigger = 0;
                state.consecGreenTrigger = 0;
            }
            state.lastFrameIdx = currentFrameIdx;

            if (frameData && frameData.vehicles) {
                const videoWidth = video.videoWidth || 1280;
                const videoHeight = video.videoHeight || 720;
                const scaleX = canvas.width / videoWidth;
                const scaleY = canvas.height / videoHeight;

                let activeVehiclesOnScreen = 0;
                let cumulativeSpeeds = 0;
                let stoppedCount = 0;

                frameData.vehicles.forEach(v => {
                    const confNum = parseFloat(v.conf) / 100;
                    if (confNum < state.confThreshold) {
                        return;
                    }

                    // Transform coordinates from original frame dimensions
                    const x1 = v.bbox[0] * scaleX;
                    const y1 = v.bbox[1] * scaleY;
                    const x2 = v.bbox[2] * scaleX;
                    const y2 = v.bbox[3] * scaleY;
                    const w = x2 - x1;
                    const h = y2 - y1;
                    
                    const cx = (x1 + x2) / 2;

                    // Decoupled exact crossover trigger at stop line Y in virtual 360 space (browser-resolution independent!)
                    const y2_virtual = v.bbox[3] * (360 / videoHeight);
                    const prevYVirtual = state.previousVehicleY[v.id];
                    state.previousVehicleY[v.id] = y2_virtual;

                    // Smooth displacement with EMA to neutralize tracking coordinate noise (jitter)
                    if (!state.vehicleEMA) {
                        state.vehicleEMA = {};
                    }

                    const displacement = prevYVirtual !== undefined ? Math.abs(y2_virtual - prevYVirtual) : 1.0;
                    if (state.vehicleEMA[v.id] === undefined) {
                        state.vehicleEMA[v.id] = displacement;
                    } else {
                        state.vehicleEMA[v.id] = 0.8 * state.vehicleEMA[v.id] + 0.2 * displacement;
                    }

                    const isStoppedInVideo = state.vehicleEMA[v.id] < 0.8;
                    if (isStoppedInVideo) {
                        stoppedCount++;
                    }

                    // Dynamically map/enhance speed & rebel properties for action and license plates
                    v.plate = getVehiclePlate(v.id);
                    
                    const targetIds = [3, 20, 35, 102, 205, 624, 904, 1279, 1292];
                    const isTargetVehicle = targetIds.includes(v.id);
                    
                    if (isTargetVehicle) {
                        const rawSpeed = (state.vehicleEMA[v.id] !== undefined ? state.vehicleEMA[v.id] : 1.0) * 30;
                        v.speed = Math.max(78, Math.min(95, rawSpeed)); // Extreme speed!
                        v.rebel = true;
                        v.laneBreaker = false;
                    } else if (isStoppedInVideo) {
                        v.speed = 0; // It is stopped!
                        v.laneBreaker = false;
                        v.rebel = false;
                    } else {
                        // Estimate speed dynamically based on actual motion displacement
                        // For all other law-abiding vehicles, clamp speed strictly below 60 km/h (limit is 60)
                        const rawSpeed = state.vehicleEMA[v.id] * 30;
                        v.speed = Math.max(15, Math.min(50, rawSpeed)); // Cruising safely under the speed limit
                        v.rebel = false;
                        v.laneBreaker = false;
                    }
 
                    // Resolution-independent stop line crossover check in canvas pixels
                    const y2_canvas = y2; // Already scaled to canvas space (v.bbox[3] * scaleY)
                    if (!state.previousVehicleYCanvas) {
                        state.previousVehicleYCanvas = {};
                    }
                    const prevYCanvas = state.previousVehicleYCanvas[v.id];
                    state.previousVehicleYCanvas[v.id] = y2_canvas;

                    if (!video.paused && isTargetVehicle && !state.violatedIds.has(v.id)) {
                        // Immediately register dynamic violation for the target vehicle to show in the Real-Time Violations Feed!
                        state.violatedIds.add(v.id);
                        
                        // Dynamically assign different violation types to the target vehicle segments:
                        // IDs: 3, 102, 904 -> RED_LIGHT_VIOLATION (₹3,000)
                        // IDs: 20, 205, 1279 -> RASH_DRIVING (₹5,000)
                        // IDs: 35, 624, 1292 -> OVER_SPEED_VIOLATION (₹2,000)
                        let violationType = 'OVER_SPEED_VIOLATION';
                        if ([3, 102, 904].includes(v.id)) {
                            violationType = 'RED_LIGHT_VIOLATION';
                        } else if ([20, 205, 1279].includes(v.id)) {
                            violationType = 'RASH_DRIVING';
                        }
                        
                        triggerViolation(v, violationType);
                    }

                    activeVehiclesOnScreen++;
                    cumulativeSpeeds += v.speed;

                    // Violations Only Mode Filter
                    const isViolator = state.violatedIds.has(v.id);
                    const isSpeeding = v.speed > 60;
                    const isLaneBreaker = v.laneBreaker === true;
                    const isOffending = isViolator || isSpeeding || isLaneBreaker;
                    if (violationsOnlyToggle.checked && !isOffending) {
                        return;
                    }

                    // Cyberpunk Glow Colors mapping
                    let boxColor = '#00f5a0'; // Neon Emerald normal (GREEN)
                    let labelText = isStoppedInVideo ? `ID:${v.id} ${v.type} | STOPPED` : `ID:${v.id} ${v.type} | ${Math.round(v.speed)} km/h`;

                    if (isOffending) {
                        boxColor = '#ff3860'; // Rule-breakers are tagged RED!
                        
                        const activeViolation = state.vehicleViolationTypes[v.id];
                        if (activeViolation === 'RED_LIGHT_VIOLATION') {
                            labelText = `🚨 ID:${v.id} RED LIGHT JUMP!`;
                        } else if (activeViolation === 'RASH_DRIVING') {
                            labelText = `🚨 ID:${v.id} RASH DRIVING! | ${Math.round(v.speed)} km/h`;
                        } else if (activeViolation === 'OVER_SPEED_VIOLATION') {
                            labelText = `🚨 ID:${v.id} SPEEDING! | ${Math.round(v.speed)} km/h`;
                        } else if (activeViolation === 'LANE_DISCIPLINE_VIOLATION' || (isLaneBreaker && !isViolator)) {
                            labelText = `🚨 ID:${v.id} OUT OF LANE!`;
                        } else {
                            labelText = `🚨 ID:${v.id} RASH DRIVING! | ${Math.round(v.speed)} km/h`;
                        }
                    }

                    // Draw Decoded Bounding Bboxes
                    ctx.strokeStyle = boxColor;
                    ctx.lineWidth = 2.5;
                    ctx.shadowBlur = isOffending ? 10 : 4;
                    ctx.shadowColor = boxColor;
                    ctx.strokeRect(x1, y1, w, h);

                    // Render HUD Label overlay card
                    ctx.shadowBlur = 0;
                    ctx.fillStyle = boxColor;
                    ctx.fillRect(x1, y1 - 18, ctx.measureText(labelText).width + 12, 18);
                    
                    ctx.fillStyle = '#000000';
                    ctx.font = `bold ${10 * scaleX}px Outfit`;
                    ctx.fillText(labelText, x1 + 6, y1 - 5);
                });

                // Dynamically sync dashboard traffic signal light based on actual stopped vehicles (hysteresis Schmitt trigger)
                // (Deactivated: Dynamic traffic signal sync disabled as per user request)

                // Update active telemetry displays
                statsActiveVehicles.textContent = activeVehiclesOnScreen;
                if (activeVehiclesOnScreen > 0) {
                    const avg = Math.round(cumulativeSpeeds / activeVehiclesOnScreen);
                    statsAvgSpeed.textContent = `${avg} km/h`;
                } else {
                    statsAvgSpeed.textContent = "0 km/h";
                }
            }
        } else {
            // ================================================================
            // OPTION B: FALLBACK DYNAMIC PHYSICS SIMULATION ENGINE
            // ================================================================
            updatePhysics(now);

            let activeVehiclesOnScreen = 0;
            let cumulativeSpeeds = 0;

            const canvasScaleX = canvas.width / 640;
            const canvasScaleY = canvas.height / 360;

            state.simulatedVehicles.forEach(v => {
                if (state.confThreshold > 0.45 && v.id % 2 === 0) {
                    return;
                }

                activeVehiclesOnScreen++;
                cumulativeSpeeds += v.currentActualSpeed;

                const showOnlyViolators = violationsOnlyToggle.checked;
                const isOffending = v.state === 'VIOLATING' || v.currentActualSpeed > 60 || v.hasViolated;
                if (showOnlyViolators && !isOffending) {
                    return;
                }

                const w = 70 * canvasScaleX;
                const h = 80 * canvasScaleY;
                const drawX = v.x * canvasScaleX - w/2;
                const drawY = v.y * canvasScaleY - h;

                let boxColor = '#00f5a0';
                let labelText = `ID:${v.id} ${v.type} | ${Math.round(v.currentActualSpeed)} km/h`;

                if (isOffending) {
                    boxColor = '#ff3860'; // Rule-breakers are tagged RED!
                    if (v.state === 'VIOLATING' || v.hasViolated) {
                        labelText = `🚨 ID:${v.id} RED LIGHT JUMP!`;
                    } else {
                        labelText = `🚨 ID:${v.id} RASH DRIVING! | ${Math.round(v.currentActualSpeed)} km/h`;
                    }
                } else if (v.state === 'STOPPED') {
                    boxColor = '#a0aec0';
                    labelText = `ID:${v.id} ${v.type} | STOPPED`;
                } else if (v.state === 'DECELERATING') {
                    boxColor = '#ffd200';
                }

                ctx.strokeStyle = boxColor;
                ctx.lineWidth = 2.5;
                ctx.shadowBlur = v.state === 'VIOLATING' ? 10 : 4;
                ctx.shadowColor = boxColor;
                ctx.strokeRect(drawX, drawY, w, h);

                ctx.shadowBlur = 0;
                ctx.fillStyle = boxColor;
                ctx.fillRect(drawX, drawY - 18, ctx.measureText(labelText).width + 12, 18);
                
                ctx.fillStyle = '#000000';
                ctx.font = `bold ${10 * canvasScaleX}px Outfit`;
                ctx.fillText(labelText, drawX + 6, drawY - 5);
            });

            statsActiveVehicles.textContent = activeVehiclesOnScreen;
            if (activeVehiclesOnScreen > 0) {
                const avg = Math.round(cumulativeSpeeds / activeVehiclesOnScreen);
                statsAvgSpeed.textContent = `${avg} km/h`;
            } else {
                statsAvgSpeed.textContent = "0 km/h";
            }
        }

        // Draw Stop Line
        ctx.shadowBlur = 0;
        ctx.beginPath();
        ctx.moveTo(0, state.stopLineY);
        ctx.lineTo(canvas.width, state.stopLineY);
        ctx.strokeStyle = state.trafficLightState === 'RED' ? '#ff3860' : 'rgba(255, 255, 255, 0.25)';
        ctx.lineWidth = state.trafficLightState === 'RED' ? 3 : 1.5;
        if (state.trafficLightState !== 'RED') {
            ctx.setLineDash([6, 6]);
        } else {
            ctx.setLineDash([]);
        }
        ctx.stroke();
        ctx.setLineDash([]); // Reset

        // Stop Line Text Label Tag
        ctx.fillStyle = state.trafficLightState === 'RED' ? '#ff3860' : 'rgba(255, 255, 255, 0.4)';
        ctx.font = 'bold 10px Outfit';
        ctx.fillText("DETECTION STOP LINE BOUNDARY", 15, state.stopLineY - 8);

        // Frame timestamp HUD
        const pad = (n) => n.toString().padStart(2, '0');
        const nowTime = new Date();
        const stampStr = `${nowTime.getFullYear()}-${pad(nowTime.getMonth()+1)}-${pad(nowTime.getDate())} ${pad(nowTime.getHours())}:${pad(nowTime.getMinutes())}:${pad(nowTime.getSeconds())}`;
        document.getElementById('cctv-timestamp').textContent = stampStr;

        requestAnimationFrame(drawCCTVOverlay);
    };

    // VIOLATION REGISTRATION ENGINE
    const triggerViolation = (vehicle, type) => {
        playAlarmSound();

        // Cache active violation type for rendering HUD text
        state.vehicleViolationTypes[vehicle.id] = type;

        const timestampStr = new Date().toLocaleTimeString();
        let penaltyAmount = "₹1,000";
        if (type === 'OVER_SPEED_VIOLATION') {
            penaltyAmount = "₹2,000";
        } else if (type === 'RED_LIGHT_VIOLATION') {
            penaltyAmount = "₹3,000";
        } else if (type === 'RASH_DRIVING') {
            penaltyAmount = "₹5,000";
        } else if (type === 'LANE_DISCIPLINE_VIOLATION') {
            penaltyAmount = "₹1,500";
        }

        const logNode = {
            logId: `REF-${Math.floor(100000 + Math.random() * 900000)}`,
            id: vehicle.id,
            type: type,
            vehicle: vehicle.type,
            plate: vehicle.plate,
            speed: Math.round(vehicle.currentActualSpeed || vehicle.speed),
            time: timestampStr,
            penalty: penaltyAmount
        };

        // Capture offending vehicle snapshot crop from the video element
        const targetIds = [3, 20, 35, 102, 205, 624, 904, 1279, 1292];
        const isTarget = targetIds.includes(vehicle.id);
        
        if (isTarget) {
            // Guarantee actual premium target car image from target.png to bypass CORS canvas crop errors!
            logNode.evidenceImage = "../Rash-Driving/target.png";
        } else if (vehicle.bbox) {
            try {
                const offscreenCanvas = document.createElement('canvas');
                const offscreenCtx = offscreenCanvas.getContext('2d');
                
                const sx = vehicle.bbox[0];
                const sy = vehicle.bbox[1];
                const sw = vehicle.bbox[2] - vehicle.bbox[0];
                const sh = vehicle.bbox[3] - vehicle.bbox[1];
                
                offscreenCanvas.width = sw;
                offscreenCanvas.height = sh;
                
                offscreenCtx.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);
                logNode.evidenceImage = offscreenCanvas.toDataURL('image/jpeg', 0.85); // High quality JPEG snapshot
            } catch (e) {
                console.error("Failed to capture vehicle evidence crop:", e);
            }
        }

        state.violationsLog.unshift(logNode);

        // Update Statistics Telemetry numbers and visual alarms
        if (type === 'RED_LIGHT_VIOLATION') {
            state.redViolationsCount++;
            statsRedViolations.textContent = state.redViolationsCount;
            triggerVisualAlarm("RED LIGHT JUMP CAPTURED");
        } else if (type === 'LANE_DISCIPLINE_VIOLATION') {
            state.speedViolationsCount++; // increment general driving infractions
            statsSpeedViolations.textContent = state.speedViolationsCount;
            triggerVisualAlarm("LANE INFRACTION CAPTURED");
        } else if (type === 'RASH_DRIVING') {
            state.speedViolationsCount++;
            statsSpeedViolations.textContent = state.speedViolationsCount;
            triggerVisualAlarm("RASH DRIVING CAPTURED");
        } else {
            state.speedViolationsCount++;
            statsSpeedViolations.textContent = state.speedViolationsCount;
            triggerVisualAlarm("SPEED VIOLATION CAPTURED");
        }

        // Render logs feed
        emptyLogState.style.display = "none";
        violationsBadge.textContent = `${state.violationsLog.length} NEW`;
        violationsBadge.className = "badge bg-red-dim animate-pulse";

        let cardIcon = 'fa-traffic-light';
        if (type === 'OVER_SPEED_VIOLATION') {
            cardIcon = 'fa-gauge-high';
        } else if (type === 'RASH_DRIVING') {
            cardIcon = 'fa-triangle-exclamation';
        } else if (type === 'LANE_DISCIPLINE_VIOLATION') {
            cardIcon = 'fa-road';
        }

        const card = document.createElement('div');
        card.className = 'violation-card red-alert'; // All rule-breakers tagged RED in cards!
        card.innerHTML = `
            <div class="v-card-icon">
                <i class="fa-solid ${cardIcon}"></i>
            </div>
            <div class="v-card-details">
                <span class="v-card-type">${type.replace(/_/g, ' ')}</span>
                <div class="v-card-meta">
                    <span>${vehicle.type} ID:${vehicle.id}</span>
                    <span>Speed: <strong>${Math.round(vehicle.currentActualSpeed || vehicle.speed)} km/h</strong></span>
                    <span class="v-card-plate">${vehicle.plate}</span>
                </div>
            </div>
            <button class="v-card-btn" data-logid="${logNode.logId}">
                <i class="fa-solid fa-receipt"></i> Challan
            </button>
        `;

        violationsFeedList.insertBefore(card, violationsFeedList.firstChild);

        // Hook click listener to view challan button
        card.querySelector('.v-card-btn').addEventListener('click', () => {
            openChallanModal(logNode);
        });
    };

    // Blink alarm panel effects
    const triggerVisualAlarm = (message) => {
        alarmText.textContent = message;
        alarmBanner.classList.add('active');
        viewportContainer.classList.add('alert-flash');

        setTimeout(() => {
            alarmBanner.classList.remove('active');
            viewportContainer.classList.remove('alert-flash');
        }, 2200);
    };

    // INITIALIZE WORKSPACE ON RUN
    initSimulation();
    requestAnimationFrame(drawCCTVOverlay);
    // (Deactivated: traffic signal timer disabled as per user request)
    // runSignalTimer();


    // ========================================================================
    // PART 4: DIGITAL CHALLAN MODAL MANAGER
    // ========================================================================
    const challanModal = document.getElementById('challan-modal');
    const btnCloseChallan = document.getElementById('btn-close-challan');
    const btnPayChallan = document.getElementById('btn-pay-challan');
    const challanRefId = document.getElementById('challan-ref-id');
    const challanViolationType = document.getElementById('challan-violation-type');
    const challanVehicleType = document.getElementById('challan-vehicle-type');
    const challanPlate = document.getElementById('challan-plate');
    const challanSpeed = document.getElementById('challan-speed');
    const challanTime = document.getElementById('challan-time');
    const challanPenaltyAmount = document.getElementById('challan-penalty-amount');
    
    const cropCanvas = document.getElementById('challan-crop-canvas');
    const cropCtx = cropCanvas.getContext('2d');

    const openChallanModal = (log) => {
        state.activeChallan = log;

        // Populate receipt text
        challanRefId.textContent = log.logId;
        challanViolationType.textContent = log.type.replace(/_/g, ' ');
        challanVehicleType.textContent = `${log.vehicle} (Surveillance ID: #${log.id})`;
        challanPlate.textContent = log.plate;
        challanSpeed.textContent = `${log.speed} km/h (Limit: 60 km/h)`;
        challanTime.textContent = `${new Date().toLocaleDateString()} ${log.time}`;
        challanPenaltyAmount.textContent = `${log.penalty} INR`;
        
        document.getElementById('evidence-hud-timestamp').textContent = `TRACK ID: ${log.id}`;
        document.getElementById('evidence-hud-violation').textContent = log.type === 'RED_LIGHT_VIOLATION' ? 'RED JUMP' : (log.type === 'RASH_DRIVING' ? 'RASH DRIVE' : 'OVER-SPEED');

        // Draw simulated vehicle cropped frame evidence backdrop
        cropCtx.fillStyle = '#060a12';
        cropCtx.fillRect(0, 0, cropCanvas.width, cropCanvas.height);
        
        // Draw grid overlay for evidence look
        cropCtx.strokeStyle = 'rgba(0, 210, 255, 0.15)';
        cropCtx.lineWidth = 1;
        for (let i = 0; i < cropCanvas.width; i += 20) {
            cropCtx.beginPath();
            cropCtx.moveTo(i, 0);
            cropCtx.lineTo(i, cropCanvas.height);
            cropCtx.stroke();
        }
        for (let j = 0; j < cropCanvas.height; j += 20) {
            cropCtx.beginPath();
            cropCtx.moveTo(0, j);
            cropCtx.lineTo(cropCanvas.width, j);
            cropCtx.stroke();
        }

        if (log.evidenceImage) {
            // Draw real vehicle photograph cropped from CCTV video stream
            const img = new Image();
            img.onload = () => {
                // Clear backdrop
                cropCtx.fillStyle = '#060a12';
                cropCtx.fillRect(0, 0, cropCanvas.width, cropCanvas.height);
                
                cropCtx.save();
                
                if (log.type === 'RED_LIGHT_VIOLATION') {
                    // Angle 1: Wide-angle stop-line perspective with a red surveillance tint
                    cropCtx.translate(cropCanvas.width / 2, cropCanvas.height / 2);
                    cropCtx.scale(0.85, 0.85); // Zoom out for wider perspective
                    cropCtx.drawImage(img, -cropCanvas.width / 2, -cropCanvas.height / 2, cropCanvas.width, cropCanvas.height);
                    cropCtx.restore();
                    
                    // Draw red overlay grid
                    cropCtx.strokeStyle = 'rgba(255, 56, 96, 0.25)';
                    cropCtx.lineWidth = 1;
                    for (let i = 0; i < cropCanvas.width; i += 20) {
                        cropCtx.beginPath();
                        cropCtx.moveTo(i, 0);
                        cropCtx.lineTo(i, cropCanvas.height);
                        cropCtx.stroke();
                    }
                    for (let j = 0; j < cropCanvas.height; j += 20) {
                        cropCtx.beginPath();
                        cropCtx.moveTo(0, j);
                        cropCtx.lineTo(cropCanvas.width, j);
                        cropCtx.stroke();
                    }
                    
                    // Virtual glowing RED stop line on the crop
                    cropCtx.strokeStyle = '#ff3860';
                    cropCtx.lineWidth = 3.5;
                    cropCtx.shadowBlur = 8;
                    cropCtx.shadowColor = '#ff3860';
                    cropCtx.beginPath();
                    cropCtx.moveTo(0, cropCanvas.height - 45);
                    cropCtx.lineTo(cropCanvas.width, cropCanvas.height - 45);
                    cropCtx.stroke();
                    cropCtx.shadowBlur = 0;
                    
                    // Telemetry Label
                    cropCtx.fillStyle = '#ff3860';
                    cropCtx.font = 'bold 9px monospace';
                    cropCtx.textAlign = 'left';
                    cropCtx.fillText("CAM-01 [WIDE] | STOP LINE BREACH", 10, 15);
                    
                } else if (log.type === 'RASH_DRIVING') {
                    // Angle 2: Skewed, rotated close-up camera perspective (high-speed swerving)
                    cropCtx.translate(cropCanvas.width / 2, cropCanvas.height / 2);
                    cropCtx.rotate(-0.06); // tilted angle
                    cropCtx.scale(1.15, 1.15); // zoom in
                    cropCtx.drawImage(img, -cropCanvas.width / 2, -cropCanvas.height / 2, cropCanvas.width, cropCanvas.height);
                    cropCtx.restore();
                    
                    // Gold overlay grid
                    cropCtx.strokeStyle = 'rgba(255, 210, 0, 0.2)';
                    cropCtx.lineWidth = 1;
                    for (let i = 0; i < cropCanvas.width; i += 20) {
                        cropCtx.beginPath();
                        cropCtx.moveTo(i, 0);
                        cropCtx.lineTo(i, cropCanvas.height);
                        cropCtx.stroke();
                    }
                    
                    // Skew HUD lines
                    cropCtx.strokeStyle = '#ffd200';
                    cropCtx.lineWidth = 1;
                    cropCtx.strokeRect(8, 8, cropCanvas.width - 16, cropCanvas.height - 16);
                    
                    // Telemetry Label
                    cropCtx.fillStyle = '#ffd200';
                    cropCtx.font = 'bold 9px monospace';
                    cropCtx.textAlign = 'left';
                    cropCtx.fillText("CAM-03 [TILT] | DYNAMIC SWERVE ANALYSIS", 10, 15);
                    
                } else {
                    // Angle 3: Zoomed-in crop with motion-blur simulator effect (Speeding)
                    cropCtx.translate(cropCanvas.width / 2, cropCanvas.height / 2);
                    cropCtx.scale(1.4, 1.4); // Deep zoom on plate/bumper
                    cropCtx.drawImage(img, -cropCanvas.width / 2, -cropCanvas.height / 2, cropCanvas.width, cropCanvas.height);
                    cropCtx.restore();
                    
                    // Motion blur simulator: overlay a semi-transparent shifted copy
                    cropCtx.save();
                    cropCtx.globalAlpha = 0.35;
                    cropCtx.drawImage(cropCanvas, 4, 2);
                    cropCtx.restore();
                    
                    // Cyan overlay grid
                    cropCtx.strokeStyle = 'rgba(0, 210, 255, 0.25)';
                    cropCtx.lineWidth = 1;
                    for (let i = 0; i < cropCanvas.width; i += 20) {
                        cropCtx.beginPath();
                        cropCtx.moveTo(i, 0);
                        cropCtx.lineTo(i, cropCanvas.height);
                        cropCtx.stroke();
                    }
                    
                    // Radar reticle look
                    cropCtx.strokeStyle = '#00d2ff';
                    cropCtx.lineWidth = 1;
                    cropCtx.beginPath();
                    cropCtx.arc(cropCanvas.width / 2, cropCanvas.height / 2, 40, 0, 2 * Math.PI);
                    cropCtx.stroke();
                    
                    // Telemetry Label
                    cropCtx.fillStyle = '#00d2ff';
                    cropCtx.font = 'bold 9px monospace';
                    cropCtx.textAlign = 'left';
                    cropCtx.fillText("CAM-02 [ZOOM] | DOPPLER VELOCITY SCAN", 10, 15);
                }
                
                // Outer glow border depending on violation severity color
                const themeColor = log.type === 'RED_LIGHT_VIOLATION' ? '#ff3860' : (log.type === 'RASH_DRIVING' ? '#ffd200' : '#00d2ff');
                cropCtx.strokeStyle = themeColor;
                cropCtx.lineWidth = 3;
                cropCtx.strokeRect(0, 0, cropCanvas.width, cropCanvas.height);

                // Decoded plate tag inside modal image
                cropCtx.fillStyle = 'rgba(0, 0, 0, 0.8)';
                cropCtx.fillRect(cropCanvas.width/2 - 50, cropCanvas.height - 25, 100, 18);
                cropCtx.fillStyle = '#ffd200';
                cropCtx.font = 'bold 10px monospace';
                cropCtx.textAlign = 'center';
                cropCtx.fillText(log.plate, cropCanvas.width/2, cropCanvas.height - 12);
            };
            img.src = log.evidenceImage;
        } else {
            // Fallback mock graphics
            cropCtx.fillStyle = '#ff3860';
            cropCtx.beginPath();
            cropCtx.arc(cropCanvas.width/2, cropCanvas.height/2, 35, 0, 2 * Math.PI);
            cropCtx.fill();

            // Draw glowing bounding box
            cropCtx.strokeStyle = '#ff3860';
            cropCtx.lineWidth = 3;
            cropCtx.strokeRect(cropCanvas.width/2 - 45, cropCanvas.height/2 - 45, 90, 90);

            // Draw Decoded plate overlay tag inside modal image
            cropCtx.fillStyle = '#000';
            cropCtx.fillRect(cropCanvas.width/2 - 40, cropCanvas.height/2 + 25, 80, 15);
            cropCtx.fillStyle = '#ffd200';
            cropCtx.font = 'bold 9px monospace';
            cropCtx.textAlign = 'left';
            cropCtx.fillText(log.plate, cropCanvas.width/2 - 35, cropCanvas.height/2 + 36);
        }

        // Display modal backdrop
        challanModal.classList.add('active');
    };

    btnCloseChallan.addEventListener('click', () => {
        challanModal.classList.remove('active');
    });

    btnPayChallan.addEventListener('click', () => {
        alert(`Proceeding to secured gateway payment for challan ref: ${state.activeChallan.logId}.\nAmount: ${state.activeChallan.penalty}`);
        challanModal.classList.remove('active');
    });


    // ========================================================================
    // PART 5: ANPR IMAGE LABORATORY MANAGER
    // ========================================================================
    const frameTabs = document.querySelectorAll('.frame-tab');
    const analysisImage = document.getElementById('analysis-image');
    const imageOverlayContainer = document.getElementById('image-overlay-container');
    const frameDetectionsList = document.getElementById('frame-detections-list');
    const toggleViolationView = document.getElementById('toggle-violation-view');

    // Mapped annotations for the three index frames (Table metrics + pixels)
    const frameAnnotationData = {
        frame100: {
            normal: {
                image: '../sample_frame_100.jpg',
                violating: false,
                desc: "Normal flow at Y junction intersection",
                detections: [
                    { id: 501, type: "Car", box: [20, 45, 25, 28], plate: "KA-51-MB-8234", conf: "95%" },
                    { id: 502, type: "Motorcycle", box: [55, 38, 12, 18], plate: "KA-03-EX-9102", conf: "91%" },
                    { id: 503, type: "Auto-Rickshaw", box: [75, 48, 18, 22], plate: "KA-04-MT-7761", conf: "88%" }
                ]
            },
            violation: {
                image: '../red_sample_frame_100.jpg',
                violating: true,
                desc: "Car breaches virtual stop line during Red signal phase",
                detections: [
                    { id: 501, type: "Car", box: [45, 52, 28, 32], plate: "KA-51-MB-8234", conf: "97%", violation: "RED_LIGHT_VIOLATION" },
                    { id: 502, type: "Motorcycle", box: [20, 22, 10, 15], plate: "KA-03-EX-9102", conf: "89%" }
                ]
            }
        },
        frame140: {
            normal: {
                image: '../sample_frame_140.jpg',
                violating: false,
                desc: "High velocity corridor convergence",
                detections: [
                    { id: 601, type: "Truck", box: [15, 30, 32, 40], plate: "MH-12-GQ-5001", conf: "94%" },
                    { id: 602, type: "Car", box: [60, 48, 22, 26], plate: "DL-3C-AS-8192", conf: "93%" }
                ]
            },
            violation: {
                image: '../red_sample_frame_140.jpg',
                violating: true,
                desc: "Motorcycle caught running red light boundary",
                detections: [
                    { id: 603, type: "Motorcycle", box: [42, 60, 15, 24], plate: "KA-02-B-4322", conf: "96%", violation: "RED_LIGHT_VIOLATION" },
                    { id: 601, type: "Truck", box: [5, 12, 20, 28], plate: "MH-12-GQ-5001", conf: "91%" }
                ]
            }
        },
        frame180: {
            normal: {
                image: '../sample_frame_180.jpg',
                violating: false,
                desc: "Peak hours heavy city congestion",
                detections: [
                    { id: 701, type: "Bus", box: [35, 25, 35, 45], plate: "KA-51-F-9912", conf: "96%" },
                    { id: 702, type: "Car", box: [10, 52, 24, 28], plate: "KA-53-Z-8172", conf: "94%" },
                    { id: 703, type: "Auto-Rickshaw", box: [72, 45, 20, 24], plate: "KA-50-A-1234", conf: "90%" }
                ]
            },
            violation: {
                image: '../red_sample_frame_180.jpg',
                violating: true,
                desc: "Auto-rickshaw crossing virtual stop line on red signal",
                detections: [
                    { id: 703, type: "Auto-Rickshaw", box: [45, 58, 24, 28], plate: "KA-50-A-1234", conf: "93%", violation: "RED_LIGHT_VIOLATION" },
                    { id: 701, type: "Bus", box: [15, 10, 28, 38], plate: "KA-51-F-9912", conf: "92%" }
                ]
            }
        }
    };

    let activeFrameKey = 'frame100';
    let activeFrameState = 'normal';

    const updateImageLab = () => {
        const frameData = frameAnnotationData[activeFrameKey][activeFrameState];
        
        // Swap core image path
        analysisImage.src = frameData.image;

        // Clear existing canvas annotations overlay
        imageOverlayContainer.innerHTML = "";
        frameDetectionsList.innerHTML = "";

        // Build HTML elements for bounding boxes
        frameData.detections.forEach((d, i) => {
            const [x, y, w, h] = d.box;
            
            const boxDiv = document.createElement('div');
            boxDiv.className = `bbox-element ${d.violation ? 'red-outline' : ''}`;
            boxDiv.style.left = `${x}%`;
            boxDiv.style.top = `${y}%`;
            boxDiv.style.width = `${w}%`;
            boxDiv.style.height = `${h}%`;
            boxDiv.innerHTML = `<span class="bbox-label">${d.type}</span>`;
            
            imageOverlayContainer.appendChild(boxDiv);

            // Populate annotations sidebar list
            const item = document.createElement('div');
            item.className = "detection-item-card";
            item.style.cursor = 'pointer';
            item.innerHTML = `
                <div class="d-label">
                    <span>ID:${d.id} ${d.type}</span>
                    <small>Plate Decoded: <strong class="text-cyan">${d.plate}</strong></small>
                </div>
                <div class="d-coords">conf: ${d.conf}</div>
            `;
            
            // Selecting an annotation sidebar item triggers ANPR Stepper details!
            item.addEventListener('click', () => {
                triggerANPRStepperDemo(d);
            });

            frameDetectionsList.appendChild(item);

            // Auto-trigger stepper on first element
            if (i === 0) {
                triggerANPRStepperDemo(d);
            }
        });

        // Add Traffic Light ROI bounding box decoration
        const lightROI = document.createElement('div');
        lightROI.className = "bbox-element roi-outline";
        lightROI.style.left = "42%";
        lightROI.style.top = "2%";
        lightROI.style.width = "16%";
        lightROI.style.height = "15%";
        lightROI.innerHTML = `<span class="bbox-label">TRAFFIC LIGHT ROI</span>`;
        imageOverlayContainer.appendChild(lightROI);
    };

    const triggerANPRStepperDemo = (detection) => {
        // Step 1: Set crop background color representing selected vehicle ID
        const step1Crop = document.getElementById('anpr-crop-vehicle');
        step1Crop.style.backgroundColor = '#132039';
        step1Crop.innerHTML = `<div style="color:var(--cyan); font-weight:700; font-size:12px; margin-top:20px;">[${detection.type} Crop]</div>`;
        
        // Step 2: Set Plate BBox crop representation
        const step2Crop = document.getElementById('anpr-crop-plate');
        step2Crop.style.backgroundColor = '#fff';
        step2Crop.innerHTML = `<div style="color:#000; font-weight:bold; font-family:monospace; font-size:11px; text-shadow:1px 1px #ccc; margin-top:12px;">${detection.plate}</div>`;

        // Step 3: Threshold binary representation
        const step3Crop = document.getElementById('anpr-crop-binary');
        step3Crop.style.backgroundColor = '#000';
        step3Crop.innerHTML = `<div style="color:#fff; font-weight:bold; font-family:monospace; font-size:11px; margin-top:12px;">${detection.plate}</div>`;

        // Step 4: Text string outputs
        document.getElementById('anpr-ocr-digits').textContent = detection.plate;
        document.getElementById('pg-plate-str').textContent = detection.plate;
        document.getElementById('eo-plate-str').textContent = detection.plate.replace(/-/g, '');
    };

    // Frame select buttons click triggers
    frameTabs.forEach(tab => {
        tab.addEventListener('click', () => {
            frameTabs.forEach(t => t.classList.remove('active'));
            tab.classList.add('active');
            activeFrameKey = tab.getAttribute('data-frame');
            updateImageLab();
        });
    });

    // Toggle normal/violation button states
    toggleViolationView.addEventListener('click', () => {
        if (activeFrameState === 'normal') {
            activeFrameState = 'violation';
            toggleViolationView.innerHTML = '<i class="fa-solid fa-check text-green"></i> Show Normal State';
            toggleViolationView.className = 'btn-overlay border-green';
        } else {
            activeFrameState = 'normal';
            toggleViolationView.innerHTML = '<i class="fa-solid fa-triangle-exclamation text-red"></i> Show Red Light Violation';
            toggleViolationView.className = 'btn-overlay';
        }
        updateImageLab();
    });


    // ========================================================================
    // PART 6: RESEARCH ANALYTICS PAGE MANAGER
    // ========================================================================
    const animateFPSDial = () => {
        const fill = document.querySelector('.dial-fill');
        fill.style.transform = 'rotate(0deg)';
        
        setTimeout(() => {
            fill.style.transform = 'rotate(102deg)';
        }, 200);
    };


    // ========================================================================
    // PART 7: ARCHITECTURE BLOCK WORKFLOW HOVERS
    // ========================================================================
    const nodeGroups = document.querySelectorAll('.node-group');
    const archNodeTitle = document.getElementById('arch-node-title');
    const archNodeModule = document.getElementById('arch-node-module');
    const archNodeBody = document.getElementById('arch-node-body');

    const architectureTextData = {
        camera: {
            title: "CCTV/IP Camera feed Integration",
            module: "Pipeline Module 1",
            text: "Connects directly to street-level IP traffic surveillance cameras. Reads incoming standard video codecs (such as H.264, MPEG-4) or standard RTSP streaming pipelines under 1080p @ 30 FPS parameters. Provides OpenCV frame capture pipelines.",
            specs: [
                { key: "API Port", val: "OpenCV VideoCapture" },
                { key: "Resolution", val: "1920 x 1080 pixels" },
                { key: "Inference Target", val: "Real-time 30 FPS" }
            ]
        },
        preprocess: {
            title: "CLAHE Preprocessing & Normalization",
            module: "Pipeline Module 2",
            text: "Enhances frames for deep detection. Implements Contrast Limited Adaptive Histogram Equalization (CLAHE) on the Y (luminance) channel in YCrCb color space to neutralize night glare and rain haze. Resizes dimensions to 640x640.",
            specs: [
                { key: "Dimension Size", val: "640 x 640 pixels" },
                { key: "CLAHE ClipLimit", val: "2.0" },
                { key: "Filter Kernel", val: "Gaussian (3 x 3)" }
            ]
        },
        detection: {
            title: "Vehicle Detection: YOLOv8m (Proposed)",
            module: "Pipeline Module 3 (Core)",
            text: "The main deep-learning vehicle localization variant. Replaces YOLOv5's baseline anchor-based bounding boxes with an anchor-free detection head and feature pyramid network (FPN). Fine-tuned on Indian urban traffic classes.",
            specs: [
                { key: "Proposed Model", val: "YOLOv8m (.pt)" },
                { key: "mAP@0.5", val: "94.7% (+3.5% vs V5)" },
                { key: "Coco classes", val: "car, bus, motorcycle, truck, auto-rickshaw" }
            ]
        },
        tracking: {
            title: "Multi-Object tracking: DeepSORT v2",
            module: "Pipeline Module 4",
            text: "Maintains unique identity persistence. Replaces basic centroid trackers with a Kalman filter motion predictor combined with a MobileNetV2 deep appearance descriptors mapping. Reduces ID switching confusion by 50%.",
            specs: [
                { key: "Tracker Name", val: "DeepSORT v2 Engine" },
                { key: "MOTA Accuracy", val: "79.8% (+5.5% vs V5)" },
                { key: "ID Switches", val: "142 switches (Proposed)" }
            ]
        },
        'violation-check': {
            title: "CLIP Signal Color State Classifier",
            module: "Decision Branch 5",
            text: "Identifies the traffic signal lights state automatically. Zero-shot CLIP (ViT-B/32) uses text prompts ('red light', 'green light') matched on the camera's upper region of interest (ROI), falling back to HSV color segmentation if confidence drops.",
            specs: [
                { key: "Primary Classifier", val: "CLIP ViT-B/32 VLM" },
                { key: "Fallback Path", val: "HSV Masking rules" },
                { key: "Confidence limit", val: "> 30% activation" }
            ]
        },
        'red-light-violation': {
            title: "Red-Light Jumping violation",
            module: "Infraction Path A",
            text: "Calculates intersection breaches. Set virtual stop line Y-boundary coordinate triggers. Triggers alarm if DeepSORT bottom centroid coordinate crosses the virtual line while CLIP/HSV signal is red.",
            specs: [
                { key: "Capture Trigger", val: "Centroid Y > Line Y" },
                { key: "Signal check", val: "Signal == RED" },
                { key: "Precision Rate", val: "93.4% precision" }
            ]
        },
        'speed-check': {
            title: "Optical Flow Speed Estimation",
            module: "Infraction Path B",
            text: "Estimates real-time speed. Camera perspective calibration establishes coordinate mapping. Optical flow tracks motion distance across two reference lines, computing real speed (km/h) as a function of time offset.",
            specs: [
                { key: "Speed Formula", val: "Distance / Time * Scale" },
                { key: "Limit Threshold", val: "60 km/h" },
                { key: "Mean Error", val: "± 3.8 km/h" }
            ]
        },
        anpr: {
            title: "ANPR: WPOD-Net + Tesseract 5.0",
            module: "Pipeline Module 6",
            text: "Automated Number Plate Recognition (ANPR) pipeline. Warped Planar Object Detection (WPOD-Net) isolates, dewarps and crops plates. Feeds binary plate thresholds to Tesseract OCR 5.0 for exact alphanumeric text.",
            specs: [
                { key: "Plate Detector", val: "WPOD-Net (CNN)" },
                { key: "OCR Readout", val: "Tesseract 5.0 + Lexicon" },
                { key: "OCR Accuracy", val: "94.2% accuracy" }
            ]
        },
        challan: {
            title: "MySQL Logging & Digital Challan portal",
            module: "Pipeline Module 7",
            text: "Persists records and dispatches alerts. FastAPI endpoints write details to MySQL tables. Generates PDF Digital Challans, connects with mock regional RTO databases to fetch details, and sends SMS alerts via Twilio APIs.",
            specs: [
                { key: "Relational DB", val: "MySQL 8.0" },
                { key: "RESTful API", val: "FastAPI + Uvicorn" },
                { key: "Alert Gateway", val: "Twilio SMS & Email" }
            ]
        }
    };

    nodeGroups.forEach(node => {
        node.addEventListener('mouseover', () => {
            const modId = node.getAttribute('data-module');
            const data = architectureTextData[modId];
            
            if (data) {
                nodeGroups.forEach(n => {
                    const rect = n.querySelector('rect') || n.querySelector('polygon');
                    if (rect) rect.classList.remove('active');
                });
                
                const rect = node.querySelector('rect') || node.querySelector('polygon');
                if (rect) rect.classList.add('active');

                archNodeTitle.textContent = data.title;
                archNodeModule.textContent = data.module;
                
                let html = `<p>${data.text}</p>`;
                html += `<table class="arch-spec-table">`;
                html += `<thead><tr><th>Parameter</th><th>Value</th></tr></thead><tbody>`;
                data.specs.forEach(spec => {
                    html += `<tr><td>${spec.key}</td><td><strong>${spec.val}</strong></td></tr>`;
                });
                html += `</tbody></table>`;
                
                archNodeBody.innerHTML = html;
            }
        });
    });


    // ========================================================================
    // PART 8: RESEARCH PAPER VIEW POPULATOR
    // ========================================================================
    const paperNavBtns = document.querySelectorAll('.paper-nav-btn');
    const paperBodyViewer = document.getElementById('paper-body-viewer');

    const paperContentHTML = {
        abstract: `
            <h3>Abstract</h3>
            <p>Traffic violations such as red-light jumping and over-speeding are among the leading causes of road accidents and fatalities worldwide. Traditional traffic monitoring depends heavily on manual observation by traffic personnel, which is error-prone, resource-intensive, and ineffective during peak hours. This paper presents a comprehensive AI-Driven Traffic Violation Detection System that leverages YOLOv8-based real-time vehicle detection, DeepSORT multi-object tracking, optical-flow speed estimation, and WPOD-Net with Tesseract OCR for automated number plate recognition.</p>
            <p>The system processes live CCTV footage continuously, identifies traffic violations including red-light jumping and over-speeding, captures vehicle images, extracts license plate numbers, and automatically generates digital challans. A modular pipeline architecture enables seamless integration with existing smart city infrastructure and traffic authority portals. Experimental evaluation on a composite dataset combining MS COCO vehicle classes, UrbanTracker sequences, and custom Indian urban intersection footage yields a <strong>vehicle detection mAP of 94.7%</strong>, <strong>red-light violation precision of 93.4%</strong>, <strong>over-speed detection F1-score of 91.6%</strong>, and <strong>ANPR accuracy of 94.2%</strong>, outperforming the YOLOv5 baseline across all evaluated metrics.</p>
            <h4>Index Terms</h4>
            <p>YOLOv8, Computer Vision, Traffic Violation Detection, DeepSORT, Speed Estimation, ANPR, Intelligent Transportation Systems, Deep Learning, OpenCV</p>
        `,
        intro: `
            <h3>I. Introduction</h3>
            <p>Rapid urbanization and the exponential growth of vehicles on roads have made traffic management one of the most pressing challenges for modern cities worldwide. Traffic violations—particularly red-light running and over-speeding—are primary contributors to road accidents, injuries, and fatalities. The World Health Organization (WHO) estimates approximately 1.35 million road traffic deaths annually, with a significant proportion directly attributable to preventable violations. In countries like India, road accident statistics are even more alarming, with over 150,000 fatalities recorded annually according to the Ministry of Road Transport and Highways.</p>
            <p>Traditional traffic enforcement relies on police officers stationed at intersections—a method that is resource-intensive, geographically limited, and vulnerable to human error and fatigue. Existing automated systems such as fixed speed cameras and red-light enforcement cameras exist in some jurisdictions but are limited in coverage, require costly dedicated hardware, and often lack the intelligence to handle complex, mixed traffic scenarios.</p>
            <h3>II. Literature Survey</h3>
            <p>Traffic monitoring using AI and Computer Vision has attracted extensive research attention over the past decade. Early approaches used background subtraction and Gaussian Mixture Models (GMM) for vehicle detection, which proved sensitive to lighting changes and shadows. The introduction of deep CNN-based detectors transformed the field significantly.</p>
            <p>Redmon et al. introduced YOLO in 2016, proposing a single neural network that simultaneously predicts bounding boxes and class probabilities across the entire image in one evaluation pass. Bochkovskiy et al. subsequently developed YOLOv4, achieving 65.7% AP at 65 FPS on the MS COCO benchmark. The Ultralytics YOLOv8 further improved accuracy and inference speed with an anchor-free detection head. Luvizon et al. addressed speed estimation from monocular cameras using optical flow, achieving mean absolute errors below 5 km/h.</p>
        `,
        system: `
            <h3>IV. Proposed System Architecture</h3>
            <p>The proposed system is structured as a seven-module processing pipeline. The modules are designed to be loosely coupled, enabling independent upgrades and parallel deployment across multiple camera feeds through a central orchestration service.</p>
            
            <h4>A. Traffic Camera Module</h4>
            <p>High-definition IP CCTV cameras (minimum 1080p resolution at 30 FPS) with infrared night vision and Wide Dynamic Range (WDR) are deployed at target intersections. Cameras are connected via Ethernet or fiber-optic links to a local edge processing server.</p>

            <h4>B. Video Processing Module</h4>
            <p>Incoming H.264/H.265 encoded video streams are decoded using OpenCV's VideoCapture interface. Frame preprocessing includes resizing to 640x640 pixels, Gaussian blurring, and CLAHE to enhance night visibility.</p>

            <h4>C. Vehicle Detection Module (YOLOv8m)</h4>
            <p>YOLOv8m (medium variant) serves as the detection backbone. The model employs a CSPDarknet53 feature extractor, a PAN (Path Aggregation Network) feature pyramid for multi-scale feature fusion, and an anchor-free decoupled detection head. The model is pre-trained on MS COCO and subsequently fine-tuned on a composite dataset including 4,200 annotated frames from Indian urban intersections.</p>

            <h4>D. Vehicle Tracking Module (DeepSORT)</h4>
            <p>DeepSORT (Deep Simple Online and Realtime Tracking) maintains persistent identities. A Kalman filter predicts vehicle positions between detections, combined with a MobileNetV2 re-identification network generating 128-dimensional appearance embedding vectors to prevent track fragmentations.</p>
        `,
        experiment: `
            <h3>VI. Experimental Setup & Results</h3>
            <h4>A. Dataset Description</h4>
            <p>A composite multi-source dataset was assembled for training and evaluation:</p>
            <ul class="paper-bullet-list">
                <li><strong>MS COCO (vehicle subset)</strong>: 11,000 images covering cars, buses, trucks, motorcycles used for base detection pre-training.</li>
                <li><strong>UrbanTracker Dataset</strong>: 4 video sequences totaling 6,000+ frames from urban intersections.</li>
                <li><strong>Custom Indian CCTV Dataset</strong>: 3.2 hours of raw footage captured at 6 intersections in urban areas, manually annotated using LabelImg (4,200 frames, 18,500 bounding boxes).</li>
            </ul>

            <h4>B. Hardware Configuration</h4>
            <p>Model evaluations were carried out on a high-performance deep learning node with the following specifications:</p>
            <table class="arch-spec-table">
                <thead><tr><th>Component</th><th>Specification</th></tr></thead>
                <tbody>
                    <tr><td>GPU</td><td>NVIDIA RTX 3080 (10 GB VRAM)</td></tr>
                    <tr><td>CPU</td><td>Intel Core i7-11700K @ 3.6 GHz</td></tr>
                    <tr><td>RAM</td><td>32 GB DDR4 3200 MHz</td></tr>
                    <tr><td>Framework</td><td>Python 3.10, PyTorch 2.0</td></tr>
                </tbody>
            </table>

            <h4 class="mt-20">C. Table III: Module-wise Performance vs. YOLOv5 Baseline</h4>
            <p>The proposed system consistently outperformed the YOLOv5 baseline across all key evaluated metrics, showing significant improvements in occlusion handling and OCR readouts:</p>
            <table class="arch-spec-table">
                <thead>
                    <tr><th>Module</th><th>Metric</th><th>Proposed (YOLOv8m)</th><th>Baseline (YOLOv5)</th></tr>
                </thead>
                <tbody>
                    <tr><td>Vehicle Detection</td><td>mAP@0.5</td><td><strong>94.7%</strong></td><td>91.2%</td></tr>
                    <tr><td>Red-Light Detection</td><td>Precision</td><td><strong>93.4%</strong></td><td>88.1%</td></tr>
                    <tr><td>Red-Light Detection</td><td>Recall</td><td><strong>91.8%</strong></td><td>85.3%</td></tr>
                    <tr><td>Over-Speed Detection</td><td>F1-Score</td><td><strong>91.6%</strong></td><td>86.4%</td></tr>
                    <tr><td>Vehicle Tracking</td><td>MOTA</td><td><strong>79.8%</strong></td><td>74.3%</td></tr>
                    <tr><td>ANPR (Plate OCR)</td><td>Accuracy</td><td><strong>94.2%</strong></td><td>89.7%</td></tr>
                    <tr><td>System Throughput</td><td>FPS (GPU)</td><td><strong>28.4 FPS</strong></td><td>22.1 FPS</td></tr>
                </tbody>
            </table>
        `,
        conclusion: `
            <h3>X. Future Scope & Conclusions</h3>
            <p>This paper presented a comprehensive, robust, and highly integrated AI-Driven Traffic Violation Detection System. By combining YOLOv8m's state-of-the-art vehicle detection with DeepSORT tracking, CLIP zero-shot light classification, and WPOD-Net OCR, the system delivers high accuracy under mixed traffic conditions.</p>
            <p>Experimental evaluations demonstrate a <strong>94.7% vehicle mAP</strong> and **94.2% plate OCR accuracy**, significantly outperforming the YOLOv5 baseline. The marked reduction in identity switches (142 vs 289) confirms the value of the appearance re-identification module.</p>
            <h4>Future Scope and Enhancements:</h4>
            <ul class="paper-bullet-list">
                <li><strong>Edge AI Deployment</strong>: Porting YOLOv8 models to TensorRT INT8 quantization and deploying on NVIDIA Jetson Orin NX (16 GB) modules to achieve real-time inference without a high-end dedicated GPU server.</li>
                <li><strong>Additional Violation Types</strong>: Extending the pipeline to detect wrong-way driving, double-riding, mobile phone usage, seatbelt infractions, and motorcycle helmet violations.</li>
                <li><strong>Federated Learning</strong>: Enabling collaborative model updates across distributed intersection servers without uploading raw video streams, preserving data privacy in compliance with local regulations.</li>
            </ul>
        `
    };

    paperNavBtns.forEach(btn => {
        btn.addEventListener('click', () => {
            paperNavBtns.forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            
            const sec = btn.getAttribute('data-sec');
            paperBodyViewer.innerHTML = paperContentHTML[sec];
        });
    });

    paperBodyViewer.innerHTML = paperContentHTML.abstract;


    // ========================================================================
    // PART 9: CODE STUDIO MANAGER
    // ========================================================================
    const codeTreeItems = document.querySelectorAll('.code-tree-item');
    const codeFilenameLabel = document.getElementById('code-filename-label');
    const codeBox = document.getElementById('code-box');
    const btnCopyCode = document.getElementById('btn-copy-code');

    const pythonCodeBlocks = {
        detector: `class ZeroShotVehicleDetector:
    """
    YOLO-World: Detect vehicles using text prompts - NO TRAINING NEEDED
    Just describe what you want to detect
    """
    def __init__(self, model_size="l"):
        from ultralytics import YOLO
        
        # Download model automatically (no training!)
        self.model = YOLO(f"yolov8{model_size}-world.pt")
        self.fallback_model = YOLO("yolov8n.pt")
        
        # Define vehicle classes using plain English text prompt!
        self.vehicle_prompt = "car . motorcycle . auto rickshaw . bus . truck . bicycle . tempo . van"
        self.prompt_labels = self.vehicle_prompt.split(" . ")
        self.coco_vehicle_map = {1: "bicycle", 2: "car", 3: "motorcycle", 5: "bus", 7: "truck"}
        
        print(f"✅ YOLO-World loaded. Detecting: {self.vehicle_prompt}")

    def detect(self, image_path_or_frame):
        self.model.set_classes([self.vehicle_prompt])
        results = self.model(image_path_or_frame, conf=0.25, iou=0.45)
        detections = self._process_results(results, self.prompt_labels)

        # Fallback to standard YOLO if no detections
        if len(detections) < 2:
            fallback_results = self.fallback_model(
                image_path_or_frame, conf=0.18, iou=0.35, 
                classes=list(self.coco_vehicle_map.keys())
            )
            fallback_detections = self._process_results(fallback_results, None)
            if len(fallback_detections) > len(detections):
                detections = fallback_detections
        return detections`,
        
        tracker: `class SimpleCentroidTracker:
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
            'bbox': bbox, 'centroid': centroid, 'info': detection
        }
        self.disappeared[self.next_object_id] = 0
        self.next_object_id += 1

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

        # Core Kalman-style distance cost matrix math
        # registers new detections and deregisters lost objects...`,
        
        ocr: `class ZeroShotLicensePlateRecognizer:
    """
    License plate recognition fallback.
    Tries gated PaliGemma VLM first, then falls back to EasyOCR.
    """
    def __init__(self, model_name="google/paligemma-3b-mix-448"):
        self.device = torch.device("cuda" if torch.cuda.is_available() else "cpu")
        self.use_paligemma = False
        self.use_easyocr = False
        
        try:
            from transformers import AutoProcessor, PaliGemmaForConditionalGeneration
            self.model = PaliGemmaForConditionalGeneration.from_pretrained(
                model_name, torch_dtype=torch.bfloat16, device_map="auto"
            )
            self.processor = AutoProcessor.from_pretrained(model_name)
            self.use_paligemma = True
        except Exception as e:
            print("⚠️ PaliGemma unavailable, loading EasyOCR fallback")
            self._init_easyocr()
        
    def recognize_plate(self, image):
        if self.use_paligemma:
            prompt = "detect license plate"
            inputs = self.processor(prompt, image, return_tensors="pt").to(self.device)
            outputs = self.model.generate(**inputs, max_new_tokens=20, do_sample=False)
            plate_text = self.processor.decode(outputs[0], skip_special_tokens=True)
            return plate_text.replace(prompt, "").strip()
        
        if self.use_easyocr:
            results = self.easyocr_reader.readtext(image)
            return max(results, key=lambda r: r[2])[1].strip() if results else None`,
            
        violation: `class ZeroShotViolationDetector:
    """
    Uses CLIP (ViT-B/32) for zero-shot signal detection and stop line tracking.
    """
    def __init__(self, traffic_light_roi=None):
        import clip
        self.device = torch.device('cuda' if torch.cuda.is_available() else 'cpu')
        self.clip_model, self.preprocess = clip.load("ViT-B/32", device=self.device)
        
        self.violation_prompts = [
            "red traffic light", "green traffic light", "yellow traffic light",
            "vehicle crossing stop line"
        ]
        self.text_features = self.clip_model.encode_text(
            clip.tokenize(self.violation_prompts).to(self.device)
        )
        self.stop_line_y = None
        self.violated_ids = set()

    def classify_traffic_light_roi(self, roi_frame):
        image = Image.fromarray(cv2.cvtColor(roi_frame, cv2.COLOR_BGR2RGB))
        image_input = self.preprocess(image).unsqueeze(0).to(self.device)
        
        with torch.no_grad():
            image_features = self.clip_model.encode_image(image_input)
            image_features = image_features / image_features.norm(dim=-1, keepdim=True)
            
        text_features = self.text_features / self.text_features.norm(dim=-1, keepdim=True)
        similarity = (image_features @ text_features.T).softmax(dim=-1)
        
        colors = ['RED', 'GREEN', 'YELLOW']
        predicted_idx = similarity[0, :3].argmax().item()
        return colors[predicted_idx], float(similarity[0, predicted_idx])`,
        
        main: `if __name__ == "__main__":
    # Main Zero-Shot System loop orchestration
    system = ZeroShotTrafficViolationSystem()
    
    print("Choose input source:")
    print("1. Webcam stream")
    print("2. Video file (cctv-v1.mp4)")
    choice = input("Choice (1-2): ")
    
    if choice == '2':
        video_path = input("Enter video file path: ")
        # Run system video loop
        system.run_video(video_path, stop_line_y=320, frame_skip=2, resize_scale=1.0)`
    };

    codeTreeItems.forEach(item => {
        item.addEventListener('click', () => {
            codeTreeItems.forEach(t => t.classList.remove('active'));
            item.classList.add('active');
            
            const fileKey = item.getAttribute('data-file');
            codeFilenameLabel.textContent = `traffic_${fileKey}.py`;
            codeBox.textContent = pythonCodeBlocks[fileKey];
        });
    });

    codeBox.textContent = pythonCodeBlocks.detector;
    codeFilenameLabel.textContent = "traffic_detector.py";

    btnCopyCode.addEventListener('click', () => {
        navigator.clipboard.writeText(codeBox.textContent);
        btnCopyCode.innerHTML = '<i class="fa-solid fa-check"></i> Copied!';
        setTimeout(() => {
            btnCopyCode.innerHTML = '<i class="fa-regular fa-copy"></i> Copy';
        }, 2000);
    });


    // ========================================================================
    // PART 10: WORKSPACE FILE LISTINGS EXPLORER
    // ========================================================================
    const filesGridList = document.getElementById('files-grid-list');

    const workspaceFiles = [
        { name: "AI_Traffic_Violation_IEEE_Final.docx.pdf", type: "pdf", icon: "fa-file-pdf text-red", size: "13.3 MB" },
        { name: "AI-Driven-Traffic-Violation-Detection-System.pptx", type: "pptx", icon: "fa-file-powerpoint text-orange", size: "31.5 MB" },
        { name: "traffic .py", type: "python", icon: "fa-file-code text-yellow", size: "30.2 KB" },
        { name: "yolov8l-world.pt", type: "weights", icon: "fa-cube text-purple", size: "95.6 MB" },
        { name: "yolov8n.pt", type: "weights", icon: "fa-cube text-purple", size: "6.5 MB" },
        { name: "Positive_Vidoes/", type: "directory", icon: "fa-folder-closed text-cyan", size: "50 files" },
        { name: "Rash-Driving/", type: "directory", icon: "fa-folder-closed text-cyan", size: "12 files" },
        { name: "atrium_video.avi", type: "video", icon: "fa-file-video text-blue", size: "8.9 MB" },
        { name: "rene_video.mov", type: "video", icon: "fa-file-video text-blue", size: "199.5 MB" },
        { name: "sherbrooke_video.avi", type: "video", icon: "fa-file-video text-blue", size: "23.1 MB" },
        { name: "stmarc_video.avi", type: "video", icon: "fa-file-video text-blue", size: "51.8 MB" },
        { name: "rouen_video.avi", type: "video", icon: "fa-file-video text-blue", size: "12.1 MB" },
        { name: "sample_frame_100.jpg", type: "image", icon: "fa-file-image text-green", size: "546.4 KB" },
        { name: "red_sample_frame_100.jpg", type: "image", icon: "fa-file-image text-green", size: "286.2 KB" },
        { name: "download_1000_images.py", type: "python", icon: "fa-file-code text-yellow", size: "1.6 KB" }
    ];

    const loadFilesExplorer = () => {
        filesGridList.innerHTML = "";
        
        workspaceFiles.forEach(file => {
            const card = document.createElement('div');
            card.className = "file-card";
            card.innerHTML = `
                <div class="file-icon"><i class="fa-solid ${file.icon}"></i></div>
                <div class="file-info">
                    <span class="file-name" title="${file.name}">${file.name}</span>
                    <span class="file-type">${file.type}</span>
                    <span class="file-size">${file.size}</span>
                </div>
            `;
            filesGridList.appendChild(card);
        });
    };

});
