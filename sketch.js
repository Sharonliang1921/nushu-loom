let bgImg, patternImg, markImg, wordImg;
let pgBase, pgRender, pgMask; 

// --- 音效合成器变量 ---
let synth; 
let lastPlayTime = 0; 
let pentatonicScale = ['C4', 'D4', 'E4', 'G4', 'A4', 'C5', 'D5', 'E5', 'G5', 'A5'];

// --- 摄像头与 AI 手部追踪变量 ---
let handPose;
let video;
let hands = [];

// --- 【关键】平滑连线插值坐标 ---
let targetTx = -1, targetTy = -1; // AI 给出的目标点
let smoothedTx = -1, smoothedTy = -1; // 平滑移动的当前点
let prevTx = -1, prevTy = -1; // 上一帧的位置，用于画连续的线
let globalTx = 0, globalTy = 0;

function preload() {
  bgImg = loadImage('blue.png'); 
  patternImg = loadImage('pattern.png');
  markImg = loadImage('red mark.png'); 
  wordImg = loadImage('word.png');
  handPose = ml5.handPose();
}

function setup() {
  createCanvas(windowWidth, windowHeight);
  
  globalTx = width / 2;
  globalTy = height / 2;

  pgBase = createGraphics(windowWidth, windowHeight); 
  pgRender = createGraphics(windowWidth, windowHeight); 
  pgMask = createGraphics(windowWidth, windowHeight); 
  
  bgImg.resize(windowWidth, windowHeight);
  patternImg.resize(windowWidth, windowHeight);
  markImg.resize(windowWidth, windowHeight);
  wordImg.resize(windowWidth, windowHeight);
  
  pgBase.image(bgImg, 0, 0);
  pgBase.image(patternImg, 0, 0);
  pgBase.image(markImg, 0, 0);
  pgBase.image(wordImg, 0, 0);
  
  pgMask.background(0);
  
  // 初始化声音合成器
  synth = new p5.PolySynth();
  
  video = createCapture(VIDEO);
  video.size(640, 480);
  video.hide(); 
  handPose.detectStart(video, gotHands); 
}

function gotHands(results) {
  hands = results;
}

function draw() {
  background(5, 5, 12); 
  
  // --- 1. 核心交互（带连线补帧算法） ---
  handleOrganicInteraction();

  // --- 2. 渲染底层面料 ---
  pgRender.clear(); 
  pgRender.stroke(255); 
  pgRender.strokeWeight(1.5); 
  pgRender.noFill();

  let step = 6;       
  let segLength = 8;  

  pgMask.loadPixels();

  for (let x = 0; x <= width; x += step) {
    pgRender.beginShape();
    for (let y = 0; y <= height; y += segLength) {
      let p = calculateFieldTension(x, y);
      pgRender.vertex(p.x, p.y);
    }
    pgRender.endShape();
  }

  for (let y = 0; y <= height; y += step) {
    pgRender.beginShape();
    for (let x = 0; x <= width; x += segLength) {
      let p = calculateFieldTension(x, y);
      pgRender.vertex(p.x, p.y);
    }
    pgRender.endShape();
  }

  pgRender.drawingContext.globalCompositeOperation = 'source-in';
  pgRender.image(pgBase, 0, 0);
  pgRender.drawingContext.globalCompositeOperation = 'source-over';

  image(pgRender, 0, 0);
  
  drawCameraFeedback();
  
  // 提示用户点击屏幕解锁声音
  if (getAudioContext().state !== 'running') {
    fill(255);
    noStroke();
    textSize(24);
    textAlign(CENTER);
    text("请用鼠标点击一下画面，解锁古筝音效🎵", width / 2, 50);
  }
}

// 【修复静音问题】必须通过真实的点击来唤醒浏览器的声音引擎
function mousePressed() {
  userStartAudio(); 
}

function playGuZheng() {
  // 确保声音引擎已激活才播放
  if (getAudioContext().state === 'running') {
    if (millis() - lastPlayTime > 250) { 
      let randomNote = random(pentatonicScale);
      synth.play(randomNote, 0.15, 0, 1.5); 
      lastPlayTime = millis();
    }
  }
}

