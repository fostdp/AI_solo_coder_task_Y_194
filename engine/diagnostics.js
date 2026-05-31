const FAILURE_MODES = {
  NORMAL: { code: 'normal', name: '正常运行', severity: 0, color: '#4ade80' },
  OIL_WHIRL: { code: 'oil_whirl', name: '油膜涡动', severity: 1, color: '#ff9800' },
  OIL_WHIP: { code: 'oil_whip', name: '油膜振荡', severity: 2, color: '#ff6b6b' },
  ABRASIVE_WEAR: { code: 'abrasive_wear', name: '磨粒磨损', severity: 2, color: '#ff6b6b' },
  ADHESIVE_WEAR: { code: 'adhesive_wear', name: '粘着磨损', severity: 3, color: '#9c27b0' },
  SCUFFING: { code: 'scuffing', name: '胶合故障', severity: 3, color: '#9c27b0' },
  FATIGUE: { code: 'fatigue', name: '接触疲劳', severity: 2, color: '#ff6b6b' },
  CAVITATION: { code: 'cavitation', name: '气蚀', severity: 1, color: '#ff9800' },
  STARVATION: { code: 'starvation', name: '供油不足', severity: 2, color: '#ff6b6b' },
  OVERHEATING: { code: 'overheating', name: '过热故障', severity: 2, color: '#ff6b6b' }
};

class FaultDiagnostics {
  constructor() {
    this.vibrationHistory = [];
    this.maxHistoryLength = 1000;
  }

  diagnose(simulationResult, orbitHistory, params) {
    const diagnostics = {
      failures: [],
      warnings: [],
      healthIndex: 100,
      primaryFailure: null,
      features: {},
      recommendations: []
    };

    const lambda = simulationResult.lambdaRatio;
    const contactRatio = simulationResult.contactRatio;
    const eccentricity = simulationResult.eccentricity;
    const tempRise = simulationResult.temperatureRise;
    const frictionCoeff = simulationResult.frictionCoefficient;
    const minFilm = simulationResult.minFilmThickness;
    const clearance = params.clearance;
    const sigma = simulationResult.combinedRoughness;

    diagnostics.features = {
      lambdaRatio: lambda,
      contactRatio: contactRatio,
      eccentricity: eccentricity,
      temperatureRise: tempRise,
      frictionCoefficient: frictionCoeff,
      minFilmThickness: minFilm,
      clearanceToFilmRatio: clearance / minFilm,
      roughnessToFilmRatio: sigma / minFilm
    };

    this._checkLubricationRegime(diagnostics, lambda, contactRatio);
    this._checkThermalStability(diagnostics, tempRise, frictionCoeff);
    this._checkEccentricityStability(diagnostics, eccentricity);
    this._checkOrbitStability(diagnostics, orbitHistory);
    this._checkWearConditions(diagnostics, lambda, contactRatio, frictionCoeff);
    this._checkFilmThickness(diagnostics, minFilm, clearance, sigma);

    if (diagnostics.failures.length === 0 && diagnostics.warnings.length === 0) {
      diagnostics.primaryFailure = FAILURE_MODES.NORMAL;
    } else if (diagnostics.failures.length > 0) {
      diagnostics.primaryFailure = diagnostics.failures.reduce((a, b) =>
        a.severity > b.severity ? a : b
      );
      diagnostics.healthIndex = Math.max(0, 100 - diagnostics.primaryFailure.severity * 25 - diagnostics.failures.length * 10);
    } else {
      diagnostics.healthIndex = Math.max(0, 100 - diagnostics.warnings.length * 15);
    }

    this._generateRecommendations(diagnostics);

    return diagnostics;
  }

  _checkLubricationRegime(diagnostics, lambda, contactRatio) {
    if (lambda < 1) {
      diagnostics.failures.push({
        ...FAILURE_MODES.BOUNDARY,
        description: `边界润滑状态 (Λ=${lambda.toFixed(2)} < 1)，微凸体直接接触严重`,
        critical: true
      });
    } else if (lambda < 3) {
      diagnostics.warnings.push({
        code: 'mixed_lubrication',
        name: '混合润滑',
        severity: 1,
        color: '#ff9800',
        description: `混合润滑状态 (Λ=${lambda.toFixed(2)})，存在微凸体接触`
      });
    }

    if (contactRatio > 0.01) {
      diagnostics.failures.push({
        ...FAILURE_MODES.ABRASIVE_WEAR,
        description: `接触比率过高 (${(contactRatio * 100).toFixed(2)}%)，发生磨粒磨损风险`,
        critical: contactRatio > 0.05
      });
    } else if (contactRatio > 0.001) {
      diagnostics.warnings.push({
        code: 'mild_contact',
        name: '轻微接触',
        severity: 0,
        color: '#ff9800',
        description: `轻微微凸体接触 (${(contactRatio * 100).toFixed(2)}%)`
      });
    }
  }

