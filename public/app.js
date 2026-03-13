const roomInput = document.getElementById('roomInput');
const nameInput = document.getElementById('nameInput');
const joinBtn = document.getElementById('joinBtn');
const colorPicker = document.getElementById('colorPicker');
const sizePicker = document.getElementById('sizePicker');
const clearBtn = document.getElementById('clearBtn');
const roomStatus = document.getElementById('roomStatus');
const usersStatus = document.getElementById('usersStatus');
const pdfFile = document.getElementById('pdfFile');

const pdfCanvas = document.getElementById('pdfCanvas');
const mainCanvas = document.getElementById('mainCanvas');
const previewCanvas = document.getElementById('previewCanvas');
const drawCtx = mainCanvas.getContext('2d');
const previewCtx = previewCanvas.getContext('2d');
const pdfCtx = pdfCanvas.getContext('2d');

let socket;
let drawing = false;
let points = [];
let pendingPreview;
let strokes = [];
let loadedPdfDoc;
let currentPdfState = null;

const DPR = window.devicePixelRatio || 1;

function resizeCanvases() {
  const width = window.innerWidth;
  const height = window.innerHeight - document.querySelector('.toolbar').offsetHeight;

  [pdfCanvas, mainCanvas, previewCanvas].forEach((canvas) => {
    canvas.width = Math.floor(width * DPR);
    canvas.height = Math.floor(height * DPR);
  });

  [drawCtx, previewCtx, pdfCtx].forEach((ctx) => {
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
  });

  redrawAllStrokes();
  renderPdfState(currentPdfState);
}

window.addEventListener('resize', resizeCanvases);
resizeCanvases();

function drawStroke(ctx, stroke) {
  if (!stroke.points || stroke.points.length < 2) return;
  ctx.save();
  ctx.strokeStyle = stroke.color;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = stroke.size;
  ctx.beginPath();
  ctx.moveTo(stroke.points[0].x, stroke.points[0].y);
  for (let i = 1; i < stroke.points.length; i += 1) {
    ctx.lineTo(stroke.points[i].x, stroke.points[i].y);
  }
  ctx.stroke();
  ctx.restore();
}

function redrawAllStrokes() {
  drawCtx.clearRect(0, 0, mainCanvas.width, mainCanvas.height);
  strokes.forEach((stroke) => drawStroke(drawCtx, stroke));
}

