class BearingSimulation {
  constructor() {
    this.simulating = false;
    this.animationId = null;
    this.simulationResults = null;
    this.diagnostics = null;
    this.lifePrediction = null;
    this.spectrumData = null;
    this.orbitHistory = [];
    this.params = {
      speed: 1000,
      load: 10000,
      viscosity: 0.05,
      clearance: 0.0001,
      radius: 0.05,
      length: 0.1,
      roughness_journal: 0.5e-6,
      roughness_bearing: 0.8e-6,
      roughness_pattern: 'isotropic',
      operatingHours: 0
    };

    this.canvases = {
      bearing: document.getElementById('bearingCanvas'),
      orbit: document.getElementById('orbitCanvas'),
      pressure: document.getElementById('pressureCurveCanvas'),
      film: document.getElementById('filmThicknessCanvas'),
      vibration: document.getElementById('vibrationCanvas'),
      spectrum: document.getElementById('spectrumCanvas')
    };

    this.ctx = {};
    for (const [key, canvas] of Object.entries(this.canvases)) {
      this.ctx[key] = canvas.getContext('2d');
    }

    this.init();
  }

  init() {
    this.setupControls();
    this.setupButtons();
    this.loadHistory();
    this.drawEmptyCanvases();
  }

  setupControls() {
    const controls = [
      { id: 'speed', param: 'speed', scale: 1, valueId: 'speedValue' },
      { id: 'load', param: 'load', scale: 1, valueId: 'loadValue' },
      { id: 'viscosity', param: 'viscosity', scale: 1, valueId: 'viscosityValue' },
      { id: 'clearance', param: 'clearance', scale: 1, valueId: 'clearanceValue' },
      { id: 'roughness_journal', param: 'roughness_journal', scale: 1e-6, valueId: 'roughnessJournalValue' },
      { id: 'roughness_bearing', param: 'roughness_bearing', scale: 1e-6, valueId: 'roughnessBearingValue' },
      { id: 'operatingHours', param: 'operatingHours', scale: 1, valueId: 'operatingHoursValue' }
    ];

    controls.forEach(ctrl => {
      const input = document.getElementById(ctrl.id);
      const valueSpan = document.getElementById(ctrl.valueId);

      input.addEventListener('input', () => {
        const value = parseFloat(input.value);
        this.params[ctrl.param] = value * ctrl.scale;
        valueSpan.textContent = value;

        if (this.simulating) {
          this.runSimulation();
        }
      });
    });

    document.getElementById('roughness_pattern').addEventListener('change', (e) => {
      this.params.roughness_pattern = e.target.value;
      if (this.simulating) {
        this.runSimulation();
      }
    });
  }

  setupButtons() {
    document.getElementById('startBtn').addEventListener('click', () => {
      this.startSimulation();
    });

    document.getElementById('stopBtn').addEventListener('click', () => {
      this.stopSimulation();
    });

    document.getElementById('saveBtn').addEventListener('click', () => {
      this.saveCondition();
    });

    document.getElementById('diagnoseBtn').addEventListener('click', () => {
      this.runFullDiagnosis();
    });
  }

  async runSimulation() {
    try {
      const response = await fetch('/api/full-analysis', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.params)
      });

      const data = await response.json();
      this.simulationResults = data.simulation;
      this.diagnostics = data.diagnostics;
      this.lifePrediction = data.lifePrediction;
      this.spectrumData = data.spectrum;

      if (this.simulationResults.orbitHistory) {
        this.orbitHistory = [...this.simulationResults.orbitHistory];
      }