  _checkThermalStability(diagnostics, tempRise, frictionCoeff) {
    if (tempRise > 50) {
      diagnostics.failures.push({
        ...FAILURE_MODES.OVERHEATING,
        description: `温升过高 (${tempRise.toFixed(1)}°C)，可能发生胶合`,
        critical: true
      });
    } else if (tempRise > 30) {
      diagnostics.warnings.push({
        code: 'high_temperature',
        name: '温度偏高',
        severity: 1,
        color: '#ff9800',
        description: `温升偏高 (${tempRise.toFixed(1)}°C)`
      });
    }

    if (frictionCoeff > 0.05) {
      diagnostics.failures.push({
        ...FAILURE_MODES.SCUFFING,
        description: `摩擦系数过高 (${frictionCoeff.toFixed(4)})，胶合风险极大`,
        critical: frictionCoeff > 0.08
      });
    } else if (frictionCoeff > 0.02) {
      diagnostics.warnings.push({
        code: 'high_friction',
        name: '摩擦偏高',
        severity: 1,
        color: '#ff9800',
        description: `摩擦系数偏高 (${frictionCoeff.toFixed(4)})`
      });
    }
  }

  _checkEccentricityStability(diagnostics, eccentricity) {
    if (eccentricity > 0.98) {
      diagnostics.failures.push({
        ...FAILURE_MODES.STARVATION,
        description: `偏心率过高 (${eccentricity.toFixed(4)})，接近金属接触`,
        critical: true
      });
    } else if (eccentricity > 0.95) {
      diagnostics.warnings.push({
        code: 'high_eccentricity',
        name: '偏心率偏高',
        severity: 1,
        color: '#ff9800',
        description: `偏心率偏高 (${eccentricity.toFixed(4)})`
      });
    }

    if (eccentricity > 0.85 && eccentricity < 0.95) {
      diagnostics.warnings.push({
        code: 'whirl_risk',
        name: '油膜涡动风险',
        severity: 1,
        color: '#ff9800',
        description: '该偏心率范围容易发生油膜涡动'
      });
    }
  }

  _checkOrbitStability(diagnostics, orbitHistory) {
    if (!orbitHistory || orbitHistory.length < 20) return;

    const points = orbitHistory.slice(-50);
    const centerX = points.reduce((s, p) => s + p.x, 0) / points.length;
    const centerY = points.reduce((s, p) => s + p.y, 0) / points.length;

    const variance = points.reduce((s, p) =>
      s + Math.pow(p.x - centerX, 2) + Math.pow(p.y - centerY, 2), 0
    ) / points.length;
    const stdDev = Math.sqrt(variance);

    const recent = points.slice(-10);
    const recentCenterX = recent.reduce((s, p) => s + p.x, 0) / recent.length;
    const recentCenterY = recent.reduce((s, p) => s + p.y, 0) / recent.length;
    const drift = Math.sqrt(
      Math.pow(recentCenterX - centerX, 2) +
      Math.pow(recentCenterY - centerY, 2)
    );

    diagnostics.features.orbitStdDev = stdDev;
    diagnostics.features.orbitDrift = drift;

    if (drift > stdDev * 0.5) {
      diagnostics.warnings.push({
        code: 'orbit_unstable',
        name: '轴心轨迹漂移',
        severity: 1,
        color: '#ff9800',
        description: '轴心位置不稳定，可能发生涡动'
      });
    }

    if (stdDev < 1e-9) {
      diagnostics.warnings.push({
        code: 'orbit_static',
        name: '轨迹异常静止',
        severity: 0,
        color: '#ff9800',
        description: '轴心轨迹几乎无变化，请检查数据采集'
      });
    }
  }