function connect() {
  if (socket && socket.readyState === WebSocket.OPEN) socket.close();

  socket = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`);

  socket.addEventListener('open', () => {
    roomStatus.textContent = 'Connected';
    socket.send(JSON.stringify({
      type: 'join',
      roomId: roomInput.value,
      userName: nameInput.value
    }));
  });

  socket.addEventListener('close', () => {
    roomStatus.textContent = 'Disconnected';
    usersStatus.textContent = 'Users: -';
  });

  socket.addEventListener('message', async (event) => {
    const message = JSON.parse(event.data);

    if (message.type === 'error') {
      roomStatus.textContent = message.message;
      return;
    }

    if (message.type === 'init') {
      roomStatus.textContent = `Room: ${message.roomId}`;
      usersStatus.textContent = `Users: ${message.users.join(', ')}`;
      strokes = message.strokes || [];
      redrawAllStrokes();
      currentPdfState = message.pdf || null;
      await renderPdfState(currentPdfState);
    }

    if (message.type === 'presence') {
      usersStatus.textContent = `Users: ${message.users.join(', ')}`;
    }

    if (message.type === 'stroke:add') {
      strokes.push(message.stroke);
      drawStroke(drawCtx, message.stroke);
    }

    if (message.type === 'stroke:preview') {
      pendingPreview = message.stroke;
      previewCtx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
      drawStroke(previewCtx, pendingPreview);
      setTimeout(() => {
        previewCtx.clearRect(0, 0, previewCanvas.width, previewCanvas.height);
      }, 60);
    }

    if (message.type === 'board:clear') {
      strokes = [];
      redrawAllStrokes();
    }

    if (message.type === 'pdf:update') {
      currentPdfState = message.pdf;
      await renderPdfState(currentPdfState);
    }
  });
}

joinBtn.addEventListener('click', connect);
connect();

function getPoint(event) {
  const rect = mainCanvas.getBoundingClientRect();
  return {
    x: event.clientX - rect.left,
    y: event.clientY - rect.top,
    p: event.pressure || 0.5
  };
}

function sendPreview() {
  if (!socket || socket.readyState !== WebSocket.OPEN || points.length < 2) return;
  socket.send(JSON.stringify({
    type: 'stroke:preview',
    stroke: {
      color: colorPicker.value,
      size: Number(sizePicker.value),
      points
    }
  }));
}

mainCanvas.addEventListener('pointerdown', (event) => {
  drawing = true;
  points = [getPoint(event)];
  mainCanvas.setPointerCapture(event.pointerId);
});

mainCanvas.addEventListener('pointermove', (event) => {
  if (!drawing) return;
  const pt = getPoint(event);
  points.push(pt);

  const dynamicStroke = {
    color: colorPicker.value,
    size: Number(sizePicker.value) * (0.5 + pt.p),
    points: points.slice(-2)
  };
  drawStroke(drawCtx, dynamicStroke);
  sendPreview();
});

mainCanvas.addEventListener('pointerup', () => {
  if (!drawing) return;
  drawing = false;

  const stroke = {
    id: `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    color: colorPicker.value,
    size: Number(sizePicker.value),
    points: [...points]
  };

  strokes.push(stroke);
  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: 'stroke:add', stroke }));
  }
  points = [];
  redrawAllStrokes();
});

clearBtn.addEventListener('click', () => {
  if (!socket || socket.readyState !== WebSocket.OPEN) return;
  socket.send(JSON.stringify({ type: 'board:clear' }));
});

pdfFile.addEventListener('change', async (event) => {
  const file = event.target.files?.[0];
  if (!file) return;

  const arrayBuffer = await file.arrayBuffer();
  const base64 = btoa(String.fromCharCode(...new Uint8Array(arrayBuffer)));
  const pdf = {
    name: file.name,
    data: base64,
    page: 1
  };

  if (socket && socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify({ type: 'pdf:update', pdf }));
  }
});

async function renderPdfState(pdfState) {
  pdfCtx.clearRect(0, 0, pdfCanvas.width, pdfCanvas.height);
  if (!pdfState?.data) return;

  try {
    const pdfjsLib = await import('https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.5.136/pdf.min.mjs');
    if (!pdfjsLib.GlobalWorkerOptions.workerSrc) {
      pdfjsLib.GlobalWorkerOptions.workerSrc = 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.5.136/pdf.worker.min.mjs';
    }

    const bytes = Uint8Array.from(atob(pdfState.data), (char) => char.charCodeAt(0));
    loadedPdfDoc = await pdfjsLib.getDocument({ data: bytes }).promise;
    const page = await loadedPdfDoc.getPage(pdfState.page || 1);
    const viewport = page.getViewport({ scale: 1.5 });

    const canvasAspect = (pdfCanvas.width / DPR) / (pdfCanvas.height / DPR);
    const pdfAspect = viewport.width / viewport.height;
    const scale = canvasAspect > pdfAspect
      ? (pdfCanvas.height / DPR) / viewport.height
      : (pdfCanvas.width / DPR) / viewport.width;
    const finalViewport = page.getViewport({ scale });

    const offsetX = ((pdfCanvas.width / DPR) - finalViewport.width) / 2;
    const offsetY = ((pdfCanvas.height / DPR) - finalViewport.height) / 2;

    await page.render({
      canvasContext: pdfCtx,
      viewport: finalViewport,
      transform: [1, 0, 0, 1, offsetX, offsetY]
    }).promise;
  } catch (err) {
    console.error('Unable to render PDF', err);
  }
}