      this.updateResults();
      this.updateDiagnostics();
      this.updateLifePrediction();
      this.updateSpectrum();
      this.drawVisualizations();
    } catch (error) {
      console.error('Simulation error:', error);
    }
  }

  async runFullDiagnosis() {
    if (!this.simulationResults) {
      await this.runSimulation();
    }
  }

  startSimulation() {
    this.simulating = true;
    document.getElementById('startBtn').disabled = true;
    document.getElementById('stopBtn').disabled = false;

    this.runSimulation();
    this.animate();
  }

  stopSimulation() {
    this.simulating = false;
    document.getElementById('startBtn').disabled = false;
    document.getElementById('stopBtn').disabled = true;

    if (this.animationId) {
      cancelAnimationFrame(this.animationId);
    }
  }

  animate() {
    if (!this.simulating) return;

    this.drawVisualizations();
    this.animationId = requestAnimationFrame(() => this.animate());
  }

  updateResults() {
    if (!this.simulationResults) return;

    document.getElementById('minFilmThickness').textContent =
      (this.simulationResults.minFilmThickness * 1e6).toFixed(2);
    document.getElementById('maxPressure').textContent =
      (this.simulationResults.maxPressure / 1e6).toFixed(2);
    document.getElementById('eccentricity').textContent =
      this.simulationResults.eccentricity.toFixed(3);
    document.getElementById('frictionCoeff').textContent =
      this.simulationResults.frictionCoefficient.toFixed(4);
    document.getElementById('tempRise').textContent =
      this.simulationResults.temperatureRise.toFixed(2);
    document.getElementById('sommerfeld').textContent =
      this.simulationResults.sommerfeldNumber.toFixed(4);

    document.getElementById('lambdaRatio').textContent =
      this.simulationResults.lambdaRatio.toFixed(2);
    document.getElementById('contactPressure').textContent =
      (this.simulationResults.contactPressure / 1e6).toFixed(3);
    document.getElementById('contactRatio').textContent =
      (this.simulationResults.contactRatio * 100).toFixed(3);

    const lambdaEl = document.getElementById('lambdaRatio');
    const contactEl = document.getElementById('contactRatio');

    if (this.simulationResults.lambdaRatio < 3) {
      lambdaEl.style.color = '#ff6b6b';
    } else if (this.simulationResults.lambdaRatio < 5) {
      lambdaEl.style.color = '#ff9800';
    } else {
      lambdaEl.style.color = '#4ade80';
    }

    if (this.simulationResults.contactRatio > 0.01) {
      contactEl.style.color = '#ff6b6b';
    } else if (this.simulationResults.contactRatio > 0.001) {
      contactEl.style.color = '#ff9800';
    } else {
      contactEl.style.color = '#4ade80';
    }

    const regimeEl = document.getElementById('lubricationRegime');
    if (regimeEl) {
      const regime = this.simulationResults.lubricationRegime || 'full_film';
      const regimeLabels = {
        'full_film': '全膜润滑',
        'mixed': '混合润滑',
        'boundary': '边界润滑'
      };
      regimeEl.textContent = regimeLabels[regime] || regime;
      regimeEl.style.color = regime === 'full_film' ? '#4ade80' :
                             regime === 'mixed' ? '#ff9800' : '#ff6b6b';
    }

    const convergedEl = document.getElementById('convergedStatus');
    if (convergedEl) {
      convergedEl.textContent = this.simulationResults.converged ? '已收敛' : '未收敛';
      convergedEl.style.color = this.simulationResults.converged ? '#4ade80' : '#ff9800';
    }
  }

  updateDiagnostics() {
    if (!this.diagnostics) return;

    const healthFill = document.getElementById('healthFill');
    const healthValue = document.getElementById('healthValue');
    const health = Math.max(0, Math.min(100, this.diagnostics.healthIndex));

    healthFill.style.width = health + '%';
    healthValue.textContent = Math.round(health);

    if (health > 80) {
      healthFill.style.background = '#4ade80';
      healthValue.style.color = '#4ade80';
    } else if (health > 50) {
      healthFill.style.background = '#ff9800';
      healthValue.style.color = '#ff9800';
    } else {
      healthFill.style.background = '#ef4444';
      healthValue.style.color = '#ef4444';
    }

    const primaryFailure = this.diagnostics.primaryFailure || { name: '正常运行', color: '#4ade80' };
    document.querySelector('.primary-failure .failure-dot').style.background = primaryFailure.color;
    document.querySelector('.primary-failure .failure-name').textContent = primaryFailure.name;

    const failureList = document.getElementById('failureList');
    failureList.innerHTML = '';
    if (this.diagnostics.failures && this.diagnostics.failures.length > 0) {
      this.diagnostics.failures.forEach(f => {
        const div = document.createElement('div');
        div.className = 'failure-item';
        div.textContent = f.description || f.name;
        if (f.critical) div.style.borderLeftColor = '#9c27b0';
        failureList.appendChild(div);
      });
    }

    const warningList = document.getElementById('warningList');
    warningList.innerHTML = '';
    if (this.diagnostics.warnings && this.diagnostics.warnings.length > 0) {
      this.diagnostics.warnings.forEach(w => {
        const div = document.createElement('div');
        div.className = 'warning-item';
        div.textContent = w.description || w.name;
        warningList.appendChild(div);
      });
    }

    const recList = document.getElementById('recommendationList');
    recList.innerHTML = '';
    if (this.diagnostics.recommendations) {
      this.diagnostics.recommendations.forEach(r => {
        const li = document.createElement('li');
        li.textContent = r;
        recList.appendChild(li);
      });
    }
  }

  updateLifePrediction() {
    if (!this.lifePrediction) return;

    document.getElementById('lifeValue').textContent = this.lifePrediction.formattedLife || '--';
    document.getElementById('lifeOptimistic').textContent = this.lifePrediction.formattedOptimistic || '--';
    document.getElementById('lifePessimistic').textContent = this.lifePrediction.formattedPessimistic || '--';
    document.getElementById('confidenceValue').textContent =
      ((this.lifePrediction.confidence || 0) * 100).toFixed(0) + '%';

    const damage = this.lifePrediction.damageAccumulation || { fatigue: 0, wear: 0, thermal: 0 };
    document.getElementById('damageFatigue').style.width = Math.min(100, damage.fatigue * 10) + '%';
    document.getElementById('damageWear').style.width = Math.min(100, damage.wear * 10) + '%';
    document.getElementById('damageThermal').style.width = Math.min(100, damage.thermal * 10) + '%';
  }

  updateSpectrum() {
    if (!this.spectrumData) return;

    const features = this.spectrumData.spectralFeatures || {};
    document.getElementById('fundamentalAmp').textContent = (features.fundamentalAmp || 0).toFixed(3);
    document.getElementById('halfOrderAmp').textContent = (features.halfOrderAmp || 0).toFixed(3);
    document.getElementById('secondOrderAmp').textContent = (features.secondOrderAmp || 0).toFixed(3);
    document.getElementById('rmsValue').textContent = (features.rmsValue || 0).toFixed(3);
    document.getElementById('crestFactor').textContent = (features.crestFactor || 0).toFixed(2);
    document.getElementById('subSyncRatio').textContent = (features.subSyncRatio || 0).toFixed(3);
  }

  drawVisualizations() {
    if (!this.simulationResults) return;

    this.drawBearing();
    this.drawOrbit();
    this.drawPressureCurve();
    this.drawFilmThicknessCurve();
    this.drawVibration();
    this.drawSpectrum();
  }

  drawEmptyCanvases() {
    Object.values(this.ctx).forEach(ctx => {
      ctx.fillStyle = '#0a0a15';
      ctx.fillRect(0, 0, ctx.canvas.width, ctx.canvas.height);
    });
  }

  drawBearing() {
    const ctx = this.ctx.bearing;
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const centerX = w / 2;
    const centerY = h / 2;

    ctx.fillStyle = '#0a0a15';
    ctx.fillRect(0, 0, w, h);

    const bearingRadius = Math.min(w, h) * 0.4;
    const journalRadius = bearingRadius * (1 - this.params.clearance / this.params.radius);
    const eccentricity = this.simulationResults.eccentricity;
    const attitudeAngle = this.simulationResults.attitudeAngle;
    const orbitX = eccentricity * bearingRadius * Math.cos(attitudeAngle);
    const orbitY = eccentricity * bearingRadius * Math.sin(attitudeAngle);

    ctx.beginPath();
    ctx.arc(centerX, centerY, bearingRadius, 0, Math.PI * 2);
    ctx.strokeStyle = '#4a5568';
    ctx.lineWidth = 3;
    ctx.stroke();

    this.drawPressureDistribution(ctx, centerX, centerY, bearingRadius);

    ctx.beginPath();
    ctx.arc(centerX + orbitX, centerY + orbitY, journalRadius, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(99, 102, 241, 0.3)';
    ctx.fill();
    ctx.strokeStyle = '#6366f1';
    ctx.lineWidth = 2;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(centerX, centerY, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#4a5568';
    ctx.fill();

    ctx.beginPath();
    ctx.arc(centerX + orbitX, centerY + orbitY, 3, 0, Math.PI * 2);
    ctx.fillStyle = '#6366f1';
    ctx.fill();
  }

  drawPressureDistribution(ctx, cx, cy, radius) {
    const pressures = this.simulationResults.pressureDistribution;
    if (!pressures) return;

    const maxP = Math.max(...pressures.map(p => p.pressure), 1e6);

    for (let i = 0; i < pressures.length; i++) {
      const p = pressures[i];
      const nextP = pressures[(i + 1) % pressures.length];

      const pressureRatio = p.pressure / maxP;
      const hue = 120 - pressureRatio * 120;
      const saturation = 80 + pressureRatio * 20;
      const lightness = 50;

      ctx.beginPath();
      ctx.moveTo(cx, cy);
      ctx.arc(cx, cy, radius, p.theta, nextP.theta);
      ctx.closePath();

      if (p.contact_pressure > 0) {
        ctx.fillStyle = `rgba(239, 68, 68, ${Math.min(1, p.contact_pressure / maxP * 2)})`;
      } else {
        ctx.fillStyle = `hsla(${hue}, ${saturation}%, ${lightness}%, ${0.4 + pressureRatio * 0.4})`;
      }
      ctx.fill();
    }
  }

  drawOrbit() {
    const ctx = this.ctx.orbit;
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const centerX = w / 2;
    const centerY = h / 2;

    ctx.fillStyle = '#0a0a15';
    ctx.fillRect(0, 0, w, h);

    const scale = Math.min(w, h) * 0.4 / this.params.clearance;

    ctx.strokeStyle = '#2d3748';
    ctx.lineWidth = 1;
    ctx.setLineDash([5, 5]);
    ctx.beginPath();
    ctx.arc(centerX, centerY, this.params.clearance * scale, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);

    if (this.orbitHistory && this.orbitHistory.length > 1) {
      ctx.beginPath();
      ctx.strokeStyle = '#00d4ff';
      ctx.lineWidth = 1.5;

      for (let i = 0; i < this.orbitHistory.length; i++) {
        const point = this.orbitHistory[i];
        const x = centerX + point.x * scale;
        const y = centerY + point.y * scale;

        if (i === 0) {
          ctx.moveTo(x, y);
        } else {
          ctx.lineTo(x, y);
        }
      }
      ctx.stroke();

      const last = this.orbitHistory[this.orbitHistory.length - 1];
      ctx.beginPath();
      ctx.arc(centerX + last.x * scale, centerY + last.y * scale, 6, 0, Math.PI * 2);
      ctx.fillStyle = '#ef4444';
      ctx.fill();
    }

    ctx.beginPath();
    ctx.arc(centerX, centerY, 4, 0, Math.PI * 2);
    ctx.fillStyle = '#4a5568';
    ctx.fill();

    ctx.strokeStyle = '#374151';
    ctx.beginPath();
    ctx.moveTo(centerX - w / 2, centerY);
    ctx.lineTo(centerX + w / 2, centerY);
    ctx.moveTo(centerX, centerY - h / 2);
    ctx.lineTo(centerX, centerY + h / 2);
    ctx.stroke();
  }

  drawPressureCurve() {
    const ctx = this.ctx.pressure;
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const padding = 40;

    ctx.fillStyle = '#0a0a15';
    ctx.fillRect(0, 0, w, h);

    const pressures = this.simulationResults.pressureDistribution;
    if (!pressures) return;

    const maxHydroP = Math.max(...pressures.map(p => p.hydrodynamic_pressure), 1e6);
    const maxContactP = Math.max(...pressures.map(p => p.contact_pressure), 1e6);
    const maxP = Math.max(maxHydroP, maxContactP);

    const plotW = w - padding * 2;
    const plotH = h - padding * 2;

    ctx.strokeStyle = '#374151';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padding, padding);
    ctx.lineTo(padding, h - padding);
    ctx.lineTo(w - padding, h - padding);
    ctx.stroke();

    ctx.strokeStyle = '#00d4ff';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < pressures.length; i++) {
      const p = pressures[i];
      const x = padding + (p.theta / (Math.PI * 2)) * plotW;
      const y = h - padding - (p.hydrodynamic_pressure / maxP) * plotH;

      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.strokeStyle = '#ef4444';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < pressures.length; i++) {
      const p = pressures[i];
      const x = padding + (p.theta / (Math.PI * 2)) * plotW;
      const y = h - padding - (p.contact_pressure / maxP) * plotH;

      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = '#888';
    ctx.font = '10px sans-serif';
    ctx.fillText('压力 (MPa)', padding, padding - 10);
    ctx.fillText('角度 (rad)', w - padding - 50, h - padding + 20);

    ctx.fillStyle = '#00d4ff';
    ctx.fillRect(padding + 100, padding - 15, 15, 8);
    ctx.fillText('流体动压', padding + 120, padding - 7);

    ctx.fillStyle = '#ef4444';
    ctx.fillRect(padding + 200, padding - 15, 15, 8);
    ctx.fillText('接触压力', padding + 220, padding - 7);
  }

  drawFilmThicknessCurve() {
    const ctx = this.ctx.film;
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const padding = 40;

    ctx.fillStyle = '#0a0a15';
    ctx.fillRect(0, 0, w, h);

    const pressures = this.simulationResults.pressureDistribution;
    if (!pressures) return;

    const minH = Math.min(...pressures.map(p => p.filmThickness));
    const maxH = Math.max(...pressures.map(p => p.filmThickness));

    const plotW = w - padding * 2;
    const plotH = h - padding * 2;

    ctx.strokeStyle = '#374151';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padding, padding);
    ctx.lineTo(padding, h - padding);
    ctx.lineTo(w - padding, h - padding);
    ctx.stroke();

    const sigma = this.simulationResults.combinedRoughness;
    const threeSigmaY = h - padding - ((3 * sigma - minH) / (maxH - minH)) * plotH;
    if (threeSigmaY > padding && threeSigmaY < h - padding) {
      ctx.strokeStyle = 'rgba(239, 68, 68, 0.5)';
      ctx.setLineDash([5, 5]);
      ctx.beginPath();
      ctx.moveTo(padding, threeSigmaY);
      ctx.lineTo(w - padding, threeSigmaY);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.fillStyle = 'rgba(239, 68, 68, 0.8)';
      ctx.font = '9px sans-serif';
      ctx.fillText('3σ 边界', w - padding - 50, threeSigmaY - 5);
    }

    ctx.strokeStyle = '#4ade80';
    ctx.lineWidth = 2;
    ctx.beginPath();
    for (let i = 0; i < pressures.length; i++) {
      const p = pressures[i];
      const x = padding + (p.theta / (Math.PI * 2)) * plotW;
      const y = h - padding - ((p.filmThickness - minH) / (maxH - minH)) * plotH;

      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = '#888';
    ctx.font = '10px sans-serif';
    ctx.fillText('膜厚 (μm)', padding, padding - 10);
    ctx.fillText('角度 (rad)', w - padding - 50, h - padding + 20);
  }

  drawVibration() {
    const ctx = this.ctx.vibration;
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const padding = 30;

    ctx.fillStyle = '#0a0a15';
    ctx.fillRect(0, 0, w, h);

    if (!this.spectrumData || !this.spectrumData.vibration) return;

    const vibration = this.spectrumData.vibration;
    const plotW = w - padding * 2;
    const plotH = h - padding * 2;

    const maxV = Math.max(...vibration.map(Math.abs), 1);

    ctx.strokeStyle = '#374151';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padding, h / 2);
    ctx.lineTo(w - padding, h / 2);
    ctx.stroke();

    ctx.strokeStyle = '#7b2cbf';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    for (let i = 0; i < vibration.length; i++) {
      const x = padding + (i / vibration.length) * plotW;
      const y = h / 2 - (vibration[i] / maxV) * plotH / 2;

      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();

    ctx.fillStyle = '#888';
    ctx.font = '10px sans-serif';
    ctx.fillText('幅值 (μm/s²)', padding, padding - 5);
    ctx.fillText('时间 (ms)', w - padding - 60, h - padding + 15);
  }

  drawSpectrum() {
    const ctx = this.ctx.spectrum;
    const w = ctx.canvas.width;
    const h = ctx.canvas.height;
    const padding = 30;

    ctx.fillStyle = '#0a0a15';
    ctx.fillRect(0, 0, w, h);

    if (!this.spectrumData || !this.spectrumData.frequencies) return;

    const frequencies = this.spectrumData.frequencies;
    const magnitude = this.spectrumData.magnitude;

    const plotW = w - padding * 2;
    const plotH = h - padding * 2;
    const maxFreq = Math.min(frequencies[frequencies.length - 1], this.params.speed / 60 * 5);
    const maxMag = Math.max(...magnitude.slice(0, Math.floor(maxFreq / frequencies[1])), 1);

    ctx.strokeStyle = '#374151';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(padding, h - padding);
    ctx.lineTo(padding, padding);
    ctx.lineTo(w - padding, padding);
    ctx.stroke();

    const barWidth = Math.max(1, plotW / (maxFreq / frequencies[1]));
    for (let i = 0; i < frequencies.length && frequencies[i] <= maxFreq; i++) {
      const x = padding + (frequencies[i] / maxFreq) * plotW;
      const barH = (magnitude[i] / maxMag) * plotH;

      const hue = 200 - (magnitude[i] / maxMag) * 100;
      ctx.fillStyle = `hsl(${hue}, 70%, 50%)`;
      ctx.fillRect(x - barWidth / 2, h - padding - barH, barWidth, barH);
    }

    const rotFreq = this.params.speed / 60;
    ctx.strokeStyle = 'rgba(239, 68, 68, 0.6)';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    for (let harmonic = 1; harmonic <= 3; harmonic++) {
      const x = padding + (rotFreq * harmonic / maxFreq) * plotW;
      if (x < w - padding) {
        ctx.beginPath();
        ctx.moveTo(x, h - padding);
        ctx.lineTo(x, padding);
        ctx.stroke();
      }
    }
    ctx.setLineDash([]);

    ctx.fillStyle = '#888';
    ctx.font = '10px sans-serif';
    ctx.fillText('幅值', padding, padding - 5);
    ctx.fillText('频率 (Hz)', w - padding - 50, h - padding + 15);
    ctx.fillStyle = '#ef4444';
    ctx.fillText('1X 2X 3X', padding + 50, padding - 5);
  }

  async saveCondition() {
    try {
      const response = await fetch('/api/conditions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(this.params)
      });

      await response.json();
      this.loadHistory();
    } catch (error) {
      console.error('Save condition error:', error);
    }
  }

  async loadHistory() {
    try {
      const response = await fetch('/api/history?limit=50');
      const history = await response.json();
      this.updateHistoryTable(history);
    } catch (error) {
      console.error('Load history error:', error);
    }
  }

  updateHistoryTable(history) {
    const tbody = document.getElementById('historyBody');
    tbody.innerHTML = '';

    const regimeLabels = {
      'full_film': '全膜润滑',
      'mixed': '混合润滑',
      'boundary': '边界润滑'
    };
    const regimeColors = {
      'full_film': '#4ade80',
      'mixed': '#ff9800',
      'boundary': '#ff6b6b'
    };

    history.forEach(item => {
      const row = document.createElement('tr');
      const contactRatio = item.contact_ratio || 0;
      const lambdaRatio = item.lambda_ratio ||
        (item.min_film_thickness ?
          (item.min_film_thickness / Math.sqrt(Math.pow(item.roughness_journal || 0.5e-6, 2) +
            Math.pow(item.roughness_bearing || 0.8e-6, 2))) : 0);
      const regime = item.lubrication_regime || 'full_film';

      row.innerHTML = `
        <td>${new Date(item.timestamp).toLocaleString()}</td>
        <td>${item.speed}</td>
        <td>${item.load}</td>
        <td>${item.min_film_thickness ? (item.min_film_thickness * 1e6).toFixed(2) : '--'}</td>
        <td>${item.max_pressure ? (item.max_pressure / 1e6).toFixed(2) : '--'}</td>
        <td style="color: ${contactRatio > 0.01 ? '#ff6b6b' : '#4ade80'};">
          ${item.contact_ratio ? (item.contact_ratio * 100).toFixed(2) : '0.00'}
        </td>
        <td style="color: ${lambdaRatio < 3 ? '#ff9800' : '#4ade80'};">
          ${lambdaRatio ? lambdaRatio.toFixed(2) : '--'}
        </td>
        <td style="color: ${regimeColors[regime] || '#4ade80'};">
          ${regimeLabels[regime] || regime}
        </td>
        <td style="color: #00d4ff;">
          --
        </td>
      `;
      tbody.appendChild(row);
    });
  }
}

document.addEventListener('DOMContentLoaded', () => {
  window.simulation = new BearingSimulation();
});