  _checkWearConditions(diagnostics, lambda, contactRatio, frictionCoeff) {
    if (lambda < 1.5 && contactRatio > 0.005 && frictionCoeff > 0.02) {
      diagnostics.failures.push({
        ...FAILURE_MODES.ADHESIVE_WEAR,
        description: '低膜厚+高接触+高摩擦组合，粘着磨损风险极高',
        critical: true
      });
    }

    if (lambda > 3 && contactRatio > 0.001) {
      diagnostics.warnings.push({
        code: 'particle_contamination',
        name: '颗粒污染风险',
        severity: 1,
        color: '#ff9800',
        description: '全膜润滑状态下仍有接触，可能存在污染物颗粒'
      });
    }
  }

  _checkFilmThickness(diagnostics, minFilm, clearance, sigma) {
    const hcRatio = minFilm / clearance;

    if (minFilm < sigma) {
      diagnostics.failures.push({
        ...FAILURE_MODES.FATIGUE,
        description: `膜厚小于表面粗糙度 (h_min=${(minFilm * 1e6).toFixed(2)}μm < σ=${(sigma * 1e6).toFixed(2)}μm)`,
        critical: true
      });
    }

    if (hcRatio < 0.05) {
      diagnostics.failures.push({
        code: 'film_thickness_critical',
        name: '膜厚临界',
        severity: 3,
        color: '#9c27b0',
        description: `相对膜厚过小 (h/c=${(hcRatio * 100).toFixed(1)}%)`,
        critical: true
      });
    } else if (hcRatio < 0.1) {
      diagnostics.warnings.push({
        code: 'film_thickness_low',
        name: '膜厚偏低',
        severity: 1,
        color: '#ff9800',
        description: `相对膜厚偏低 (h/c=${(hcRatio * 100).toFixed(1)}%)`
      });
    }
  }

  _generateRecommendations(diagnostics) {
    const recs = [];

    if (diagnostics.primaryFailure?.code === 'normal') {
      recs.push('运行状态良好，建议保持当前工况');
      recs.push('定期监测油温和振动变化');
    } else {
      if (diagnostics.features.lambdaRatio < 3) {
        recs.push('提高润滑油粘度或降低载荷以改善润滑状态');
      }
      if (diagnostics.features.temperatureRise > 30) {
        recs.push('检查冷却系统，考虑增加供油流量');
      }
      if (diagnostics.features.contactRatio > 0.001) {
        recs.push('检查润滑油过滤系统，更换或过滤润滑油');
      }
      if (diagnostics.features.eccentricity > 0.9) {
        recs.push('降低运行载荷或提高转速以减小偏心率');
      }
      if (diagnostics.failures.some(f => f.critical)) {
        recs.push('⚠️ 存在严重故障，建议立即停机检查');
      }
    }

    diagnostics.recommendations = recs;
  }
}

class RemainingLifePredictor {
  constructor() {
    this.lifeModels = {
      fatigue: this._fatigueLife.bind(this),
      wear: this._wearLife.bind(this),
      thermal: this._thermalLife.bind(this)
    };
  }

  predict(simulationResult, diagnostics, operatingHours = 0) {
    const prediction = {
      remainingLifeHours: 0,
      lifeFraction: 1,
      damageAccumulation: {
        fatigue: 0,
        wear: 0,
        thermal: 0
      },
      limitingFactor: null,
      confidence: 0.8,
      lifeEstimate: {
        optimistic: 0,
        nominal: 0,
        pessimistic: 0
      }
    };

    const lambda = simulationResult.lambdaRatio;
    const contactRatio = simulationResult.contactRatio;
    const tempRise = simulationResult.temperatureRise;
    const maxPressure = simulationResult.maxPressure;
    const friction = simulationResult.frictionCoefficient;

    const fatigueDamage = this._fatigueLife(maxPressure, lambda);
    const wearDamage = this._wearLife(contactRatio, friction, lambda);
    const thermalDamage = this._thermalLife(tempRise);

    prediction.damageAccumulation = {
      fatigue: fatigueDamage,
      wear: wearDamage,
      thermal: thermalDamage
    };

    const totalDamage = Math.max(fatigueDamage, wearDamage, thermalDamage);

    if (fatigueDamage >= wearDamage && fatigueDamage >= thermalDamage) {
      prediction.limitingFactor = 'contact_fatigue';
    } else if (wearDamage >= thermalDamage) {
      prediction.limitingFactor = 'wear';
    } else {
      prediction.limitingFactor = 'thermal_degradation';
    }

    const baseLifeHours = 50000;
    const damageRate = Math.max(totalDamage, 0.0001);
    const nominalLife = Math.max(0, baseLifeHours / damageRate - operatingHours);

    prediction.lifeEstimate = {
      optimistic: nominalLife * 1.5,
      nominal: nominalLife,
      pessimistic: nominalLife * 0.5
    };

    prediction.remainingLifeHours = nominalLife;
    prediction.lifeFraction = Math.max(0, 1 - (operatingHours / (nominalLife + operatingHours)));
    prediction.confidence = this._calculateConfidence(diagnostics, lambda);

    return prediction;
  }