// 【核心升级：平滑连线补帧】
function handleOrganicInteraction() {
  pgMask.push();
  pgMask.noStroke();
  pgMask.fill(0, 7); 
  pgMask.rect(0, 0, width, height);
  pgMask.pop();

  let isInteracting = false;
  targetTx = -1;
  targetTy = -1;

  // 获取手势或鼠标的“目标位置”
  if (hands.length > 0) {
    let indexFinger = hands[0].index_finger_tip;
    targetTx = map(indexFinger.x, 640, 0, 0, width);
    targetTy = map(indexFinger.y, 0, 480, 0, height);
    isInteracting = true;
  } else if (mouseIsPressed || touches.length > 0) {
    targetTx = mouseX;
    targetTy = mouseY;
    if (touches.length > 0) { targetTx = touches[0].x; targetTy = touches[0].y; }
    isInteracting = true;
  }

  // 如果有互动输入
  if (isInteracting && targetTx !== -1) {
    
    // 如果是第一帧触碰，初始化位置
    if (smoothedTx === -1) {
      smoothedTx = targetTx;
      smoothedTy = targetTy;
      prevTx = targetTx;
      prevTy = targetTy;
    } else {
      // 记录上一帧的平滑位置
      prevTx = smoothedTx;
      prevTy = smoothedTy;
      // 【关键：平滑过渡】让当前点慢慢滑向目标点，消除 AI 的抖动和延迟感
      smoothedTx = lerp(smoothedTx, targetTx, 0.5); 
      smoothedTy = lerp(smoothedTy, targetTy, 0.5);
    }

    globalTx = smoothedTx;
    globalTy = smoothedTy;

    // 触发声音（如果移动距离足够）
    if (dist(prevTx, prevTy, smoothedTx, smoothedTy) > 10) {
      playGuZheng(); 
    }

    pgMask.push();
    pgMask.drawingContext.globalCompositeOperation = 'add'; 
    pgMask.noStroke();
    
    let brushR = random(20, 50); 
    let alphaFade = random(50, 150);
    
    // 【关键：插值连线】计算上一帧到这一帧的距离，并在中间补充满圆点
    // 这样无论你的手挥得多快，轨迹都会是一条实打实的连续水波线条
    let d = dist(prevTx, prevTy, smoothedTx, smoothedTy);
    let steps = max(1, floor(d / 15)); // 每隔 15 像素补一帧

    for (let i = 0; i <= steps; i++) {
      let interpX = lerp(prevTx, smoothedTx, i / steps);
      let interpY = lerp(prevTy, smoothedTy, i / steps);

      for(let r=brushR; r>0; r-=3) {
        pgMask.fill(map(r, brushR, 0, 0, 255), alphaFade * map(r,brushR,0,0,1));
        pgMask.ellipse(interpX + random(-3,3), interpY + random(-3,3), r * 2);
      }
    }
    pgMask.pop();

  } else {
    // 没识别到手时重置坐标
    smoothedTx = -1;
    smoothedTy = -1;
  }
}

function calculateFieldTension(px, py) {
  let d = pixelDensity();
  let loc = 4 * ( (int(py) * d) * (width * d) + (int(px) * d) );
  
  if (loc < 0 || loc >= pgMask.pixels.length - 1) return {x: px, y: py};

  let brightnessValue = pgMask.pixels[loc];

  if (brightnessValue > 5) {
    let forceIntensity = map(brightnessValue, 0, 255, 0, 180);
    
    let angle = atan2(py - globalTy, px - globalTx);
    let twistAngle = angle + (noise(px * 0.01, py * 0.01) - 0.5) * PI * 0.4;

    let nx = px + cos(twistAngle) * forceIntensity;
    let ny = py + sin(twistAngle) * forceIntensity;
    return {x: nx, y: ny};
  }
  
  return {x: px, y: py}; 
}

function drawCameraFeedback() {
  push();
  translate(width - 160 - 20, height - 120 - 20); 
  push();
  translate(160, 0);
  scale(-1, 1);
  image(video, 0, 0, 160, 120);
  pop();
  noFill();
  stroke(255, 100);
  strokeWeight(2);
  rect(0, 0, 160, 120);
  
  if (hands.length > 0) {
    let indexFinger = hands[0].index_finger_tip;
    let px = map(indexFinger.x, 640, 0, 0, 160); 
    let py = map(indexFinger.y, 0, 480, 0, 120);
    fill(255, 0, 0);
    noStroke();
    circle(px, py, 10);
  }
  pop();
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  bgImg.resize(windowWidth, windowHeight);
  patternImg.resize(windowWidth, windowHeight);
  markImg.resize(windowWidth, windowHeight);
  wordImg.resize(windowWidth, windowHeight);
  
  pgBase = createGraphics(windowWidth, windowHeight); 
  pgRender = createGraphics(windowWidth, windowHeight); 
  pgMask = createGraphics(windowWidth, windowHeight); 
  
  pgBase.image(bgImg, 0, 0);
  pgBase.image(patternImg, 0, 0);
  pgBase.image(markImg, 0, 0);
  pgBase.image(wordImg, 0, 0);
  pgMask.background(0);
}