  _fatigueLife(maxPressure, lambda) {
    const P_limit = 100e6;
    const pressureFactor = Math.pow(maxPressure / P_limit, 3);
    const lambdaFactor = lambda < 3 ? 1 + (3 - lambda) : 1;
    return pressureFactor * lambdaFactor;
  }

  _wearLife(contactRatio, frictionCoeff, lambda) {
    if (contactRatio < 1e-6) return 0.001;

    const wearFactor = contactRatio * frictionCoeff * 100;
    const lambdaFactor = Math.max(1, 3 / Math.max(lambda, 0.5));
    return wearFactor * lambdaFactor;
  }

  _thermalLife(tempRise) {
    const tempBase = 20;
    if (tempRise <= tempBase) return 0.01;
    return Math.pow(2, (tempRise - tempBase) / 10);
  }

  _calculateConfidence(diagnostics, lambda) {
    let conf = 0.8;
    if (diagnostics.healthIndex < 50) conf *= 0.7;
    else if (diagnostics.healthIndex < 80) conf *= 0.9;

    if (lambda < 2) conf *= 0.8;
    else if (lambda > 5) conf *= 1.1;

    return Math.min(1, Math.max(0.3, conf));
  }

  formatLifeHours(hours) {
    if (hours > 8760) {
      return `${(hours / 8760).toFixed(1)} 年`;
    } else if (hours > 720) {
      return `${(hours / 720).toFixed(1)} 月`;
    } else {
      return `${Math.round(hours)} 小时`;
    }
  }
}

class VibrationAnalyzer {
  constructor() {
    this.sampleRate = 1000;
  }

  generateSyntheticVibration(orbitHistory, speed, faults = []) {
    const n = Math.max(512, orbitHistory.length);
    const vibration = new Array(n).fill(0);
    const omega = (speed * 2 * Math.PI) / 60;

    const orbitLen = Math.max(1, orbitHistory.length);

    for (let i = 0; i < n; i++) {
      const t = i / this.sampleRate;
      const orbitX = orbitHistory[i % orbitLen]?.x || (Math.random() - 0.5) * 1e-6;
      const orbitY = orbitHistory[i % orbitLen]?.y || (Math.random() - 0.5) * 1e-6;

      vibration[i] = (orbitX + orbitY) * 1e8 + 0.5 * Math.sin(omega * t);

      faults.forEach(fault => {
        if (fault === 'oil_whirl') {
          vibration[i] += 0.8 * Math.sin(0.45 * omega * t);
        } else if (fault === 'unbalance') {
          vibration[i] += 1.2 * Math.sin(omega * t + Math.PI / 4);
        } else if (fault === 'misalignment') {
          vibration[i] += 0.7 * Math.sin(2 * omega * t);
        }
      });

      vibration[i] += 0.1 * (Math.random() - 0.5);
    }

    return vibration;
  }

  computeFFT(signal) {
    const n = signal.length;
    let nFFT = 1;
    while (nFFT < n && nFFT < 4096) {
      nFFT *= 2;
    }
    nFFT = Math.min(nFFT, 4096);

    const real = new Array(nFFT).fill(0);
    const imag = new Array(nFFT).fill(0);

    for (let i = 0; i < n && i < nFFT; i++) {
      real[i] = signal[i];
    }

    this._bitReverse(real, imag, nFFT);
    this._fftTransform(real, imag, nFFT, false);

    const magnitude = new Array(nFFT / 2);
    const frequencies = new Array(nFFT / 2);

    for (let i = 0; i < nFFT / 2; i++) {
      magnitude[i] = 2 * Math.sqrt(real[i] * real[i] + imag[i] * imag[i]) / n;
      frequencies[i] = i * this.sampleRate / nFFT;
    }

    return { frequencies, magnitude, nFFT };
  }

  _bitReverse(real, imag, n) {
    let j = 0;
    for (let i = 1; i < n; i++) {
      let bit = n >> 1;
      for (; j & bit; bit >>= 1) j ^= bit;
      j ^= bit;
      if (i < j) {
        [real[i], real[j]] = [real[j], real[i]];
        [imag[i], imag[j]] = [imag[j], imag[i]];
      }
    }
  }

  _fftTransform(real, imag, n, invert) {
    for (let len = 2; len <= n; len <<= 1) {
      const ang = 2 * Math.PI / len * (invert ? -1 : 1);
      const wlenR = Math.cos(ang);
      const wlenI = Math.sin(ang);

      for (let i = 0; i < n; i += len) {
        let wR = 1;
        let wI = 0;
        for (let j = 0; j < len / 2; j++) {
          const uR = real[i + j];
          const uI = imag[i + j];
          const vR = real[i + j + len / 2] * wR - imag[i + j + len / 2] * wI;
          const vI = real[i + j + len / 2] * wI + imag[i + j + len / 2] * wR;
          real[i + j] = uR + vR;
          imag[i + j] = uI + vI;
          real[i + j + len / 2] = uR - vR;
          imag[i + j + len / 2] = uI - vI;
          const newWR = wR * wlenR - wI * wlenI;
          wI = wR * wlenI + wI * wlenR;
          wR = newWR;
        }
      }
    }

    if (invert) {
      for (let i = 0; i < n; i++) {
        real[i] /= n;
        imag[i] /= n;
      }
    }
  }

  extractSpectralFeatures(frequencies, magnitude, speed) {
    const rotationalFreq = speed / 60;
    const features = {
      fundamentalAmp: 0,
      halfOrderAmp: 0,
      secondOrderAmp: 0,
      thirdOrderAmp: 0,
      subSyncRatio: 0,
      syncEnergy: 0,
      totalEnergy: 0,
      peakFrequency: 0,
      rmsValue: 0,
      crestFactor: 0
    };

    let maxMag = 0;
    let sumSq = 0;

    for (let i = 0; i < frequencies.length; i++) {
      const f = frequencies[i];
      const mag = magnitude[i];
      sumSq += mag * mag;
      features.totalEnergy += mag;

      if (mag > maxMag) {
        maxMag = mag;
        features.peakFrequency = f;
      }

      if (Math.abs(f - rotationalFreq) < rotationalFreq * 0.1) {
        features.fundamentalAmp = Math.max(features.fundamentalAmp, mag);
        features.syncEnergy += mag;
      }
      if (Math.abs(f - rotationalFreq * 0.5) < rotationalFreq * 0.05) {
        features.halfOrderAmp = Math.max(features.halfOrderAmp, mag);
      }
      if (Math.abs(f - rotationalFreq * 2) < rotationalFreq * 0.1) {
        features.secondOrderAmp = Math.max(features.secondOrderAmp, mag);
        features.syncEnergy += mag;
      }
      if (Math.abs(f - rotationalFreq * 3) < rotationalFreq * 0.1) {
        features.thirdOrderAmp = Math.max(features.thirdOrderAmp, mag);
      }
    }

    features.rmsValue = Math.sqrt(sumSq / frequencies.length);
    features.crestFactor = maxMag / Math.max(features.rmsValue, 1e-6);
    features.subSyncRatio = features.halfOrderAmp / Math.max(features.fundamentalAmp, 1e-6);

    return features;
  }

  classifyFaults(spectralFeatures) {
    const faults = [];

    if (spectralFeatures.subSyncRatio > 0.5) {
      faults.push({ type: 'oil_whirl', confidence: 0.8, description: '半频分量显著，油膜涡动' });
    }

    if (spectralFeatures.secondOrderAmp / Math.max(spectralFeatures.fundamentalAmp, 1e-6) > 0.6) {
      faults.push({ type: 'misalignment', confidence: 0.7, description: '2倍频突出，可能不对中' });
    }

    if (spectralFeatures.crestFactor > 5) {
      faults.push({ type: 'impact', confidence: 0.6, description: '峰值因子过高，存在冲击成分' });
    }

    return faults;
  }
}

module.exports = {
  FaultDiagnostics,
  RemainingLifePredictor,
  VibrationAnalyzer,
  FAILURE_MODES
};
